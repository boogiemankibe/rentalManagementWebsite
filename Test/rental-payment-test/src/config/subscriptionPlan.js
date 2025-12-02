import mongoose from "mongoose";

const subscriptionPlanSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true }, // "Trial", "Basic", "Standard", etc.
    tier: { type: String, required: true, unique: true }, // "trial", "1-5", "6-10", etc.
    
    limits: {
      minTenants: { type: Number, required: true },
      maxTenants: { type: Number, required: true }, // -1 for unlimited
      maxProperties: { type: Number, required: true },
      maxAgents: { type: Number, default: 5 },
      maxTemplates: { type: Number, default: 10 },
    },
    
    pricing: {
      monthly: { type: Number, required: true },
      yearly: { type: Number }, // Can be null for trial
      currency: { type: String, default: "KES" },
      setupFee: { type: Number, default: 0 },
    },
    
    features: {
      smsNotifications: { type: Boolean, default: false },
      emailNotifications: { type: Boolean, default: true },
      autoInvoicing: { type: Boolean, default: true },
      paymentReminders: { type: Boolean, default: false },
      advancedReports: { type: Boolean, default: false },
      apiAccess: { type: Boolean, default: false },
      prioritySupport: { type: Boolean, default: false },
      customBranding: { type: Boolean, default: false },
      bulkOperations: { type: Boolean, default: false },
    },
    
    isActive: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
    trialDays: { type: Number, default: 30 },
  },
  { timestamps: true }
);

// Indexes
subscriptionPlanSchema.index({ tier: 1 });
subscriptionPlanSchema.index({ isActive: 1, sortOrder: 1 });

// Static method to seed pricing plans
subscriptionPlanSchema.statics.seedPlans = async function() {
  const plans = [
    {
      name: "Trial",
      tier: "trial",
      limits: { minTenants: 0, maxTenants: 5, maxProperties: 3, maxAgents: 1, maxTemplates: 5 },
      pricing: { monthly: 0, yearly: 0 },
      features: {
        smsNotifications: false,
        emailNotifications: true,
        autoInvoicing: false,
        paymentReminders: false,
        advancedReports: false,
      },
      sortOrder: 0,
    },
    {
      name: "Basic",
      tier: "1-5",
      limits: { minTenants: 1, maxTenants: 5, maxProperties: 5, maxAgents: 2, maxTemplates: 10 },
      pricing: { monthly: 500, yearly: 5000 },
      features: {
        smsNotifications: false,
        emailNotifications: true,
        autoInvoicing: true,
        paymentReminders: true,
      },
      sortOrder: 1,
    },
    {
      name: "Standard",
      tier: "6-10",
      limits: { minTenants: 6, maxTenants: 10, maxProperties: 10, maxAgents: 3, maxTemplates: 15 },
      pricing: { monthly: 1000, yearly: 10000 },
      features: {
        smsNotifications: true,
        emailNotifications: true,
        autoInvoicing: true,
        paymentReminders: true,
        advancedReports: false,
      },
      sortOrder: 2,
    },
    {
      name: "Professional",
      tier: "11-20",
      limits: { minTenants: 11, maxTenants: 20, maxProperties: 20, maxAgents: 5, maxTemplates: 25 },
      pricing: { monthly: 2000, yearly: 20000 },
      features: {
        smsNotifications: true,
        emailNotifications: true,
        autoInvoicing: true,
        paymentReminders: true,
        advancedReports: true,
        apiAccess: false,
      },
      sortOrder: 3,
    },
    {
      name: "Business",
      tier: "21-35",
      limits: { minTenants: 21, maxTenants: 35, maxProperties: 35, maxAgents: 10, maxTemplates: 50 },
      pricing: { monthly: 3000, yearly: 30000 },
      features: {
        smsNotifications: true,
        emailNotifications: true,
        autoInvoicing: true,
        paymentReminders: true,
        advancedReports: true,
        apiAccess: true,
        bulkOperations: true,
      },
      sortOrder: 4,
    },
    {
      name: "Enterprise",
      tier: "36-50",
      limits: { minTenants: 36, maxTenants: 50, maxProperties: 50, maxAgents: 20, maxTemplates: 100 },
      pricing: { monthly: 4000, yearly: 40000 },
      features: {
        smsNotifications: true,
        emailNotifications: true,
        autoInvoicing: true,
        paymentReminders: true,
        advancedReports: true,
        apiAccess: true,
        prioritySupport: true,
        customBranding: true,
        bulkOperations: true,
      },
      sortOrder: 5,
    },
    {
      name: "Unlimited",
      tier: "51+",
      limits: { minTenants: 51, maxTenants: -1, maxProperties: -1, maxAgents: -1, maxTemplates: -1 },
      pricing: { monthly: 7000, yearly: 70000 },
      features: {
        smsNotifications: true,
        emailNotifications: true,
        autoInvoicing: true,
        paymentReminders: true,
        advancedReports: true,
        apiAccess: true,
        prioritySupport: true,
        customBranding: true,
        bulkOperations: true,
      },
      sortOrder: 6,
    },
  ];

  for (const plan of plans) {
    await this.findOneAndUpdate(
      { tier: plan.tier },
      plan,
      { upsert: true, new: true }
    );
  }

  console.log(`✅ Seeded ${plans.length} subscription plans`);
  return plans;
};

// Static method to get available plans
subscriptionPlanSchema.statics.getAvailablePlans = function() {
  return this.find({ isActive: true }).sort({ sortOrder: 1 });
};

// Method to check if plan supports feature
subscriptionPlanSchema.methods.supportsFeature = function(feature) {
  return this.features[feature] === true;
};

// Method to get yearly savings
subscriptionPlanSchema.methods.getYearlySavings = function() {
  if (!this.pricing.yearly) return 0;
  const monthlyTotal = this.pricing.monthly * 12;
  return monthlyTotal - this.pricing.yearly;
};

// Method to get savings percentage
subscriptionPlanSchema.methods.getSavingsPercentage = function() {
  const savings = this.getYearlySavings();
  if (savings <= 0) return 0;
  const monthlyTotal = this.pricing.monthly * 12;
  return Math.round((savings / monthlyTotal) * 100);
};

// Find plan by tenant count
subscriptionPlanSchema.statics.findPlanByTenantCount = async function(tenantCount) {
  const plans = await this.find({ isActive: true }).sort({ sortOrder: 1 });
  
  for (const plan of plans) {
    if (plan.limits.maxTenants === -1) {
      // Unlimited plan
      if (tenantCount >= plan.limits.minTenants) return plan;
    } else {
      // Regular plan
      if (tenantCount >= plan.limits.minTenants && tenantCount <= plan.limits.maxTenants) {
        return plan;
      }
    }
  }
  
  return null; // No suitable plan found
};

export default mongoose.model("SubscriptionPlan", subscriptionPlanSchema);
