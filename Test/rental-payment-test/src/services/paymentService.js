// src/services/paymentService.js - FINAL MERGED & BULLETPROOF
import mongoose from 'mongoose';
import Landlord from '../config/landlord.js';
import Tenant from '../config/tenant.js';
import Invoice from '../config/invoice.js';
import PaymentTransaction from '../config/paymentTransaction.js';
import ResolutionCase from '../config/resolutionCase.js';
import { PaymentResolutionEngine } from './paymentResolutionEngine.js';
import { getTenantBalance, clearBalanceCache } from '../utils/tenantBalance.js';
import { log, error } from '../utils/logger.js';

const resolutionEngine = new PaymentResolutionEngine();
const isTest = process.env.NODE_ENV === 'test';

/**
 * Main entry: Process incoming payment
 */
export async function processPayment(normalizedPayment) {
  return isTest
    ? processPaymentCore(normalizedPayment, null)
    : processWithTransaction(normalizedPayment);
}

// === PRODUCTION: FULL TRANSACTION ===
async function processWithTransaction(normalizedPayment) {
  const session = await mongoose.startSession();
  session.startTransaction();
  try {
    const result = await processPaymentCore(normalizedPayment, session);
    await session.commitTransaction();
    return result;
  } catch (err) {
    await session.abortTransaction();
    throw err;
  } finally {
    session.endSession();
  }
}

// === CORE LOGIC (SHARED) ===
async function processPaymentCore(normalizedPayment, session) {
  if (!normalizedPayment.amount || normalizedPayment.amount <= 0) {
    throw new Error('Invalid payment: amount must be positive');
  }

  // === IDEMPOTENCY ===
  const existing = await PaymentTransaction.findOne({
    providerTransactionId: normalizedPayment.transId
  }).session(session);
  if (existing) {
    return { status: 'already_processed', transactionId: existing._id };
  }

  // === LANDLORD ===
  const landlord = await Landlord.findOne({
    'paymentChannels.details.shortcode': normalizedPayment.account,
    isActive: true
  }).session(session);
  if (!landlord) return { status: 'unmatched_landlord' };

  // === SUBSCRIPTION CHECK ===
  if (landlord.subscription?.status === 'expired') {
    return { status: 'landlord_subscription_expired' };
  }

  // === TENANT RESOLUTION ===
  let tenant = await Tenant.findOne({
    landlord: landlord._id,
    houseNumber: normalizedPayment.accountRef,
    status: 'active'
  }).session(session);

  let resolutionMethod = tenant ? 'direct_match' : 'pending';
  let resolutionConfidence = tenant ? 1.0 : 0;

  if (!tenant) {
    const result = await resolutionEngine.smartResolvePayment(
      {
        originalAccountRef: normalizedPayment.accountRef,
        phone: normalizedPayment.phone,
        amount: normalizedPayment.amount
      },
      landlord._id
    );
    if (result.status !== 'resolved') {
      return await createUnappliedPaymentWithCase({ session, normalizedPayment, landlord, resolutionAttempts: result.attempts });
    }
    tenant = result.tenant;
    resolutionMethod = result.method;
    resolutionConfidence = result.confidence;
  }

  // === RECORD PAYMENT ===
  const paymentTx = (await PaymentTransaction.create([{
    provider: normalizedPayment.provider,
    providerTransactionId: normalizedPayment.transId,
    amount: normalizedPayment.amount,
    landlord: landlord._id,
    tenant: tenant._id,
    originalAccountRef: normalizedPayment.accountRef,
    resolvedAccountRef: tenant.houseNumber,
    resolutionMethod,
    resolutionConfidence,
    accountNumber: normalizedPayment.account,
    phone: normalizedPayment.phone,
    providerRaw: normalizedPayment.raw,
    status: 'PENDING',
    receivedAt: new Date()
  }], { session }))[0];

  // === APPLY PAYMENT ===
  const result = await applyPaymentToInvoices({
    session,
    paymentTx,
    tenant,
    landlord,
    providerKey: normalizedPayment.provider,
    amount: normalizedPayment.amount,
    resolutionMethod,
    resolutionConfidence
  });

  log("Payment applied", { tenant: tenant._id, applied: result.applied });
  return result;
}

