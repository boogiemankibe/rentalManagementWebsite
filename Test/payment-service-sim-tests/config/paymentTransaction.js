// config/paymentTransaction.js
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

    // ── Resolution tracking ───────────────────────────────────────
    originalAccountRef: { type: String },               // What was originally provided
    resolvedAccountRef: { type: String },               // What we resolved it to
    resolutionMethod: {
      type: String,
      enum: [
        // ← your original values
        "auto_houseNumber", "auto_phone", "manual", "transferred",
        "pending", "fuzzy_match", "pattern_match",

        // ← **NEW** values required by the resolution engine
        "direct_match", "fuzzy_auto", "phone_auto",
        "pattern_auto", "amount_auto"
      ],
      default: "pending"
    },
    resolutionNotes: { type: String },
    resolutionConfidence: { type: Number, min: 0, max: 1 },

    invoiceNumber: { type: String },
    invoice: { type: mongoose.Schema.Types.ObjectId, ref: "Invoice" },
    landlord: { type: mongoose.Schema.Types.ObjectId, ref: "Landlord", required: true },
    accountRef: { type: String },          // houseNumber or BillRefNumber
    accountNumber: { type: String },

    status: {
      type: String,
      enum: [
        "PENDING", "APPLIED", "FAILED", "UNAPPLIED",
        "CREDITED", "RESOLVED", "REFUNDED", "PARTIAL"
      ],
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

    // ── Application details ───────────────────────────────────────
    application: {
      appliedToInvoices: { type: Number, default: 0 },
      creditedToTenant: { type: Number, default: 0 },
      remainingAmount: { type: Number, default: 0 }
    },

    // ── For manual resolution ─────────────────────────────────────
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "Admin" },
    resolvedAt: { type: Date },

    // ── Refund information ───────────────────────────────────────
    refund: {
      status: { type: String, enum: ["none", "pending", "processed", "failed"], default: "none" },
      amount: Number,
      reason: String,
      processedAt: Date,
      processedBy: { type: mongoose.Schema.Types.ObjectId, ref: "Admin" }
    },

    // ── Agent information ───────────────────────────────────────
    collectedBy: { type: mongoose.Schema.Types.ObjectId, ref: "Agent" },

    // ── Audit trail ───────────────────────────────────────────────
    processedAt: Date,
    retryCount: { type: Number, default: 0 }
  },
  { timestamps: true }
);

// ── Indexes (unchanged) ───────────────────────────────────────
paymentTransactionSchema.index({ provider: 1, providerTransactionId: 1 }, { unique: true });
paymentTransactionSchema.index({ landlord: 1, status: 1 });
paymentTransactionSchema.index({ originalAccountRef: 1 });
paymentTransactionSchema.index({ resolvedAccountRef: 1 });
paymentTransactionSchema.index({ resolutionMethod: 1 });
paymentTransactionSchema.index({ receivedAt: -1 });
paymentTransactionSchema.index({ tenant: 1 });
paymentTransactionSchema.index({ invoice: 1 });
paymentTransactionSchema.index({ "refund.status": 1 });

export default mongoose.model("PaymentTransaction", paymentTransactionSchema);