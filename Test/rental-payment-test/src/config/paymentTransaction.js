// src/config/paymentTransaction.js - PRODUCTION READY (ENHANCED & SIMPLIFIED)
// 🚨 REMOVED: All refund logic (canRefund, initiateRefund, getRefundableAmount, refund fields)
// 🚨 KEPT: generateReceipt, isSuspicious, displayAmount, isProcessed, getLandlordSummary
// 🚨 ADDED: phone field + index (as before)

import mongoose from "mongoose";

const paymentTransactionSchema = new mongoose.Schema(
  {
    provider: {
      type: String,
      required: true,
      enum: ["MPESA", "BANK", "PAYPAL", "EQUITY", "COOPERATIVE", "STRIPE", "CASH"]
    },
    providerTransactionId: { type: String, required: true },
    providerRaw: { type: mongoose.Schema.Types.Mixed },
    amount: { type: Number, required: true, min: 0.01 },
    currency: { type: String, default: "KES", uppercase: true },
    
    // Resolution tracking
    originalAccountRef: { type: String },
    resolvedAccountRef: { type: String },
    resolutionMethod: {
      type: String,
      enum: [
        "auto_houseNumber", "auto_phone", "manual", "transferred", "pending",
        "fuzzy_match", "pattern_match", "direct_match", "fuzzy_auto",
        "phone_auto", "pattern_auto", "amount_auto"
      ],
      default: "pending"
    },
    resolutionNotes: { type: String },
    resolutionConfidence: { type: Number, min: 0, max: 1 },
    invoiceNumber: { type: String },
    invoice: { type: mongoose.Schema.Types.ObjectId, ref: "Invoice" },
    landlord: { type: mongoose.Schema.Types.ObjectId, ref: "Landlord", required: true },
    accountRef: { type: String },
    accountNumber: { type: String },
    status: {
      type: String,
      enum: ["PENDING", "APPLIED", "FAILED", "UNAPPLIED", "CREDITED", "RESOLVED", "PARTIAL"],
      default: "PENDING"
    },
    receivedAt: { type: Date, default: Date.now },
    method: {
      type: String,
      enum: ["MPESA", "BANK", "MANUAL", "EQUITY", "CASH", "STK_PUSH"],
      default: "MPESA"
    },
    reference: { type: String },
    tenant: { type: mongoose.Schema.Types.ObjectId, ref: "Tenant" },
    
    // Application details
    application: {
      appliedToInvoices: { type: Number, default: 0 },
      creditedToTenant: { type: Number, default: 0 },
      remainingAmount: { type: Number, default: 0 }
    },
    
    // For manual resolution
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "Admin" },
    resolvedAt: { type: Date },
    
    // Agent information
    collectedBy: { type: mongoose.Schema.Types.ObjectId, ref: "Agent" },
    
    // Audit trail
    processedAt: Date,
    retryCount: { type: Number, default: 0 },
    
    // 🚨 ADDED: Phone for queries
    phone: { type: String }
  },
  { timestamps: true }
);

// 🚨 OPTIMIZED Indexes (same as before)
paymentTransactionSchema.index({ provider: 1, providerTransactionId: 1 }, { unique: true });
paymentTransactionSchema.index({ landlord: 1, status: 1 });
paymentTransactionSchema.index({ originalAccountRef: 1 });
paymentTransactionSchema.index({ resolvedAccountRef: 1 });
paymentTransactionSchema.index({ resolutionMethod: 1 });
paymentTransactionSchema.index({ receivedAt: -1 });
paymentTransactionSchema.index({ tenant: 1 });
paymentTransactionSchema.index({ invoice: 1 });
paymentTransactionSchema.index({ phone: 1 });
paymentTransactionSchema.index({ landlord: 1, receivedAt: -1 });

// 🚨 VIRTUALS
paymentTransactionSchema.virtual('displayAmount').get(function() {
  return `${this.currency} ${this.amount.toLocaleString()}`;
});

paymentTransactionSchema.virtual('isProcessed').get(function() {
  return ['APPLIED', 'CREDITED', 'PARTIAL'].includes(this.status);
});

// 🚨 INSTANCE METHODS
// 1. Generate beautiful receipt (READY TO EMAIL/SMS/PDF)
paymentTransactionSchema.methods.generateReceipt = function() {
  return {
    receiptId: `RCP-${this.providerTransactionId}-${this._id.toString().slice(-6)}`,
    date: this.receivedAt,
    amount: this.amount,
    currency: this.currency,
    provider: this.provider,
    transactionId: this.providerTransactionId,
    appliedToInvoices: this.application.appliedToInvoices,
    creditedAmount: this.application.creditedToTenant,
    remaining: this.application.remainingAmount,
    status: this.status,
    displayAmount: this.displayAmount,
    phone: this.phone,
    tenantName: this.tenant ? this.tenant.name : 'Guest'
  };
};

// 2. Fraud detector (ALERT if 2+ red flags)
paymentTransactionSchema.methods.isSuspicious = function() {
  const flags = [
    this.amount > 100000,                                      // Huge amount
    this.receivedAt.getHours() < 6 || this.receivedAt.getHours() > 22, // Night owl
    this.resolutionConfidence < 0.3,                           // AI unsure
    this.retryCount > 3,                                       // Too many fails
    !this.tenant && this.amount > 5000                         // Anonymous big pay
  ];
  return flags.filter(Boolean).length >= 2;
};

// 🚨 STATIC METHOD: Landlord dashboard summary
paymentTransactionSchema.statics.getLandlordSummary = async function(landlordId, startDate, endDate) {
  const matchStage = {
    landlord: mongoose.Types.ObjectId.createFromHexString(landlordId),
    receivedAt: { $gte: startDate, $lte: endDate }
  };
  const result = await this.aggregate([
    { $match: matchStage },
    {
      $group: {
        _id: '$status',
        count: { $sum: 1 },
        totalAmount: { $sum: '$amount' },
        averageAmount: { $avg: '$amount' },
        minAmount: { $min: '$amount' },
        maxAmount: { $max: '$amount' }
      }
    },
    { $sort: { totalAmount: -1 } }
  ]);
  return result;
};

// Export the model
export default mongoose.model("PaymentTransaction", paymentTransactionSchema);