// === APPLY TO INVOICES ===
async function applyPaymentToInvoices({ session, paymentTx, tenant, providerKey, amount, resolutionMethod, resolutionConfidence }) {
  let remaining = amount;
  let appliedFromPayment = 0;
  let appliedFromCredit = 0;

  const invoices = await Invoice.find({
    tenant: tenant._id,
    status: { $in: ['UNPAID', 'PARTIAL', 'OVERDUE'] }
  }).sort({ dueDate: 1 }).session(session);

  // === STEP 1: APPLY CREDITS ===
  if (tenant.balance < 0) {
    let credit = -tenant.balance;
    for (const inv of invoices) {
      if (credit <= 0) break;
      const unpaid = inv.amount - inv.paidAmount;
      if (unpaid <= 0) continue;
      const apply = Math.min(credit, unpaid);
      inv.paidAmount += apply;
      inv.paymentHistory.push({
        provider: 'CREDIT',
        amount: apply,
        reference: 'From credit balance'
      });
      await inv.save({ session });
      credit -= apply;
      appliedFromCredit += apply;
    }
    tenant.balance += appliedFromCredit;
  }

  // === STEP 2: APPLY PAYMENT + LATE FEES ===
  const now = Date.now();
  for (const inv of invoices) {
    if (remaining <= 0) break;

    // Late fee
    const daysLate = Math.floor((now - new Date(inv.dueDate)) / 86400000);
    if (daysLate > 1 && !inv.lateFee?.applied) {
      const fee = Math.min(inv.amount * 0.1, 1000);
      inv.amount += fee;
      inv.lateFee = { applied: true, amount: fee, daysLate, appliedAt: new Date() };
      await inv.save({ session });
    }

    const unpaid = inv.amount - inv.paidAmount;
    const pay = Math.min(remaining, unpaid);
    if (pay > 0) {
      inv.paidAmount += pay;
      inv.updateStatus();
      inv.paymentHistory.push({
        provider: providerKey,
        transactionId: paymentTx.providerTransactionId,
        amount: pay
      });
      inv.paymentTransactions.push(paymentTx._id);
      await inv.save({ session });
      remaining -= pay;
      appliedFromPayment += pay;
    }
  }

  const totalApplied = appliedFromPayment + appliedFromCredit;

  // === STEP 3: CREDIT EXCESS ===
  if (remaining > 0) {
    tenant.credits.push({
      amount: remaining,
      source: 'payment',
      transactionRef: paymentTx.providerTransactionId
    });
    tenant.balance -= remaining;
  }

  // === STEP 4: STATS & SAVE ===
  tenant.updatePaymentStatistics(appliedFromPayment, true);
  await tenant.save({ session });

  // === STEP 5: FINALIZE TX ===
  paymentTx.application = {
    appliedToInvoices: totalApplied,
    creditedToTenant: remaining
  };
  paymentTx.status = totalApplied > 0 ? (remaining > 0 ? 'PARTIAL' : 'APPLIED') : 'CREDITED';
  await paymentTx.save({ session });

  clearBalanceCache(tenant._id);
  setTimeout(() => getTenantBalance(tenant._id, true).catch(() => {}), 0);

  return {
    status: 'applied',
    applied: totalApplied,
    credited: remaining,
    transactionId: paymentTx._id,
    resolutionMethod,
    confidence: resolutionConfidence
  };
}

// === UNAPPLIED PAYMENT ===
async function createUnappliedPaymentWithCase({ session, normalizedPayment, landlord, resolutionAttempts }) {
  const paymentTx = (await PaymentTransaction.create([{
    ...normalizedPayment,
    landlord: landlord._id,
    status: 'UNAPPLIED',
    resolutionMethod: 'pending',
    resolutionConfidence: 0
  }], { session }))[0];

  await ResolutionCase.create([{
    paymentTransaction: paymentTx._id,
    landlord: landlord._id,
    title: `Unapplied KES ${normalizedPayment.amount}`,
    amount: normalizedPayment.amount,
    originalReference: normalizedPayment.accountRef,
    resolutionAttempts: resolutionAttempts || [],
    priority: normalizedPayment.amount > 10000 ? 'high' : 'medium'
  }], { session });

  return {
    status: 'needs_manual_resolution',
    transactionId: paymentTx._id,
    resolutionAttempts
  };
}