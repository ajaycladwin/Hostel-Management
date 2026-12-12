const mongoose = require('mongoose');

const expenseCategories = [
  'Maintenance',
  'Electricity',
  'Water',
  'Staff Salary',
  'Supplies',
  'Food',
  'Repairs',
  'Other'
];

const expenseSchema = new mongoose.Schema({
  title: {
    type: String,
    required: [true, 'Expense title is required'],
    trim: true,
    maxlength: [120, 'Title cannot exceed 120 characters']
  },
  description: {
    type: String,
    trim: true,
    default: ''
  },
  amount: {
    type: Number,
    required: [true, 'Expense amount is required'],
    min: [0.01, 'Expense amount must be a positive number greater than 0'],
    validate: {
      validator: function(v) {
        return typeof v === 'number' && !isNaN(v) && v > 0;
      },
      message: 'Expense amount must be a positive number greater than 0'
    }
  },
  category: {
    type: String,
    required: [true, 'Expense category is required'],
    enum: {
      values: expenseCategories,
      message: '{VALUE} is not a valid expense category'
    }
  },
  date: {
    type: Date,
    required: [true, 'Expense date is required'],
    default: Date.now
  },
  paymentMethod: {
    type: String,
    enum: ['Cash', 'Bank Transfer', 'UPI', 'Credit Card', 'Debit Card', 'Cheque', 'Other'],
    default: 'Cash'
  },
  referenceNumber: {
    type: String,
    trim: true,
    default: ''
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: [true, 'Creator user reference is required']
  }
}, {
  timestamps: true
});

// Index for query optimization
expenseSchema.index({ date: -1 });
expenseSchema.index({ category: 1 });
expenseSchema.index({ title: 'text', description: 'text' });

module.exports = mongoose.model('Expense', expenseSchema);

