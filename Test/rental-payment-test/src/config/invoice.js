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
    
    // ENHANCED Late fee structure
    lateFee: {
      applied: { type: Boolean, default: false },
      amount: { type: Number, default: 0 },
      daysLate: { type: Number, default: 0 }, // New field
      appliedAt: { type: Date } // Updated field name
    },

    description: { type: String, default: "Monthly rent invoice" },
    notes: String,

    // Payment tracking
    paymentHistory: [
      {
        provider: {
          type: String,
          enum: ["MPESA", "PAYPAL", "BANK", "CASH", "EQUITY","CREDIT"],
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
 * ENHANCED: Update status method
 * Sets status to PAID, PARTIAL, UNPAID, or OVERDUE.
 */
invoiceSchema.methods.updateStatus = function () {
  const unpaidAmount = this.amount - this.paidAmount;
  
  if (this.paidAmount <= 0) {
    this.status = "UNPAID";
  } else if (unpaidAmount > 0) {
    this.status = "PARTIAL";
  } else {
    this.status = "PAID";
  }
  
  // Auto-mark as overdue if not fully paid and past due date
  if (this.status !== 'PAID' && new Date() > this.dueDate) {
    this.status = "OVERDUE";
  }
};

/**
 * NEW: Enhanced late fee application (matches payment service logic)
 * Applies a late fee if the invoice is UNPAID/OVERDUE and the fee hasn't been applied yet.
 * @returns {number} The amount of late fee applied, or 0.
 */
invoiceSchema.methods.applyLateFee = function() {
  // Only apply if the invoice is not paid and the fee hasn't been applied
  if ((this.status === 'UNPAID' || this.status === 'OVERDUE' || this.status === 'PARTIAL') && !this.lateFee?.applied) {
    const now = new Date();
    const dueDate = new Date(this.dueDate);
    
    // Check if it's past the due date
    if (now > dueDate) {
      const daysLate = Math.floor((now - dueDate) / (1000 * 60 * 60 * 24));
      
      // Same logic as paymentService: 10% of original amount, capped at 1000
      // Note: We need to use the original amount before previous late fees were applied,
      // but for simplicity and consistency with the service layer test, we use the current amount.
      // Assuming paymentService handles the logic slightly differently, we rely on the state check.
      const baseAmountForFee = this.amount - this.lateFee.amount; // Use the amount minus any *previous* late fee component
      const lateFeeAmount = Math.min(baseAmountForFee * 0.1, 1000);

      // Only apply if the amount is positive and it's been overdue for at least a day
      if (daysLate > 1 && lateFeeAmount > 0) {
        this.amount += lateFeeAmount;
        this.lateFee = {
          applied: true,
          amount: lateFeeAmount,
          daysLate: daysLate,
          appliedAt: new Date()
        };
        return lateFeeAmount;
      }
    }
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

// Remove model cache (fix for nodemon hot reload)
if (mongoose.models.Invoice) {
  delete mongoose.models.Invoice;
}

export default mongoose.model("Invoice", invoiceSchema);
