// src/controllers/paymentController.js
import { detectProviderWithConfidence, providerRegistry } from "../utils/providerRegistry.js";
import { processPayment } from "../services/paymentService.js";
import PaymentTransaction from "../config/paymentTransaction.js";
import ResolutionCase from "../config/resolutionCase.js";
import { log, error } from "../utils/logger.js";
import mongoose from "mongoose";

export const universalWebhook = async (req, res) => {
  try {
    log("🌍 Universal webhook received", { 
      provider: detectProviderWithConfidence(req.body),
      bodyKeys: Object.keys(req.body) 
    });

    const provider = detectProviderWithConfidence(req.body);
    if (provider === "UNKNOWN") {
      return res.status(400).json({ message: "Unknown provider" });
    }

    const extractor = providerRegistry[provider];
    if (!extractor) {
      return res.status(400).json({ message: `No extractor for ${provider}` });
    }

    const normalized = extractor(req.body);
    log(`🔧 Normalized ${provider} payload`, normalized);

    const result = await processPayment(normalized);
    
    return res.json({ success: true, ...result });
  } catch (err) {
    error("❌ universalWebhook error", { 
      error: err.message,
      stack: err.stack 
    });
    return res.status(500).json({ message: "Payment processing failed" });
  }
};

// Get payment transactions for landlord
export const getPaymentTransactions = async (req, res) => {
  try {
    const { 
      page = 1, 
      limit = 20, 
      status, 
      provider, 
      dateFrom, 
      dateTo,
      tenantId 
    } = req.query;
    
    const filter = { landlord: req.user.id };
    if (status) filter.status = status;
    if (provider) filter.provider = provider;
    if (tenantId) filter.tenant = tenantId;
    
    if (dateFrom || dateTo) {
      filter.receivedAt = {};
      if (dateFrom) filter.receivedAt.$gte = new Date(dateFrom);
      if (dateTo) filter.receivedAt.$lte = new Date(dateTo);
    }

    const payments = await PaymentTransaction.find(filter)
      .populate("tenant", "name houseNumber phone")
      .populate("invoice", "invoiceNumber amount")
      .sort({ receivedAt: -1 })
      .limit(limit * 1)
      .skip((page - 1) * limit);

    const total = await PaymentTransaction.countDocuments(filter);

    // Calculate summary statistics
    const summary = await PaymentTransaction.aggregate([
      { $match: filter },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
          totalAmount: { $sum: '$amount' }
        }
      }
    ]);

    res.json({
      payments,
      summary,
      totalPages: Math.ceil(total / limit),
      currentPage: page,
      total
    });
  } catch (err) {
    error("Get payment transactions error", { err: err.message });
    res.status(500).json({ message: err.message });
  }
};

// Get resolution cases for manual review
export const getResolutionCases = async (req, res) => {
  try {
    const { status, priority, page = 1, limit = 20 } = req.query;
    
    const filter = { landlord: req.user.id };
    if (status) filter.status = status;
    if (priority) filter.priority = priority;

    const cases = await ResolutionCase.find(filter)
      .populate("paymentTransaction")
      .populate("assignedTo", "name email")
      .populate("resolvedBy", "name email")
      .sort({ priority: -1, createdAt: -1 })
      .limit(limit * 1)
      .skip((page - 1) * limit);

    const total = await ResolutionCase.countDocuments(filter);

    res.json({
      cases,
      totalPages: Math.ceil(total / limit),
      currentPage: page,
      total
    });
  } catch (err) {
    error("Get resolution cases error", { err: err.message });
    res.status(500).json({ message: err.message });
  }
};

