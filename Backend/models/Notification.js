const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  title: {
    type: String,
    required: true
  },
  message: {
    type: String,
    required: true
  },
  type: {
    type: String,
    enum: ['info', 'warning', 'success', 'error'],
    default: 'info'
  },
  read: {
    type: Boolean,
    default: false
  },
  relatedId: {
    type: mongoose.Schema.Types.ObjectId,
    refPath: 'relatedModel'
  },
  relatedModel: {
    type: String,
    enum: ['Bill', 'Payment', 'Maintenance', 'Room', 'PaymentPlan', 'User']
  },
  // Multi-channel delivery metadata
  channels: {
    inApp: {
      status: {
        type: String,
        enum: ['delivered', 'failed'],
        default: 'delivered'
      }
    },
    email: {
      status: {
        type: String,
        enum: ['sent', 'failed', 'skipped', 'unconfigured', 'disabled', 'test_mode', 'pending'],
        default: 'skipped'
      },
      messageId: { type: String, default: null },
      error: { type: String, default: null },
      sentAt: { type: Date, default: null }
    },
    sms: {
      status: {
        type: String,
        enum: ['sent', 'failed', 'skipped', 'unconfigured', 'disabled', 'test_mode', 'pending'],
        default: 'skipped'
      },
      messageId: { type: String, default: null },
      error: { type: String, default: null },
      sentAt: { type: Date, default: null }
    }
  },
  // Idempotency event key to prevent duplicate notifications
  eventId: {
    type: String,
    index: true,
    default: null
  }
}, { timestamps: true });

// Optimize queries
notificationSchema.index({ user: 1, createdAt: -1 });
notificationSchema.index({ user: 1, eventId: 1 });
notificationSchema.index(
  { eventId: 1, user: 1 },
  { unique: true, partialFilterExpression: { eventId: { $type: 'string' } } }
);

module.exports = mongoose.model('Notification', notificationSchema);
