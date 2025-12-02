import mongoose from "mongoose";
import moment from "moment-timezone";

const TIMEZONE = "Africa/Nairobi";

const paymentChannelSchema = new mongoose.Schema(
  {
    provider: {
      type: String,
      required: true,
      enum: ["MPESA", "BANK", "PAYPAL", "EQUITY", "COOPERATIVE", "STRIPE"],
    },
    details: {
      shortcode: String,
      accountRef: String,
      accountNumber: String,
      bankName: String,
      branchCode: String,
      accountName: String,
      swiftCode: String,
    },
    isDefault: { type: Boolean, default: false },
    isVerified: { type: Boolean, default: false },
    verifiedAt: Date,
  },
  { _id: false }
);

const settingsSchema = new mongoose.Schema(
  {
    smsEnabled: { type: Boolean, default: true },
    emailEnabled: { type: Boolean, default: true },
    autoInvoiceEnabled: { type: Boolean, default: true },
    invoiceReminderDays: { type: Number, default: 3, min: 1, max: 7 },
    overdueReminderDays: { type: Number, default: 7, min: 1, max: 30 },
    lateFeeEnabled: { type: Boolean, default: false },
    lateFeePercentage: { type: Number, default: 5, min: 0, max: 20 },
  },
  { _id: false }
);

const landlordSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true },
    phone: { type: String, required: true },
    company: { type: String, trim: true },

    // Subscription & plan
    plan: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SubscriptionPlan",
      required: true,
      default: function () {
        // Expect DEFAULT_PLAN_ID in env for production; keep as function for fresh ObjectId generation
        try {
          return mongoose.Types.ObjectId(process.env.DEFAULT_PLAN_ID);
        } catch (e) {
          // if DEFAULT_PLAN_ID isn't set or invalid, leave null to be validated later
          return null;
        }
      },
    },

    subscription: {
      status: {
        type: String,
        enum: ["trial", "active", "grace", "expired", "suspended", "inactive"],
        default: "trial",
      },
      currentPeriodStart: { type: Date, default: () => moment().tz(TIMEZONE).toDate() },
      currentPeriodEnd: {
        type: Date,
        default: function () {
          return moment().tz(TIMEZONE).add(30, "days").toDate();
        },
      },
      gracePeriodEnd: Date,
      trialEnd: {
        type: Date,
        default: function () {
          return moment().tz(TIMEZONE).add(30, "days").toDate();
        },
      },
      tenantCount: { type: Number, default: 0 },
      propertyCount: { type: Number, default: 0 },
      agentCount: { type: Number, default: 0 },
      autoRenew: { type: Boolean, default: true },
      lastPaymentDate: Date,
      lastPaymentAmount: Number,
      expiredAt: Date,
      deactivatedAt: Date,
      restrictionsLifted: { type: Boolean, default: false },
      restrictionsLiftedBy: { type: mongoose.Schema.Types.ObjectId, ref: "Admin" },
      restrictionsLiftedAt: Date,
      restrictionsLiftedUntil: Date,
    },

    paymentChannels: { type: [paymentChannelSchema], default: [] },
    pushTokens: [{ type: String }],

    settings: { type: settingsSchema, default: () => ({}) },

    properties: [{ type: mongoose.Schema.Types.ObjectId, ref: "Property" }],
    agents: [{ type: mongoose.Schema.Types.ObjectId, ref: "Agent" }],

    registeredBy: { type: mongoose.Schema.Types.ObjectId, ref: "Admin" },
    registrationNotes: String,

    payoutThreshold: { type: Number, default: 10000 },
    isActive: { type: Boolean, default: true },
    verified: { type: Boolean, default: false },
    verificationDate: Date,
    lastLogin: Date,

    // Auth fields
    isFirstLogin: { type: Boolean, default: true },
    passwordResetToken: String,
    passwordResetExpires: Date,
  },
  { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } }
);

// Indexes for efficient queries
landlordSchema.index({ email: 1 });
landlordSchema.index({ "subscription.status": 1 });
landlordSchema.index({ "subscription.currentPeriodEnd": 1 });
landlordSchema.index({ "subscription.gracePeriodEnd": 1 });
landlordSchema.index({ "subscription.restrictionsLiftedUntil": 1 });
landlordSchema.index({ isActive: 1 });
landlordSchema.index({ registeredBy: 1 });
landlordSchema.index({ "subscription.expiredAt": 1 });
landlordSchema.index({ "subscription.deactivatedAt": 1 });

// Remove sensitive fields when converting to JSON / object
function removeSensitive(doc, ret) {
  delete ret.password;
  delete ret.passwordResetToken;
  delete ret.passwordResetExpires;
  // you can remove any other sensitive fields here
  return ret;
}
landlordSchema.set("toJSON", {
  transform: removeSensitive,
});
landlordSchema.set("toObject", {
  transform: removeSensitive,
});

// Pre-save: hash password if modified
landlordSchema.pre("save", async function (next) {
  if (!this.isModified("password")) return next();
  try {
    const bcrypt = (await import("bcryptjs")).default || (await import("bcryptjs"));
    const saltRounds = Number(process.env.BCRYPT_SALT_ROUNDS || 12);
    this.password = await bcrypt.hash(this.password, saltRounds);
    return next();
  } catch (error) {
    return next(error);
  }
});

