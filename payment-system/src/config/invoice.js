// src/models/Invoice.js - FINAL MERGED & ENHANCED
import mongoose from "mongoose";

const invoiceSchema = new mongoose.Schema(
  {
    tenant: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
    },
    landlord: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Landlord",
      required: true,
    },
    property: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Property",
      required: true,
    },
    amount: { type: Number, required: true, min: 0.01 },
    paidAmount: { type: Number, default: 0, min: 0 },
    status: {
      type: String,
      enum: ["UNPAID", "PARTIAL", "PAID", "OVERDUE", "CANCELLED"],
      default: "UNPAID",
    },
    invoiceNumber: {
      type: String,
      unique: true,
      required: true,
    },
    dueDate: { type: Date, required: true },
    issueDate: { type: Date, default: Date.now },

    // Late fee
    lateFee: {
      applied: { type: Boolean, default: false },
      amount: { type: Number, default: 0 },
      daysLate: { type: Number, default: 0 },
      appliedAt: Date
    },

    description: { type: String, default: "Monthly rent invoice" },
    notes: String,

    // Payments
    paymentHistory: [
      {
        provider: {
          type: String,
          enum: ["MPESA", "PAYPAL", "BANK", "CASH", "EQUITY", "CREDIT"],
          default: "MPESA",
        },
        transactionId: String,
        amount: { type: Number, min: 0.01 },
        date: { type: Date, default: Date.now },
        method: String,
        reference: String
      },
    ],
    paymentTransactions: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: "PaymentTransaction"
    }],

    // Recurring
    template: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "InvoiceTemplate"
    },

    // Audit
    createdBy: {
      type: String,
      enum: ["system", "landlord", "agent"],
      default: "system"
    },

    // Reminders
    remindersSent: {
      preDue: { type: Boolean, default: false },
      due: { type: Boolean, default: false },
      overdue: { type: Boolean, default: false }
    }
  },
  { timestamps: true }
);

// === INDEXES (LIGHTNING FAST) ===
invoiceSchema.index({ landlord: 1 });
invoiceSchema.index({ tenant: 1 });
invoiceSchema.index({ property: 1 });
invoiceSchema.index({ status: 1 });
invoiceSchema.index({ dueDate: 1 });
invoiceSchema.index({ invoiceNumber: 1 });           // Fast search
invoiceSchema.index({ "paymentHistory.date": 1 });   // Timeline
invoiceSchema.index({ createdBy: 1 });              // Audit

// === AUTO UPDATE STATUS ===
invoiceSchema.methods.updateStatus = function () {
  const unpaid = this.amount - this.paidAmount;
  if (this.paidAmount <= 0) this.status = "UNPAID";
  else if (unpaid > 0) this.status = "PARTIAL";
  else this.status = "PAID";

  if (this.status !== "PAID" && new Date() > this.dueDate) {
    this.status = "OVERDUE";
  }
};

// === APPLY LATE FEE (10% max KES 1,000) ===
invoiceSchema.methods.applyLateFee = function() {
  if (this.lateFee.applied || this.status === "PAID") return 0;

  const now = new Date();
  const due = new Date(this.dueDate);
  if (now <= due) return 0;

  const daysLate = Math.floor((now - due) / (1000 * 60 * 60 * 24));
  if (daysLate < 1) return 0;

  const base = this.amount - this.lateFee.amount;
  const fee = Math.min(base * 0.1, 1000);

  if (fee > 0) {
    this.amount += fee;
    this.lateFee = {
      applied: true,
      amount: fee,
      daysLate,
      appliedAt: now
    };
    this.updateStatus();
    return fee;
  }
  return 0;
};

// === AUTO-GENERATE INVOICE NUMBER ===
invoiceSchema.pre("validate", function (next) {
  if (!this.invoiceNumber) {
    const rand = Math.random().toString(36).substring(2, 10).toUpperCase();
    this.invoiceNumber = `INV-${Date.now()}-${rand}`;
  }
  next();
});

// === TOTAL OUTSTANDING PER TENANT ===
invoiceSchema.statics.totalOutstandingForTenant = async function (tenantId) {
  const invoices = await this.find({
    tenant: tenantId,
    status: { $in: ["UNPAID", "PARTIAL", "OVERDUE"] }
  }).lean();

  return invoices.reduce((sum, inv) => 
    sum + (inv.amount - inv.paidAmount), 0
  );
};

// === FIX HOT RELOAD ===
if (mongoose.models.Invoice) {
  delete mongoose.models.Invoice;
}

// === EXPORT ===
export default mongoose.model("Invoice", invoiceSchema);