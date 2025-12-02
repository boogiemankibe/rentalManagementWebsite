// src/models/Tenant.js - FINAL MERGED & ENHANCED
import mongoose from "mongoose";

const tenantSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true },
    phone: { type: String, required: true },
    houseNumber: { type: String, required: true },
    monthlyRent: { type: Number, required: true, min: 0.01 },

    // Contact
    preferredContact: {
      type: String,
      enum: ["SMS", "EMAIL", "WHATSAPP", "ALL"],
      default: "SMS"
    },
    alternatePhone: String,
    emergencyContact: {
      name: String,
      phone: String,
      relationship: String
    },

    // Dates
    startDate: { type: Date, default: Date.now },
    nextDueDate: {
      type: Date,
      default: function () {
        const d = new Date(this.startDate || Date.now());
        d.setMonth(d.getMonth() + 1);
        return d;
      },
    },

    // Status
    status: {
      type: String,
      enum: ["active", "inactive", "pending", "suspended"],
      default: "active"
    },

    // Relations
    landlord: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Landlord",
      required: true
    },
    property: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Property",
      required: true
    },
    agent: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Agent"
    },

    // Credits
    credits: [
      {
        amount: { type: Number, min: 0.01, required: true },
        date: { type: Date, default: Date.now },
        description: { type: String, default: "Prepaid Rent" },
        source: { type: String, enum: ["payment", "refund", "adjustment"], default: "payment" },
        transactionRef: String
      },
    ],

    // Payment prefs
    paymentPreferences: {
      preferredMethod: {
        type: String,
        enum: ["MPESA", "BANK", "CASH", "EQUITY"],
        default: "MPESA"
      },
      mpesaCode: String,
      bankAccount: String
    },

    // Balance
    balance: { type: Number, default: 0 },

    // Stats
    statistics: {
      totalPaid: { type: Number, default: 0 },
      lastPaymentDate: Date,
      averagePaymentTime: { type: Number, default: 0 }, // days
      onTimePayments: { type: Number, default: 0 },
      latePayments: { type: Number, default: 0 }
    },

    notes: String,
  },
  { timestamps: true }
);

// === INDEXES (SUPER FAST) ===
tenantSchema.index({ houseNumber: 1, landlord: 1 }, { unique: true });
tenantSchema.index({ landlord: 1, status: 1 });
tenantSchema.index({ nextDueDate: 1 });
tenantSchema.index({ balance: 1 });
tenantSchema.index({ phone: 1 });                    // M-Pesa matching
tenantSchema.index({ email: 1 });                   // No dupes
tenantSchema.index({ "statistics.lastPaymentDate": 1 }); // Recent payers

// === COMPUTE OUTSTANDING BALANCE ===
tenantSchema.statics.computeOutstanding = async function (tenantId) {
  const Invoice = mongoose.models.Invoice;
  const tenant = await this.findById(tenantId).lean();
  if (!tenant) throw new Error("Tenant not found");

  const unpaid = await Invoice.find({
    tenant: tenantId,
    status: { $in: ["UNPAID", "PARTIAL"] }
  }).lean();

  const invoicesDue = unpaid.reduce((sum, inv) => 
    sum + ((inv.amount || 0) - (inv.paidAmount || 0)), 0
  );

  const credits = (tenant.credits || []).reduce((sum, c) => sum + (c.amount || 0), 0);

  return invoicesDue - credits;
};

// === UPDATE STATS ON PAYMENT ===
tenantSchema.methods.updatePaymentStatistics = function(paymentAmount, isOnTime = true) {
  this.statistics.totalPaid += paymentAmount;
  this.statistics.lastPaymentDate = new Date();

  if (isOnTime) {
    this.statistics.onTimePayments += 1;
  } else {
    this.statistics.latePayments += 1;
  }

  const total = this.statistics.onTimePayments + this.statistics.latePayments;
  if (total > 0) {
    this.statistics.averagePaymentTime = 
      (this.statistics.onTimePayments * 0 + this.statistics.latePayments * 7) / total;
  }
};

// === FIX HOT RELOAD ===
if (mongoose.models.Tenant) {
  delete mongoose.models.Tenant;
}

// === EXPORT ===
export default mongoose.model("Tenant", tenantSchema);