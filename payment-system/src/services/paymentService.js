import mongoose from 'mongoose';
import Landlord from '../config/landlord.js';
import Tenant from '../config/tenant.js';
import Invoice from '../config/invoice.js';
import PaymentTransaction from '../config/paymentTransaction.js';
import ResolutionCase from '../config/resolutionCase.js';
import { PaymentResolutionEngine } from './paymentResolutionEngine.js';
import { getTenantBalance, clearBalanceCache } from '../utils/tenantBalance.js'; // 🚨 ADD THIS
import { log, error } from '../utils/logger.js';

const resolutionEngine = new PaymentResolutionEngine();

// Check if we're in test environment
const isTestEnvironment = process.env.NODE_ENV === 'test';

async function processPayment(normalizedPayment) {
  // Use transactions only in production
  if (!isTestEnvironment) {
    return processPaymentWithTransaction(normalizedPayment);
  } else {
    return processPaymentWithoutTransaction(normalizedPayment);
  }
}

// Production version with transactions
async function processPaymentWithTransaction(normalizedPayment) {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const result = await processPaymentCore(normalizedPayment, session);
    await session.commitTransaction();
    return result;
  } catch (err) {
    await session.abortTransaction();
    error("processPayment failed", { 
      err: err.message, 
      transId: normalizedPayment.transId 
    });
    throw err;
  } finally {
    session.endSession();
  }
}

// Test version without transactions
async function processPaymentWithoutTransaction(normalizedPayment) {
  try {
    return await processPaymentCore(normalizedPayment, null);
  } catch (err) {
    error("processPayment failed", { 
      err: err.message, 
      transId: normalizedPayment.transId 
    });
    throw err;
  }
}

// CORE PAYMENT LOGIC
async function processPaymentCore(normalizedPayment, session) {
  // Input validation
  if (!normalizedPayment.amount || normalizedPayment.amount <= 0) {
    throw new Error('Invalid payment data: Amount must be positive');
  }

  // Idempotency check
  const query = { providerTransactionId: normalizedPayment.transId };
  const existingTx = session 
    ? await PaymentTransaction.findOne(query).session(session)
    : await PaymentTransaction.findOne(query);

  if (existingTx) {
    log("Payment already processed", { transId: normalizedPayment.transId });
    return { status: 'already_processed', transactionId: existingTx._id };
  }

  // Landlord resolution
  const landlordQuery = {
    'paymentChannels.details.shortcode': normalizedPayment.account,
    isActive: true
  };
  const landlord = session
    ? await Landlord.findOne(landlordQuery).session(session)
    : await Landlord.findOne(landlordQuery);

  if (!landlord) {
    error("No landlord matched for account", { account: normalizedPayment.account });
    return { status: 'unmatched_landlord' };
  }

  let tenant = null;
  let resolutionMethod = "pending";
  let resolutionConfidence = 0;

  // FIXED: Only do EXACT house number match first for direct matching
  const exactHouseMatchQuery = {
    landlord: landlord._id,
    houseNumber: normalizedPayment.accountRef, // EXACT match only
    status: 'active'
  };
  
  tenant = session
    ? await Tenant.findOne(exactHouseMatchQuery).session(session)
    : await Tenant.findOne(exactHouseMatchQuery);

  if (tenant) {
    // Exact house number match found - this is direct_match
    resolutionMethod = "direct_match";
    resolutionConfidence = 1.0;
  } else {
    // No exact match - use smart resolution engine for fuzzy/phone matching
    const resolutionResult = await resolutionEngine.smartResolvePayment(
      { 
        originalAccountRef: normalizedPayment.accountRef,
        phone: normalizedPayment.phone,
        amount: normalizedPayment.amount
      }, 
      landlord._id
    );

    if (resolutionResult.status === 'resolved') {
      tenant = resolutionResult.tenant;
      resolutionMethod = resolutionResult.method;
      resolutionConfidence = resolutionResult.confidence;
    } else {
      return await createUnappliedPaymentWithCase({
        session,
        normalizedPayment,
        landlord,
        resolutionAttempts: resolutionResult.attempts
      });
    }
  }

  // Record payment transaction
  const paymentData = {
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
  };

  const paymentTx = session
    ? (await PaymentTransaction.create([paymentData], { session }))[0]
    : await PaymentTransaction.create(paymentData);

  // Apply payment to tenant
  const result = await applyPaymentToInvoices({
    session,
    paymentTx,
    tenant,
    landlord,
    providerKey: normalizedPayment.provider,
    amount: normalizedPayment.amount,
    reference: normalizedPayment.reference,
    resolutionMethod,
    resolutionConfidence
  });

  log("Payment processed successfully", {
    transactionId: paymentTx._id,
    tenant: tenant._id,
    status: result.status
  });

  return result;
}
// In src/services/paymentService.js - FIX THE BALANCE CALCULATION