// Manual payment application
export const applyManualPayment = async (req, res) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const { tenantId, amount, method, reference, description, applyToInvoices } = req.body;

    const tenant = await mongoose.model('Tenant').findOne({ 
      _id: tenantId, 
      landlord: req.user.id 
    }).session(session);

    if (!tenant) {
      await session.abortTransaction();
      session.endSession();
      return res.status(404).json({ message: "Tenant not found" });
    }

    // Create payment transaction
    const paymentTx = await PaymentTransaction.create([{
      provider: method.toUpperCase(),
      providerTransactionId: `MANUAL-${Date.now()}-${Math.random().toString(36).substring(7)}`,
      amount,
      landlord: req.user.id,
      tenant: tenantId,
      accountRef: tenant.houseNumber,
      reference,
      method: method.toUpperCase(),
      status: 'PENDING',
      receivedAt: new Date(),
      resolutionMethod: 'manual',
      resolutionConfidence: 1.0
    }], { session });

    const transaction = paymentTx[0];

    let appliedAmount = 0;
    let creditedAmount = 0;
    let remaining = amount;

    // Apply to invoices if requested
    if (applyToInvoices !== false) {
      const invoices = await mongoose.model('Invoice').find({
        tenant: tenantId,
        status: { $in: ["UNPAID", "PARTIAL"] },
        landlord: req.user.id
      }).sort({ dueDate: 1 }).session(session);

      for (const inv of invoices) {
        if (remaining <= 0) break;
        const unpaid = inv.amount - (inv.paidAmount || 0);
        const applied = Math.min(remaining, unpaid);
        
        inv.paidAmount = (inv.paidAmount || 0) + applied;
        inv.status = inv.paidAmount >= inv.amount ? "PAID" : "PARTIAL";
        
        // Add to payment history
        inv.paymentHistory.push({
          provider: method.toUpperCase(),
          transactionId: transaction.providerTransactionId,
          amount: applied,
          date: new Date(),
          method: method,
          reference: reference
        });

        await inv.save({ session });
        remaining -= applied;
        appliedAmount += applied;
      }
    }

    // Credit remaining amount
    if (remaining > 0) {
      tenant.credits = tenant.credits || [];
      tenant.credits.push({
        amount: remaining,
        date: new Date(),
        description: description || `Manual payment via ${method}`,
        source: "manual"
      });
      creditedAmount = remaining;
      await tenant.save({ session });
    }

    // Update payment transaction status
    if (appliedAmount > 0) {
      transaction.status = remaining > 0 ? 'PARTIAL' : 'APPLIED';
    } else {
      transaction.status = 'CREDITED';
    }

    transaction.application = {
      appliedToInvoices: appliedAmount,
      creditedToTenant: creditedAmount,
      remainingAmount: 0
    };

    await transaction.save({ session });

    await session.commitTransaction();
    session.endSession();

    // Update tenant balance
    const updatedBalance = await mongoose.model('Tenant').computeOutstanding(tenantId);
    await mongoose.model('Tenant').findByIdAndUpdate(tenantId, { balance: updatedBalance });

    log("Manual payment applied successfully", {
      transactionId: transaction._id,
      tenantId,
      applied: appliedAmount,
      credited: creditedAmount
    });

    res.json({
      message: "Payment applied successfully",
      transaction,
      applied: appliedAmount,
      credited: creditedAmount
    });
  } catch (err) {
    await session.abortTransaction();
    session.endSession();
    error("Apply manual payment error", { err: err.message });
    res.status(500).json({ message: err.message });
  }
};

