const mongoose = require('mongoose');

const paymentSchema = new mongoose.Schema({
  bill: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Bill',
    required: true
  },
  resident: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Resident',
    required: true
  },
  amount: {
    type: Number,
    required: true
  },
  paymentMethod: {
    type: String,
    enum: ['UPI', 'Card', 'Net Banking', 'Cash', 'Bank Transfer'],
    required: true
  },
  transactionReference: {
    type: String
  },
  idempotencyKey: {
    type: String
  },
  status: {
    type: String,
    enum: ['Pending', 'Recorded', 'Success', 'Failed'],
    default: 'Recorded'
  },
  paidAt: {
    type: Date
  }
}, { timestamps: true });

paymentSchema.index(
  { idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);
paymentSchema.index({ transactionReference: 1 }, { unique: true, sparse: true });

module.exports = mongoose.model('Payment', paymentSchema);
