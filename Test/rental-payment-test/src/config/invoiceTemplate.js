// models/invoiceTemplate.js
import mongoose from "mongoose";

const invoiceTemplateSchema = new mongoose.Schema(
  {
    landlord: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Landlord",
      required: true,
      index: true,
    },
    tenant: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Tenant",
      required: true,
      index: true,
    },
    property: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Property",
      required: true,
    },

    amount: { type: Number, required: true, min: 0 },

    // How often the invoice should repeat
    interval: {
      type: String,
      enum: ["MONTHLY", "WEEKLY", "BIWEEKLY", "QUARTERLY", "CUSTOM"],
      default: "MONTHLY",
    },

    // Used only if interval === 'CUSTOM'
    customDays: { type: Number, min: 1, max: 365 },

    // Dates
    startDate: { type: Date, default: Date.now },
    nextDueDate: { type: Date },
    endDate: { type: Date }, // optional stop date for the recurring plan

    // Extra billing settings
    settings: {
      autoApplyCredits: { type: Boolean, default: true },
      sendReminders: { type: Boolean, default: true },
      includeLateFees: { type: Boolean, default: false },
      lateFeePercentage: {
        type: Number,
        default: 5,
        min: 0,
        max: 20,
        validate: {
          validator: function (v) {
            // If late fees are enabled, percentage must be > 0
            return !this.settings.includeLateFees || v > 0;
          },
          message:
            "lateFeePercentage must be greater than 0 when includeLateFees is true",
        },
      },
    },

    // Whether this template is active
    active: { type: Boolean, default: true },

    lastGeneratedAt: { type: Date },
    notes: { type: String, trim: true },

    // Audit
    createdBy: {
      type: String,
      enum: ["system", "landlord", "agent"],
      default: "landlord",
    },
  },
  { timestamps: true }
);

//
// 🚧 1️⃣ Validation middleware: Ensure customDays exists if interval is CUSTOM
//
invoiceTemplateSchema.pre("validate", function (next) {
  if (this.interval === "CUSTOM" && !this.customDays) {
    return next(new Error("customDays is required when interval is CUSTOM"));
  }
  next();
});

//
// 🚧 2️⃣ Pre-save middleware: Automatically calculate nextDueDate when creating
//
invoiceTemplateSchema.pre("save", function (next) {
  if (!this.nextDueDate) {
    const n = new Date(this.startDate || Date.now());

    switch (this.interval) {
      case "MONTHLY":
        n.setMonth(n.getMonth() + 1);
        break;
      case "WEEKLY":
        n.setDate(n.getDate() + 7);
        break;
      case "BIWEEKLY":
        n.setDate(n.getDate() + 14);
        break;
      case "QUARTERLY":
        n.setMonth(n.getMonth() + 3);
        break;
      case "CUSTOM":
        n.setDate(n.getDate() + (this.customDays || 30));
        break;
      default:
        n.setMonth(n.getMonth() + 1);
    }

    this.nextDueDate = n;
  }
  next();
});

//
// 🚀 3️⃣ Instance method: Update nextDueDate after invoice generation
//
invoiceTemplateSchema.methods.updateNextDueDate = function () {
  const n = new Date(this.nextDueDate || this.startDate || Date.now());

  switch (this.interval) {
    case "MONTHLY":
      n.setMonth(n.getMonth() + 1);
      break;
    case "WEEKLY":
      n.setDate(n.getDate() + 7);
      break;
    case "BIWEEKLY":
      n.setDate(n.getDate() + 14);
      break;
    case "QUARTERLY":
      n.setMonth(n.getMonth() + 3);
      break;
    case "CUSTOM":
      n.setDate(n.getDate() + (this.customDays || 30));
      break;
    default:
      n.setMonth(n.getMonth() + 1);
  }

  this.lastGeneratedAt = new Date();
  this.nextDueDate = n;
  return this.nextDueDate;
};

//
// ⚡ 4️⃣ Static method: Find templates that are due for invoice generation
//
invoiceTemplateSchema.statics.findDueTemplates = async function () {
  const now = new Date();
  return await this.find({
    active: true,
    nextDueDate: { $lte: now },
    $or: [
      { endDate: null },
      { endDate: { $gte: now } }, // still within the active range
    ],
  });
};

//
// ⚙️ 5️⃣ Indexes for performance
//
invoiceTemplateSchema.index({ landlord: 1, active: 1 });
invoiceTemplateSchema.index({ tenant: 1, active: 1 }); // compound index
invoiceTemplateSchema.index({ nextDueDate: 1 });

export default mongoose.model("InvoiceTemplate", invoiceTemplateSchema);
