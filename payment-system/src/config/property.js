// src/models/Property.js - MERGED & ENHANCED
import mongoose from "mongoose";

const propertySchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    address: {
      street: { type: String, required: true },
      city: { type: String, required: true },
      state: { type: String },
      postalCode: { type: String },
      country: { type: String, default: "Kenya" }
    },
    // Property details
    type: {
      type: String,
      enum: ["Apartment", "House", "Commercial", "Studio", "Other"],
      default: "Apartment"
    },
    bedrooms: { type: Number, min: 0 },
    bathrooms: { type: Number, min: 0 },
    size: { type: Number }, // sq ft or m²
    amenities: [String],
    rentAmount: { type: Number, required: true, min: 1 },
    securityDeposit: { type: Number, default: 0 },
    maintenanceFee: { type: Number, default: 0 },
    landlord: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Landlord",
      required: true,
    },
    tenants: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: "Tenant"
    }],
    agents: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: "Agent"
    }],
    // Property status
    status: {
      type: String,
      enum: ["active", "inactive", "maintenance", "vacant"],
      default: "active"
    },
    // Additional details
    description: String,
    photos: [String],
    documents: [{
      name: String,
      url: String,
      uploadedAt: { type: Date, default: Date.now }
    }],
    // Location
    location: {
      lat: Number,
      lng: Number
    },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

// === INDEXES ===
propertySchema.index({ landlord: 1 });
propertySchema.index({ tenants: 1 });
propertySchema.index({ isActive: 1 });
propertySchema.index({ status: 1 });
propertySchema.index({ "address.city": 1 });
propertySchema.index({ type: 1 }); // 🔥 ADDED: Fast filter by type

// === VIRTUAL: Occupancy Rate ===
propertySchema.virtual('occupancyRate').get(function() {
  return this.bedrooms > 0 
    ? Math.round((this.tenants.length / this.bedrooms) * 100) 
    : 0;
});

// === METHOD: Has Vacancy? ===
propertySchema.methods.hasVacancy = function() {
  return this.bedrooms > 0 && this.tenants.length < this.bedrooms;
};

// === EXPORT ===
export default mongoose.model("Property", propertySchema);