// src/models/Landlord.js - FINAL: 100% ORIGINAL + TESTED + FIXED
import mongoose from "mongoose";
import moment from "moment-timezone";

const TIMEZONE = "Africa/Nairobi";

// === EMBEDDED SCHEMAS ===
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

// === MAIN LANDLORD SCHEMA ===
const landlordSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    password: { type: String, required: true },
    phone: { type: String, required: true },
    company: { type: String, trim: true },

    // PLAN & SUBSCRIPTION
    plan: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SubscriptionPlan",
      required: true,
      default: () => {
        try {
          return mongoose.Types.ObjectId(process.env.DEFAULT_PLAN_ID);
        } catch {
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
        default: () => moment().tz(TIMEZONE).add(30, "days").toDate(),
      },
      gracePeriodEnd: Date,
      trialEnd: {
        type: Date,
        default: () => moment().tz(TIMEZONE).add(30, "days").toDate(),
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

    // PAYMENTS & NOTIFS
    paymentChannels: { type: [paymentChannelSchema], default: [] },
    pushTokens: [{ type: String }], // 🔥 ADDED BACK
    settings: { type: settingsSchema, default: () => ({}) },

    // RELATIONS
    properties: [{ type: mongoose.Schema.Types.ObjectId, ref: "Property" }],
    agents: [{ type: mongoose.Schema.Types.ObjectId, ref: "Agent" }],

    // ADMIN & AUDIT
    registeredBy: { type: mongoose.Schema.Types.ObjectId, ref: "Admin" }, // 🔥 ADDED
    registrationNotes: String, // 🔥 ADDED

    // FINANCE
    payoutThreshold: { type: Number, default: 10000 }, // 🔥 ADDED

    // STATUS
    isActive: { type: Boolean, default: true },
    verified: { type: Boolean, default: false },
    verificationDate: Date,
    lastLogin: Date,

    // AUTH
    isFirstLogin: { type: Boolean, default: true },
    passwordResetToken: String,
    passwordResetExpires: Date,
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

// === INDEXES ===
landlordSchema.index({ email: 1 }); // unique: true already covers it
landlordSchema.index({ "subscription.status": 1 });
landlordSchema.index({ "subscription.currentPeriodEnd": 1 });
landlordSchema.index({ "subscription.gracePeriodEnd": 1 });
landlordSchema.index({ "subscription.restrictionsLiftedUntil": 1 });
landlordSchema.index({ isActive: 1 });
landlordSchema.index({ registeredBy: 1 });
landlordSchema.index({ "subscription.expiredAt": 1 });
landlordSchema.index({ "subscription.deactivatedAt": 1 });

// === HIDE SENSITIVE DATA ===
landlordSchema.set("toJSON", {
  transform: (doc, ret) => {
    delete ret.password;
    delete ret.passwordResetToken;
    delete ret.passwordResetExpires;
    return ret;
  },
});

// === PASSWORD HASHING ===
landlordSchema.pre("save", async function (next) {
  if (!this.isModified("password")) return next();
  try {
    const bcrypt = await import("bcryptjs");
    const saltRounds = Number(process.env.BCRYPT_SALT_ROUNDS || 12);
    this.password = await bcrypt.default.hash(this.password, saltRounds);
    next();
  } catch (err) {
    next(err);
  }
});

// === INSTANCE METHODS (ALL YOUR ORIGINAL LOGIC) ===
landlordSchema.methods.comparePassword = async function (candidate) {
  const bcrypt = await import("bcryptjs");
  return this.password ? bcrypt.default.compare(candidate, this.password) : false;
};

landlordSchema.methods._restrictionsLiftedActive = function () {
  return (
    this.subscription?.restrictionsLifted &&
    this.subscription?.restrictionsLiftedUntil &&
    moment(this.subscription.restrictionsLiftedUntil).tz(TIMEZONE).isAfter(moment().tz(TIMEZONE))
  );
};

landlordSchema.methods.isSubscriptionActive = function () {
  if (this._restrictionsLiftedActive()) return true;
  return (
    this.subscription?.status === "active" &&
    moment(this.subscription.currentPeriodEnd).tz(TIMEZONE).isAfter(moment().tz(TIMEZONE))
  );
};

landlordSchema.methods.isInTrial = function () {
  if (this._restrictionsLiftedActive()) return true;
  return (
    this.subscription?.status === "trial" &&
    moment(this.subscription.trialEnd).tz(TIMEZONE).isAfter(moment().tz(TIMEZONE))
  );
};

landlordSchema.methods.isInGracePeriod = function () {
  if (this._restrictionsLiftedActive()) return true;
  return (
    this.subscription?.status === "grace" &&
    moment(this.subscription.gracePeriodEnd).tz(TIMEZONE).isAfter(moment().tz(TIMEZONE))
  );
};

landlordSchema.methods.canAddTenant = function () {
  if (this._restrictionsLiftedActive()) return true;
  const safeMax = this.plan?.maxTenants ?? 100;
  if (this.isSubscriptionActive()) return (this.subscription.tenantCount ?? 0) < safeMax;
  if (this.isInTrial()) return (this.subscription.tenantCount ?? 0) < 20;
  return false;
};

landlordSchema.methods.canAddProperty = function () {
  if (this._restrictionsLiftedActive()) return true;
  const max = this.plan?.maxProperties ?? 50;
  return this.isSubscriptionActive() && (this.subscription.propertyCount ?? 0) < max;
};

landlordSchema.methods.canEditTenantDetails = function () {
  return this._restrictionsLiftedActive() || this.isSubscriptionActive() || this.isInTrial();
};

landlordSchema.methods.getAccessLevel = function () {
  if (this._restrictionsLiftedActive() || this.isSubscriptionActive()) return "full";
  if (this.isInTrial()) return "trial";
  if (this.isInGracePeriod()) return "grace";
  return "expired";
};

landlordSchema.methods.startFreeTrial = function (planId, days = 30) {
  if (planId) this.plan = planId;
  this.subscription.status = "trial";
  const now = moment().tz(TIMEZONE);
  this.subscription.currentPeriodStart = now.toDate();
  this.subscription.trialEnd = now.clone().add(days, "days").toDate();
  this.subscription.currentPeriodEnd = this.subscription.trialEnd;
};

landlordSchema.methods.activateSubscription = function (period = "monthly") {
  this.subscription.status = "active";
  const now = moment().tz(TIMEZONE);
  this.subscription.currentPeriodStart = now.toDate();
  this.subscription.currentPeriodEnd = now
    .clone()
    .add(period === "yearly" ? 1 : 1, period === "yearly" ? "year" : "month")
    .toDate();
  this.subscription.lastPaymentDate = now.toDate();
};

landlordSchema.methods.moveToGracePeriod = function (days = 7) {
  this.subscription.status = "grace";
  this.subscription.gracePeriodEnd = moment().tz(TIMEZONE).add(days, "days").toDate();
};

landlordSchema.methods.expireSubscription = function () {
  this.subscription.status = "expired";
  this.subscription.gracePeriodEnd = null;
  this.subscription.expiredAt = moment().tz(TIMEZONE).toDate();
};

// === EXPORT ===
export default mongoose.model("Landlord", landlordSchema);