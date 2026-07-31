'use strict';

/**
 * Booking model.
 * Links a user to an event, records seat count, totalPrice, and status.
 */
const mongoose = require('mongoose');

const BOOKING_STATUSES = ['pending', 'confirmed', 'cancelled'];
const PAYMENT_STATUSES = ['none', 'created', 'paid', 'failed', 'refunded'];

const bookingSchema = new mongoose.Schema(
  {
    event: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Event',
      required: true,
      index: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    seats: {
      type: Number,
      required: true,
      min: [1, 'You must book at least 1 seat'],
    },
    totalPrice: {
      type: Number,
      required: true,
      min: 0,
    },
    status: {
      type: String,
      enum: BOOKING_STATUSES,
      default: 'confirmed',
      index: true,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
    // ── Payment (Razorpay) ──────────────────────────────
    paymentStatus: {
      type: String,
      enum: PAYMENT_STATUSES,
      default: 'none',
    },
    currency: {
      type: String,
      default: 'INR',
    },
    razorpayOrderId: { type: String, default: '' },
    razorpayPaymentId: { type: String, default: '' },
    razorpaySignature: { type: String, default: '' },
    refundId: { type: String, default: '' },
  },
  { timestamps: true }
);

bookingSchema.set('toJSON', { virtuals: true, versionKey: false });

module.exports = mongoose.model('Booking', bookingSchema);
module.exports.BOOKING_STATUSES = BOOKING_STATUSES;
module.exports.PAYMENT_STATUSES = PAYMENT_STATUSES;
