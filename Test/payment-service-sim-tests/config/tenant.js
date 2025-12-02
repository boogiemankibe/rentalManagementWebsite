import mongoose from "mongoose";

const tenantSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true },
    phone: { type: String, required: true },
    houseNumber: { type: String, required: true },
    monthlyRent: { type: Number, required: true, min: 0.01 },

    // Contact preferences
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

    startDate: { type: Date, default: Date.now },
    nextDueDate: {
      type: Date,
      default: function () {
        const d = new Date(this.startDate || Date.now());
        d.setMonth(d.getMonth() + 1);
        return d;
      },
    },

    status: { 
      type: String, 
      enum: ["active", "inactive", "pending", "suspended"], 
      default: "active" 
    },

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
    

    // Prepaid credits
    credits: [
      {
        amount: { type: Number, min: 0.01, required: true },
        date: { type: Date, default: Date.now },
        description: { type: String, default: "Prepaid Rent" },
        source: { type: String, enum: ["payment", "refund", "adjustment"], default: "payment" },
        transactionRef: String
      },
    ],

    // Payment preferences
    paymentPreferences: {
      preferredMethod: { 
        type: String, 
        enum: ["MPESA", "BANK", "CASH", "EQUITY"], 
        default: "MPESA" 
      },
      mpesaCode: String,
      bankAccount: String
    },

    // Cached net balance (auto-updated)
    balance: { type: Number, default: 0 },
    
    // Statistics
    statistics: {
      totalPaid: { type: Number, default: 0 },
      lastPaymentDate: Date,
      averagePaymentTime: Number, // in days
      onTimePayments: { type: Number, default: 0 },
      latePayments: { type: Number, default: 0 }
    },

    notes: String,
  },
  { timestamps: true }
);

// Indexes
tenantSchema.index({ houseNumber: 1, landlord: 1 }, { unique: true });
tenantSchema.index({ landlord: 1, status: 1 });
tenantSchema.index({ nextDueDate: 1 });
tenantSchema.index({ balance: 1 });
tenantSchema.index({ phone: 1 });
tenantSchema.index({ email: 1 });
tenantSchema.index({ "statistics.lastPaymentDate": 1 });

/**
 * Compute net balance for a tenant:
 * netBalance = sum(unpaid invoice amounts after paidAmount) - sum(credits)
 * Positive = owes money; Negative = has credit.
 */
tenantSchema.statics.computeOutstanding = async function (tenantId) {
  const Invoice = mongoose.models.Invoice;
  const tenant = await this.findById(tenantId).lean();
  if (!tenant) throw new Error("Tenant not found");

  // Sum unpaid invoice balances
  const unpaid = await Invoice.find({ 
    tenant: tenantId, 
    status: { $in: ["UNPAID", "PARTIAL"] } 
  }).lean();
  
  const invoicesDue = unpaid.reduce((sum, inv) => 
    sum + ((inv.amount || 0) - (inv.paidAmount || 0)), 0);

  // Sum credits
  const credits = (tenant.credits || []).reduce((sum, c) => sum + (c.amount || 0), 0);

  return invoicesDue - credits;
};

// Update statistics when payment is made
tenantSchema.methods.updatePaymentStatistics = function(paymentAmount, isOnTime = true) {
  this.statistics.totalPaid += paymentAmount;
  this.statistics.lastPaymentDate = new Date();
  
  if (isOnTime) {
    this.statistics.onTimePayments += 1;
  } else {
    this.statistics.latePayments += 1;
  }
  
  // Calculate average payment time (simplified)
  const totalPayments = this.statistics.onTimePayments + this.statistics.latePayments;
  if (totalPayments > 0) {
    this.statistics.averagePaymentTime = 
      (this.statistics.onTimePayments * 0 + this.statistics.latePayments * 7) / totalPayments;
  }
};

// Clear model cache on reload
if (mongoose.models.Tenant) {
  delete mongoose.models.Tenant;
}

export default mongoose.model("Tenant", tenantSchema);