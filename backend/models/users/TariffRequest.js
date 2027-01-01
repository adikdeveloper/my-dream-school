const mongoose = require('mongoose');

const tariffRequestSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    requestedPlan: {
      type: String,
      enum: ['pro'],
      default: 'pro'
    },
    paymentMethod: {
      type: String,
      enum: ['cash'],
      default: 'cash'
    },
    // Pro tarif paketi (oy) va naqd to'lov summasi
    packageMonths: {
      type: Number,
      enum: [1, 3, 6],
      default: 1
    },
    amount: {
      type: Number,
      default: 25000
    },
    phone: {
      type: String,
      default: ''
    },
    note: {
      type: String,
      default: '',
      maxlength: 500
    },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
      index: true
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    reviewedAt: {
      type: Date,
      default: null
    },
    reviewNote: {
      type: String,
      default: '',
      maxlength: 500
    }
  },
  { timestamps: true }
);

tariffRequestSchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model('TariffRequest', tariffRequestSchema);
