import mongoose from "mongoose";

const agentSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true, lowercase: true },
    password: { type: String, required: true },
    phone: { type: String, required: true },
    idNumber: { type: String },
    
    // Agent belongs to a landlord
    landlord: { 
      type: mongoose.Schema.Types.ObjectId, 
      ref: "Landlord", 
      required: true 
    },
    
    // Role-based permissions
    role: { 
      type: String, 
      enum: ["manager", "collector", "viewer", "assistant"], 
      default: "collector" 
    },
    
    permissions: {
      canManageTenants: { type: Boolean, default: false },
      canManageProperties: { type: Boolean, default: false },
      canViewPayments: { type: Boolean, default: true },
      canCollectPayments: { type: Boolean, default: true },
      canGenerateInvoices: { type: Boolean, default: false },
      canViewReports: { type: Boolean, default: false },
      canManageMaintenance: { type: Boolean, default: false }
    },
    
    assignedProperties: [{ 
      type: mongoose.Schema.Types.ObjectId, 
      ref: "Property" 
    }],
    
    // Commission structure
    commission: {
      rate: { type: Number, default: 0, min: 0, max: 100 }, // percentage
      type: { type: String, enum: ["percentage", "fixed"], default: "percentage" },
      fixedAmount: { type: Number, default: 0 }
    },
    
    // Performance tracking
    performance: {
      totalCollections: { type: Number, default: 0 },
      totalAmountCollected: { type: Number, default: 0 },
      lastCollectionDate: Date,
      successRate: { type: Number, default: 0 }, // 0-100 percentage
      averageCollectionTime: Number, // in days
      tenantSatisfaction: { type: Number, default: 0 } // 0-5 rating
    },
    
    isActive: { type: Boolean, default: true },
    lastLogin: Date,
    notes: String,
  },
  { timestamps: true }
);

// Indexes for agent queries
agentSchema.index({ landlord: 1, email: 1 });
agentSchema.index({ landlord: 1, isActive: 1 });
agentSchema.index({ "permissions.canCollectPayments": 1 });
agentSchema.index({ role: 1 });

// Pre-save hook for password hashing
agentSchema.pre("save", async function (next) {
  if (!this.isModified("password")) return next();
  try {
    const bcrypt = await import('bcryptjs');
    this.password = await bcrypt.hash(this.password, 12);
    next();
  } catch (error) {
    next(error);
  }
});

// Method to check permissions
agentSchema.methods.hasPermission = function(permission) {
  return this.permissions[permission] === true;
};

// Method to get accessible properties
agentSchema.methods.getAccessibleProperties = async function() {
  if (this.assignedProperties.length > 0) {
    return this.assignedProperties;
  }
  
  // If no specific assignments, return all landlord's properties
  const Property = mongoose.model('Property');
  return await Property.find({ landlord: this.landlord }).select('_id');
};

// Method to calculate commission for a payment
agentSchema.methods.calculateCommission = function(amount) {
  if (this.commission.type === 'percentage') {
    return (amount * this.commission.rate) / 100;
  } else {
    return this.commission.fixedAmount;
  }
};

// Update performance metrics
agentSchema.methods.updatePerformance = function(amountCollected, success = true) {
  if (success) {
    this.performance.totalCollections += 1;
    this.performance.totalAmountCollected += amountCollected;
    this.performance.lastCollectionDate = new Date();
    
    // Recalculate success rate
    const totalAttempts = this.performance.totalCollections + this.performance.failedCollections;
    this.performance.successRate = (this.performance.totalCollections / totalAttempts) * 100;
  }
};

export default mongoose.model("Agent", agentSchema);