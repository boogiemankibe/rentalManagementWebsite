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
      index: true,
    },
    

    dueDate: { type: Date, required: true },
    issueDate: { type: Date, default: Date.now },
    
    // Late fee calculation
    lateFee: {
      applied: { type: Boolean, default: false },
      amount: { type: Number, default: 0 },
      appliedDate: Date
    },

    description: { type: String, default: "Monthly rent invoice" },
    notes: String,

    // Payment tracking
    paymentHistory: [
      {
        provider: {
          type: String,
          enum: ["MPESA", "PAYPAL","CREDIT", "BANK", "CASH", "EQUITY"],
          default: "MPESA",
        },
        transactionId: { type: String },
        amount: { type: Number, min: 0.01 },
        date: { type: Date, default: Date.now },
        method: String,
        reference: String
      },
    ],

    // Recurring invoice reference
    template: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "InvoiceTemplate"
    },

    // Payment transactions reference
    paymentTransactions: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: "PaymentTransaction"
    }],

    // Audit fields
    createdBy: {
      type: String,
      enum: ["system", "landlord", "agent"],
      default: "system"
    },
    
    // Notifications
    remindersSent: {
      preDue: { type: Boolean, default: false },
      due: { type: Boolean, default: false },
      overdue: { type: Boolean, default: false }
    }
  },
  { timestamps: true }
);

// Indexes for fast lookups
invoiceSchema.index({ landlord: 1 });
invoiceSchema.index({ tenant: 1 });
invoiceSchema.index({ property: 1 });
invoiceSchema.index({ status: 1 });
invoiceSchema.index({ dueDate: 1 });
invoiceSchema.index({ invoiceNumber: 1 });
invoiceSchema.index({ "paymentHistory.date": 1 });
invoiceSchema.index({ createdBy: 1 });

/**
 * Helper: mark invoice as paid/partial/unpaid automatically
 */
invoiceSchema.methods.updateStatus = function () {
  if (this.paidAmount <= 0) {
    this.status = "UNPAID";
  } else if (this.paidAmount < this.amount) {
    this.status = "PARTIAL";
  } else {
    this.status = "PAID";
  }
};

/**
 * Apply late fee if overdue
 */
invoiceSchema.methods.applyLateFee = function(lateFeePercentage) {
  if (this.status === 'UNPAID' && new Date() > this.dueDate && !this.lateFee.applied) {
    const daysOverdue = Math.floor((new Date() - this.dueDate) / (1000 * 60 * 60 * 24));
    const lateFeeAmount = (this.amount * lateFeePercentage / 100) * Math.ceil(daysOverdue / 30);
    
    this.amount += lateFeeAmount;
    this.lateFee = {
      applied: true,
      amount: lateFeeAmount,
      appliedDate: new Date()
    };
    
    return lateFeeAmount;
  }
  return 0;
};

/**
 * Pre-save hook: ensure invoiceNumber starts with INV pattern if not set
 */
invoiceSchema.pre("validate", function (next) {
  if (!this.invoiceNumber) {
    const randomPart = Math.random().toString(36).substring(2, 10).toUpperCase();
    this.invoiceNumber = `INV-${Date.now()}-${randomPart}`;
  }
  next();
});

/**
 * Static: compute total outstanding per tenant
 */
invoiceSchema.statics.totalOutstandingForTenant = async function (tenantId) {
  const invoices = await this.find({
    tenant: tenantId,
    status: { $in: ["UNPAID", "PARTIAL", "OVERDUE"] },
  }).lean();

  return invoices.reduce(
    (sum, inv) => sum + ((inv.amount || 0) - (inv.paidAmount || 0)),
    0
  );
};

// ✅ Remove model cache (fix for nodemon hot reload)
if (mongoose.models.Invoice) {
  delete mongoose.models.Invoice;
}

export default mongoose.model("Invoice", invoiceSchema);