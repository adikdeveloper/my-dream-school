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
