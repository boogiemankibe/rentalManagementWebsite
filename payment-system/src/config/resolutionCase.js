// src/models/ResolutionCase.js - FINAL MERGED & OPTIMIZED
import mongoose from "mongoose";

const resolutionCaseSchema = new mongoose.Schema(
  {
    paymentTransaction: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PaymentTransaction",
      required: true
    },
    landlord: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Landlord",
      required: true
    },
    // Case details
    title: { type: String, required: true },
    description: String,
    amount: { type: Number, required: true },
    originalReference: { type: String, required: true },

    // Resolution attempts
    resolutionAttempts: [{
      method: String,
      confidence: Number,
      suggestedTenant: { type: mongoose.Schema.Types.ObjectId, ref: "Tenant" },
      suggestedAccountRef: String,
      timestamp: { type: Date, default: Date.now },
      success: Boolean,
      notes: String
    }],

    // Current status
    status: {
      type: String,
      enum: ["open", "in_progress", "resolved", "escalated", "closed"],
      default: "open"
    },
    priority: {
      type: String,
      enum: ["low", "medium", "high", "critical"],
      default: "medium"
    },

    // Assignment
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: "Admin" },
    assignedAt: Date,

    // Resolution
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "Admin" },
    resolvedAt: Date,
    resolution: {
      action: { type: String, enum: ["applied", "credited", "refunded", "transferred"] },
      targetTenant: { type: mongoose.Schema.Types.ObjectId, ref: "Tenant" },
      notes: String,
      amount: Number
    },

    // Communication
    comments: [{
      user: { type: mongoose.Schema.Types.ObjectId, refPath: 'comments.userModel' },
      userModel: { type: String, enum: ['Admin', 'Landlord'] },
      message: String,
      timestamp: { type: Date, default: Date.now },
      attachments: [String]
    }],

    // SLA tracking
    sla: {
      responseTime: Number,    // hours
      resolutionTime: Number,  // hours
      dueAt: Date
    }
  },
  { timestamps: true }
);

// === INDEXES (FULL & FAST) ===
resolutionCaseSchema.index({ landlord: 1, status: 1 });
resolutionCaseSchema.index({ paymentTransaction: 1 });
resolutionCaseSchema.index({ status: 1, priority: 1 });
resolutionCaseSchema.index({ assignedTo: 1 });
resolutionCaseSchema.index({ "sla.dueAt": 1 });     // 🔥 ADDED: Find overdue
resolutionCaseSchema.index({ createdAt: -1 });     // 🔥 ADDED: Recent first

// === AUTO-SET SLA ON CREATE ===
resolutionCaseSchema.pre("save", function(next) {
  if (this.isNew) {
    const slaHours = {
      critical: 4,
      high: 8,
      medium: 24,
      low: 48
    };
    const hours = slaHours[this.priority] || 24;
    this.sla = {
      responseTime: hours,
      resolutionTime: hours * 2,
      dueAt: new Date(Date.now() + hours * 60 * 60 * 1000)
    };
  }
  next();
});

// === EXPORT ===
export default mongoose.model("ResolutionCase", resolutionCaseSchema);