// Resolve unapplied payment manually
export const resolvePaymentManually = async (req, res) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const { transactionId, tenantId, action = 'credit' } = req.body;

    const paymentTx = await PaymentTransaction.findOne({
      _id: transactionId,
      landlord: req.user.id,
      status: 'UNAPPLIED'
    }).session(session);

    if (!paymentTx) {
      await session.abortTransaction();
      session.endSession();
      return res.status(404).json({ message: "Unapplied transaction not found" });
    }

    const tenant = await mongoose.model('Tenant').findOne({
      _id: tenantId,
      landlord: req.user.id
    }).session(session);

    if (!tenant) {
      await session.abortTransaction();
      session.endSession();
      return res.status(404).json({ message: "Tenant not found" });
    }

    // Update payment transaction
    paymentTx.tenant = tenantId;
    paymentTx.accountRef = tenant.houseNumber;
    paymentTx.resolutionMethod = 'manual';
    paymentTx.resolutionConfidence = 1.0;
    paymentTx.resolvedBy = req.user.id;
    paymentTx.resolvedAt = new Date();

    if (action === 'credit') {
      // Credit to tenant account
      tenant.credits = tenant.credits || [];
      tenant.credits.push({
        amount: paymentTx.amount,
        date: new Date(),
        description: `Manual resolution of payment ${paymentTx.providerTransactionId}`,
        source: "manual_resolution"
      });
      paymentTx.status = 'CREDITED';
    } else {
      // Apply to invoices
      let remaining = paymentTx.amount;
      const invoices = await mongoose.model('Invoice').find({
        tenant: tenantId,
        status: { $in: ["UNPAID", "PARTIAL"] },
        landlord: req.user.id
      }).sort({ dueDate: 1 }).session(session);

      let appliedAmount = 0;
      for (const inv of invoices) {
        if (remaining <= 0) break;
        const unpaid = inv.amount - (inv.paidAmount || 0);
        const applied = Math.min(remaining, unpaid);
        
        inv.paidAmount = (inv.paidAmount || 0) + applied;
        inv.status = inv.paidAmount >= inv.amount ? "PAID" : "PARTIAL";
        
        inv.paymentHistory.push({
          provider: paymentTx.provider,
          transactionId: paymentTx.providerTransactionId,
          amount: applied,
          date: new Date(),
          method: 'manual_resolution',
          reference: `Resolved: ${paymentTx.reference}`
        });

        await inv.save({ session });
        remaining -= applied;
        appliedAmount += applied;
      }

      // Credit any remainder
      if (remaining > 0) {
        tenant.credits = tenant.credits || [];
        tenant.credits.push({
          amount: remaining,
          date: new Date(),
          description: `Remainder from resolved payment ${paymentTx.providerTransactionId}`,
          source: "manual_resolution"
        });
      }

      paymentTx.status = appliedAmount > 0 ? (remaining > 0 ? 'PARTIAL' : 'APPLIED') : 'CREDITED';
      paymentTx.application = {
        appliedToInvoices: appliedAmount,
        creditedToTenant: remaining,
        remainingAmount: 0
      };
    }

    await tenant.save({ session });
    await paymentTx.save({ session });

    // Close resolution case
    await ResolutionCase.findOneAndUpdate(
      { paymentTransaction: transactionId },
      { 
        status: 'resolved',
        resolvedAt: new Date(),
        resolvedBy: req.user.id,
        resolution: {
          action: action,
          targetTenant: tenantId,
          notes: `Manually resolved by ${req.user.name}`,
          amount: paymentTx.amount
        }
      },
      { session }
    );

    await session.commitTransaction();
    session.endSession();

    // Update tenant balance
    const updatedBalance = await mongoose.model('Tenant').computeOutstanding(tenantId);
    await mongoose.model('Tenant').findByIdAndUpdate(tenantId, { balance: updatedBalance });

    log("Payment manually resolved", {
      transactionId,
      tenantId,
      action
    });

    res.json({
      message: "Payment resolved successfully",
      transaction: paymentTx
    });
  } catch (err) {
    await session.abortTransaction();
    session.endSession();
    error("Manual resolution error", { err: err.message });
    res.status(500).json({ message: err.message });
  }
};

// Export payments for accounting
export const exportPayments = async (req, res) => {
  try {
    const { startDate, endDate, format = 'csv' } = req.query;
    
    const filter = { 
      landlord: req.user.id,
      status: { $in: ['APPLIED', 'CREDITED', 'PARTIAL'] }
    };
    
    if (startDate || endDate) {
      filter.receivedAt = {};
      if (startDate) filter.receivedAt.$gte = new Date(startDate);
      if (endDate) filter.receivedAt.$lte = new Date(endDate);
    }

    const payments = await PaymentTransaction.find(filter)
      .populate('tenant', 'name houseNumber')
      .populate('invoice', 'invoiceNumber')
      .sort({ receivedAt: 1 })
      .lean();

    if (format === 'csv') {
      // Generate CSV
      const csvHeaders = 'Date,Transaction ID,Tenant,House Number,Amount,Status,Provider,Reference,Resolution Method\n';
      const csvRows = payments.map(p => 
        `${p.receivedAt.toISOString().split('T')[0]},${p.providerTransactionId},"${p.tenant?.name || 'N/A'}","${p.tenant?.houseNumber || 'N/A'}",${p.amount},${p.status},${p.provider},${p.reference || ''},${p.resolutionMethod || 'direct'}`
      ).join('\n');
      
      const csv = csvHeaders + csvRows;
      
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename=payments-${new Date().toISOString().split('T')[0]}.csv`);
      return res.send(csv);
    } else {
      // JSON format
      res.json({
        exportDate: new Date(),
        filters: { startDate, endDate },
        payments
      });
    }
  } catch (err) {
    error("Export payments error", { err: err.message });
    res.status(500).json({ message: err.message });
  }
};