async function applyPaymentToInvoices({ session, paymentTx, tenant, landlord, providerKey, amount, resolutionMethod, resolutionConfidence }) {
  let remaining = amount;
  let appliedFromPayment = 0;
  let appliedFromCredit = 0;
  let totalApplied = 0;

  // Get invoices sorted by due date (oldest first)
  const invoices = await Invoice.find({ 
    tenant: tenant._id,
    status: { $in: ['UNPAID', 'PARTIAL', 'OVERDUE'] }
  }).sort({ dueDate: 1 }).session(session);

  // STEP 1: APPLY EXISTING CREDITS FIRST
  let creditRemaining = 0;
  if (tenant.balance < 0) {
    creditRemaining = -tenant.balance;
    
    for (const inv of invoices) {
      if (creditRemaining <= 0) break;
      
      const unpaid = inv.amount - (inv.paidAmount || 0);
      if (unpaid <= 0) continue;

      const apply = Math.min(creditRemaining, unpaid);
      inv.paidAmount += apply;
      inv.updateStatus();
      
      inv.paymentHistory.push({
        provider: 'CREDIT',
        transactionId: `CREDIT_${Date.now()}`,
        amount: apply,
        reference: 'Applied from tenant credit balance'
      });
      
      await inv.save({ session });
      creditRemaining -= apply;
      appliedFromCredit += apply;
    }

    // 🚨 FIX: Only update balance if credits were actually applied
    if (appliedFromCredit > 0) {
      // Reduce the credit balance by the amount applied
      tenant.balance += appliedFromCredit; // Since balance is negative for credits, adding reduces it
      await tenant.save({ session });
    }
  }

  // STEP 2: APPLY PAYMENT (with late fees)
  const now = Date.now();
  for (const inv of invoices) {
    if (remaining <= 0) break;

    // Apply late fee if overdue
    const dueDate = new Date(inv.dueDate).getTime();
    const daysLate = Math.floor((now - dueDate) / 86400000);
    
    if (daysLate > 1 && !inv.lateFee?.applied) {
      const lateFeeAmount = Math.min(inv.amount * 0.1, 1000);
      inv.amount += lateFeeAmount;
      inv.lateFee = {
        applied: true,
        amount: lateFeeAmount,
        daysLate,
        appliedAt: new Date()
      };
      await inv.save({ session });
    }

    const unpaid = inv.amount - (inv.paidAmount || 0);
    const toPay = Math.min(remaining, unpaid);
    
    if (toPay > 0) {
      inv.paidAmount += toPay;
      inv.updateStatus();
      
      inv.paymentHistory.push({
        provider: providerKey,
        transactionId: paymentTx.providerTransactionId,
        amount: toPay,
        reference: `Payment via ${providerKey}`
      });
      
      inv.paymentTransactions.push(paymentTx._id);
      await inv.save({ session });

      remaining -= toPay;
      appliedFromPayment += toPay;
    }
  }

  totalApplied = appliedFromPayment + appliedFromCredit;

  // STEP 3: CREDIT EXCESS PAYMENT
  if (remaining > 0) {
    tenant.credits.push({
      amount: remaining,
      description: 'Excess payment credit',
      source: 'payment',
      transactionRef: paymentTx.providerTransactionId
    });
    tenant.balance -= remaining;
  }

  // STEP 4: UPDATE PAYMENT STATISTICS
  tenant.updatePaymentStatistics(appliedFromPayment, true);
  await tenant.save({ session });

  // STEP 5: UPDATE PAYMENT TRANSACTION
  paymentTx.application = {
    appliedToInvoices: totalApplied,
    creditedToTenant: remaining,
    remainingAmount: 0
  };
  
  // Set final status
  if (totalApplied > 0) {
    paymentTx.status = remaining > 0 ? "PARTIAL" : "APPLIED";
  } else if (remaining > 0) {
    paymentTx.status = "CREDITED";
  }
  
  await paymentTx.save({ session });

  // Clear balance cache for this tenant
  clearBalanceCache(tenant._id);
  
  // Async balance update (non-blocking)
  setTimeout(() => {
    getTenantBalance(tenant._id, true).catch(err => {
      // Silent fail - tenant might be deleted during tests
      if (!err.message.includes('No document found')) {
        error("Async balance update failed", { 
          tenantId: tenant._id, 
          err: err.message 
        });
      }
    });
  }, 0);

  return { 
    status: 'applied', 
    applied: totalApplied, 
    credited: remaining,
    transactionId: paymentTx._id,
    resolutionMethod,
    confidence: resolutionConfidence
  };
}

// Create unapplied payment with resolution case
async function createUnappliedPaymentWithCase({ session, normalizedPayment, landlord, resolutionAttempts }) {
  const paymentData = {
    provider: normalizedPayment.provider,
    providerTransactionId: normalizedPayment.transId,
    amount: normalizedPayment.amount,
    landlord: landlord._id,
    originalAccountRef: normalizedPayment.accountRef,
    resolvedAccountRef: normalizedPayment.accountRef,
    resolutionMethod: "pending",
    resolutionConfidence: 0,
    accountNumber: normalizedPayment.account,
    phone: normalizedPayment.phone,
    providerRaw: normalizedPayment.raw,
    status: "UNAPPLIED",
    receivedAt: new Date()
  };

  const paymentTx = session
    ? (await PaymentTransaction.create([paymentData], { session }))[0]
    : await PaymentTransaction.create(paymentData);

  // Create resolution case
  const caseData = {
    paymentTransaction: paymentTx._id,
    landlord: landlord._id,
    title: `Unapplied Payment - KES ${normalizedPayment.amount}`,
    description: `Payment received but could not be automatically matched to a tenant. Original reference: ${normalizedPayment.accountRef}`,
    amount: normalizedPayment.amount,
    originalReference: normalizedPayment.accountRef,
    resolutionAttempts: resolutionAttempts || [],
    priority: normalizedPayment.amount > 10000 ? 'high' : 'medium'
  };

  session 
    ? await ResolutionCase.create([caseData], { session })
    : await ResolutionCase.create(caseData);

  if (session) {
    await session.commitTransaction();
  }

  log("Payment requires manual resolution", {
    transactionId: paymentTx._id,
    amount: normalizedPayment.amount,
    originalReference: normalizedPayment.accountRef
  });

  return { 
    status: "needs_manual_resolution", 
    transactionId: paymentTx._id,
    resolutionAttempts: resolutionAttempts || []
  };
}

// SINGLE EXPORT - NO DUPLICATES!
export { processPayment };
