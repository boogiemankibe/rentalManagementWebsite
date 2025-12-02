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
    email: { 
      type: String, 
      required: true, 
      unique: true, // This creates the necessary unique index
      lowercase: true, 
      trim: true 
    },
    password: { type: String, required: true },
    phone: { type: String, required: true },
    company: { type: String, trim: true },

    plan: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SubscriptionPlan",
      required: true,
      default: function () {
        try {
          // This ensures a default ID is available, falling back safely.
          return mongoose.Types.ObjectId(process.env.DEFAULT_PLAN_ID || '000000000000000000000000');
        } catch (e) {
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
    },

    paymentChannels: { type: [paymentChannelSchema], default: [] },
    settings: { type: settingsSchema, default: () => ({}) },

    properties: [{ type: mongoose.Schema.Types.ObjectId, ref: "Property" }],
    agents: [{ type: mongoose.Schema.Types.ObjectId, ref: "Agent" }],

    payoutThreshold: { type: Number, default: 10000 },
    isActive: { type: Boolean, default: true },
    verified: { type: Boolean, default: false },
    verificationDate: Date,
    lastLogin: Date,

    isFirstLogin: { type: Boolean, default: true },
    passwordResetToken: String,
    passwordResetExpires: Date,
  },
  { timestamps: true }
);

// Indexes - NO DUPLICATES!
// Removed: landlordSchema.index({ email: 1 }); - It's covered by unique: true
landlordSchema.index({ "subscription.status": 1 });
landlordSchema.index({ "subscription.currentPeriodEnd": 1 });
landlordSchema.index({ isActive: 1 });

// Remove sensitive fields
landlordSchema.set("toJSON", {
  transform: function(doc, ret) {
    delete ret.password;
    delete ret.passwordResetToken;
    delete ret.passwordResetExpires;
    return ret;
  }
});

// Password hashing
landlordSchema.pre("save", async function (next) {
  if (!this.isModified("password")) return next();
  try {
    const bcrypt = await import("bcryptjs");
    const saltRounds = Number(process.env.BCRYPT_SALT_ROUNDS || 12);
    this.password = await bcrypt.default.hash(this.password, saltRounds);
    return next();
  } catch (error) {
    return next(error);
  }
});

// Instance methods
landlordSchema.methods.comparePassword = async function (candidate) {
  const bcrypt = await import("bcryptjs");
  if (!this.password) return false;
  return bcrypt.default.compare(candidate, this.password);
};

landlordSchema.methods.isSubscriptionActive = function () {
  if (this.subscription?.status !== "active") return false;
  if (!this.subscription?.currentPeriodEnd) return false;
  return moment(this.subscription.currentPeriodEnd).tz(TIMEZONE).isAfter(moment().tz(TIMEZONE));
};

export default mongoose.model("Landlord", landlordSchema);
