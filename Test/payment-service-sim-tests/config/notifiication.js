import mongoose from 'mongoose';

// Sub-schema for per-channel delivery tracking
const deliveryStatusSubSchema = new mongoose.Schema({
  status: { 
    type: String, 
    enum: ['pending', 'queued', 'delivered', 'failed', 'skipped'], 
    default: 'pending' 
  },
  attempts: { type: Number, default: 0 },
  sentAt: Date,
  deliveredAt: Date,
  openedAt: Date,      // email
  clickedAt: Date,     // email/push
  error: String,
  errorCode: String,
  provider: String,
  messageId: String,
  cost: Number,        // sms
  tokens: Number,      // push
  successCount: Number,// push
  failureCount: Number // push
}, { _id: false });

const notificationSchema = new mongoose.Schema({
  // Recipients
  landlord: { type: mongoose.Schema.Types.ObjectId, ref: 'Landlord', required: true },
  tenant:   { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant' },
  agent:    { type: mongoose.Schema.Types.ObjectId, ref: 'Agent' },
  admin:    { type: mongoose.Schema.Types.ObjectId, ref: 'Admin' },

  // Categorization
  context: { 
    type: String, 
    enum: ['subscription', 'invoice', 'tenant', 'payment', 'system', 'aggregated'], 
    required: true 
  },
  targetId: { type: mongoose.Schema.Types.ObjectId },
  targetModel: { type: String, enum: ['Tenant', 'Invoice', 'Payment', 'Subscription'] },

  type: { 
    type: String, 
    enum: [
      'payment_received', 'invoice_generated', 'invoice_overdue', 'invoice_reminder',
      'subscription_renewal', 'subscription_reminder', 'subscription_expiring_soon',
      'trial_ending', 'grace_period_ending', 'trial_expired', 'subscription_expired', 
      'grace_period_expired', 'account_locked', 'account_disabled', 'usage_overage', 
      'usage_warning', 'limit_exceeded', 'tenant_welcome', 
      'payment_received_aggregated', 'invoice_generated_aggregated', 'system_test'
    ], 
    required: true 
  },

  title: { type: String, required: true },
  message: { type: String, required: true },
  priority: { 
    type: String, 
    enum: ['low', 'medium', 'high', 'critical'], 
    default: 'medium' 
  },
  status: { 
    type: String, 
    enum: ['unread', 'read', 'archived'], 
    default: 'unread' 
  },

  action: {
    type: { type: String, enum: ['url', 'api'] },
    label: String,
    url: String
  },

  metadata: { type: mongoose.Schema.Types.Mixed },

  // Per-channel delivery tracking
  deliveryStatus: {
    sms:   { type: deliveryStatusSubSchema, default: () => ({}) },
    email: { type: deliveryStatusSubSchema, default: () => ({}) },
    push:  { type: deliveryStatusSubSchema, default: () => ({}) }
  },

  // Aggregation
  isAggregated: { type: Boolean, default: false },
  aggregatedCount: Number,
  originalNotifications: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Notification' }],

  // Timestamps
  readAt: Date,
  expiresAt: { 
    type: Date, 
    default: () => new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) // 30 days
  },
  scheduledFor: Date
}, { 
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Indexes for performance
notificationSchema.index({ landlord: 1, status: 1, createdAt: -1 });
notificationSchema.index({ tenant: 1, status: 1, createdAt: -1 });
notificationSchema.index({ context: 1 });
notificationSchema.index({ type: 1 });
notificationSchema.index({ priority: 1, createdAt: -1 });
notificationSchema.index({ scheduledFor: 1 }, { sparse: true });
notificationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 }); // TTL
notificationSchema.index({ landlord: 1, context: 1, status: 1 });
notificationSchema.index({ 'deliveryStatus.sms.status': 1 });
notificationSchema.index({ 'deliveryStatus.email.status': 1 });
notificationSchema.index({ 'deliveryStatus.push.status': 1 });

// Instance methods
notificationSchema.methods.markAsRead = function() {
  this.status = 'read';
  this.readAt = new Date();
  return this.save();
};

notificationSchema.methods.updateDeliveryStatus = function(channel, status, extraFields = {}) {
  if (!['sms', 'email', 'push'].includes(channel)) {
    throw new Error(`Invalid channel: ${channel}`);
  }

  const now = new Date();
  const currentStatus = this.deliveryStatus[channel] || {};
  
  // Merge with new fields
  const updatedStatus = {
    ...currentStatus,
    status,
    ...extraFields
  };

  // Auto-set timestamps
  if (status === 'queued' && !updatedStatus.sentAt) {
    updatedStatus.sentAt = now;
  }
  if (status === 'delivered' && !updatedStatus.deliveredAt) {
    updatedStatus.deliveredAt = now;
  }

  this.deliveryStatus[channel] = updatedStatus;
  return this.save();
};

// Static methods
notificationSchema.statics.getUnreadCount = function(recipientId, recipientType = 'landlord') {
  const query = { status: 'unread' };
  query[recipientType] = recipientId;
  return this.countDocuments(query);
};

notificationSchema.statics.markAllAsRead = function(recipientId, recipientType = 'landlord') {
  const query = { status: 'unread' };
  query[recipientType] = recipientId;
  return this.updateMany(query, { 
    status: 'read', 
    readAt: new Date() 
  });
};

export default mongoose.model('Notification', notificationSchema);