// Instance methods

landlordSchema.methods.comparePassword = async function (candidate) {
  const bcrypt = (await import("bcryptjs")).default || (await import("bcryptjs"));
  // if password is not set for some reason, fail comparison
  if (!this.password) return false;
  return bcrypt.compare(candidate, this.password);
};

landlordSchema.methods._restrictionsLiftedActive = function () {
  if (this.subscription?.restrictionsLifted && this.subscription?.restrictionsLiftedUntil) {
    return moment(this.subscription.restrictionsLiftedUntil).tz(TIMEZONE).isAfter(moment().tz(TIMEZONE));
  }
  return false;
};

landlordSchema.methods.isSubscriptionActive = function () {
  if (this._restrictionsLiftedActive()) return true;

  if (this.subscription?.status !== "active") return false;
  if (!this.subscription?.currentPeriodEnd) return false;
  return moment(this.subscription.currentPeriodEnd).tz(TIMEZONE).isAfter(moment().tz(TIMEZONE));
};

landlordSchema.methods.isInTrial = function () {
  if (this._restrictionsLiftedActive()) return true;
  if (this.subscription?.status !== "trial") return false;
  if (!this.subscription?.trialEnd) return false;
  return moment(this.subscription.trialEnd).tz(TIMEZONE).isAfter(moment().tz(TIMEZONE));
};

landlordSchema.methods.isInGracePeriod = function () {
  if (this._restrictionsLiftedActive()) return true;
  if (this.subscription?.status !== "grace") return false;
  if (!this.subscription?.gracePeriodEnd) return false;
  return moment(this.subscription.gracePeriodEnd).tz(TIMEZONE).isAfter(moment().tz(TIMEZONE));
};

landlordSchema.methods.canAddTenant = function () {
  if (this._restrictionsLiftedActive()) return true;

  // prefer plan.maxTenants if plan is populated, else fallback to reasonable defaults
  const planMax = this.plan?.maxTenants ?? (typeof this.plan === "object" ? undefined : undefined);
  // If plan is not populated, we cannot reliably enforce limit; default to false (safer) OR fall back to a large number.
  const safeMax = planMax ?? 100; // fallback conservative large number for older records

  if (this.isSubscriptionActive()) {
    return (this.subscription?.tenantCount ?? 0) < safeMax;
  }

  if (this.isInTrial()) {
    return (this.subscription?.tenantCount ?? 0) < 20;
  }

  return false;
};

landlordSchema.methods.canAddProperty = function () {
  if (this._restrictionsLiftedActive()) return true;

  const planMaxProps = this.plan?.maxProperties ?? 50;
  if (!this.isSubscriptionActive()) return false;
  return (this.subscription?.propertyCount ?? 0) < planMaxProps;
};

landlordSchema.methods.canEditTenantDetails = function () {
  if (this._restrictionsLiftedActive()) return true;
  if (this.isInGracePeriod()) return false;
  return this.isSubscriptionActive() || this.isInTrial();
};

landlordSchema.methods.getAccessLevel = function () {
  if (this._restrictionsLiftedActive()) return "full";
  if (this.isSubscriptionActive()) return "full";
  if (this.isInTrial()) return "trial";
  if (this.isInGracePeriod()) return "grace";
  return "expired";
};

landlordSchema.methods.startFreeTrial = function (planId, trialDays = 30) {
  if (planId) this.plan = planId;
  this.subscription = this.subscription || {};
  this.subscription.status = "trial";
  this.subscription.currentPeriodStart = moment().tz(TIMEZONE).toDate();
  this.subscription.trialEnd = moment().tz(TIMEZONE).add(trialDays, "days").toDate();
  this.subscription.currentPeriodEnd = this.subscription.trialEnd;
};

landlordSchema.methods.activateSubscription = function (period = "monthly") {
  this.subscription = this.subscription || {};
  this.subscription.status = "active";
  this.subscription.currentPeriodStart = moment().tz(TIMEZONE).toDate();
  const periodEnd = moment().tz(TIMEZONE);
  if (period === "yearly") {
    periodEnd.add(1, "year");
  } else {
    periodEnd.add(1, "month");
  }
  this.subscription.currentPeriodEnd = periodEnd.toDate();
  this.subscription.lastPaymentDate = moment().tz(TIMEZONE).toDate();
};

landlordSchema.methods.moveToGracePeriod = function (graceDays = 7) {
  this.subscription = this.subscription || {};
  this.subscription.status = "grace";
  this.subscription.gracePeriodEnd = moment().tz(TIMEZONE).add(graceDays, "days").toDate();
};

landlordSchema.methods.expireSubscription = function () {
  this.subscription = this.subscription || {};
  this.subscription.status = "expired";
  this.subscription.gracePeriodEnd = null;
  this.subscription.expiredAt = moment().tz(TIMEZONE).toDate();
};

export default mongoose.model("Landlord", landlordSchema);