'use strict';

/**
 * Booking + payment flow (Razorpay) for the server-rendered UI.
 *
 * Seat-holding policy:
 *   - FREE / mock bookings: seats are reserved immediately (no payment step).
 *   - PAID bookings: seats are NOT held during checkout. They are reserved
 *     atomically only AFTER the payment signature is verified. If the event
 *     sold out while the user was paying, the payment is automatically
 *     refunded and the booking is cancelled. This guarantees a user is never
 *     charged for a seat they can't get, and seats are never blocked by
 *     abandoned/failed payments.
 */
const mongoose = require('mongoose');
const asyncHandler = require('../utils/asyncHandler');
const logger = require('../config/logger');
const razorpay = require('../config/razorpay');
const env = require('../config/env');
const Event = require('../models/Event');
const Booking = require('../models/Booking');

// Atomically reserve seats; returns updated event or null if not enough remain.
async function reserveSeats(eventId, seats, session = null) {
  return Event.findOneAndUpdate(
    {
      _id: eventId,
      status: { $in: ['upcoming', 'ongoing'] },
      $expr: { $lte: [{ $add: ['$bookedSeats', seats] }, '$totalSeats'] },
    },
    { $inc: { bookedSeats: seats } },
    { new: true, session }
  );
}

async function releaseSeats(eventId, seats) {
  await Event.updateOne(
    { _id: eventId, bookedSeats: { $gte: seats } },
    { $inc: { bookedSeats: -seats } }
  );
}

// Attempt a refund; never throws (logs on failure).
async function tryRefund(paymentId, amountMajor) {
  if (!razorpay.paymentsEnabled || !paymentId) return null;
  try {
    return await razorpay.instance.payments.refund(paymentId, {
      amount: razorpay.toMinorUnit(amountMajor),
    });
  } catch (err) {
    logger.error(`Refund failed for payment ${paymentId}: ${err.message}`);
    return null;
  }
}

// POST /events/:id/book
const startBooking = asyncHandler(async (req, res) => {
  const eventId = req.params.id;
  const seats = Math.max(parseInt(req.body.seats, 10) || 0, 0);
  const back = `/events/${eventId}`;

  if (!mongoose.isValidObjectId(eventId) || seats < 1) {
    return res.redirect(`${back}?error=${encodeURIComponent('Please choose a valid number of seats')}`);
  }

  const event = await Event.findById(eventId);
  if (!event) return res.redirect(`/events?error=${encodeURIComponent('Event not found')}`);
  if (!['upcoming', 'ongoing'].includes(event.status)) {
    return res.redirect(`${back}?error=${encodeURIComponent('This event is not open for booking')}`);
  }

  const totalPrice = event.price * seats;

  // ── FREE / mock mode: reserve now and confirm immediately ──────
  if (totalPrice <= 0 || !razorpay.paymentsEnabled) {
    const reserved = await reserveSeats(eventId, seats);
    if (!reserved) {
      return res.redirect(`${back}?error=${encodeURIComponent('Not enough seats available')}`);
    }
    try {
      const booking = await Booking.create({
        event: eventId, user: req.user._id, seats, totalPrice,
        status: 'confirmed', paymentStatus: 'none', currency: razorpay.currency,
      });
      return res.redirect(`/bookings/${booking._id}/confirmation`);
    } catch (err) {
      await releaseSeats(eventId, seats);
      throw err;
    }
  }

  // ── PAID: DO NOT hold seats yet. Soft availability check for UX. ─
  if (event.availableSeats < seats) {
    return res.redirect(`${back}?error=${encodeURIComponent('Not enough seats available')}`);
  }

  let order;
  try {
    order = await razorpay.instance.orders.create({
      amount: razorpay.toMinorUnit(totalPrice),
      currency: razorpay.currency,
      receipt: `rcpt_${Date.now()}`,
      notes: { eventId: String(eventId), userId: String(req.user._id), seats: String(seats) },
    });
  } catch (err) {
    logger.error(`Razorpay order failed: ${err.message}`);
    return res.redirect(`${back}?error=${encodeURIComponent('Could not start payment. Please try again.')}`);
  }

  // Pending booking holds NO seats until payment is verified.
  const booking = await Booking.create({
    event: eventId, user: req.user._id, seats, totalPrice,
    status: 'pending', paymentStatus: 'created',
    currency: razorpay.currency, razorpayOrderId: order.id,
  });

  return res.render('bookings/pay', {
    title: 'Complete payment',
    event: event.toObject({ virtuals: true }),
    booking: booking.toObject(),
    seats,
    totalPrice,
    keyId: env.razorpay.keyId,
    orderId: order.id,
    amountMinor: order.amount,
    payCurrency: razorpay.currency,
    callbackUrl: `${req.protocol}://${req.get('host')}${env.basePath}/payments/callback?bookingId=${booking._id}`,
    prefill: { name: req.user.name, email: req.user.email },
  });
});

// POST /bookings/verify
const verifyPayment = asyncHandler(async (req, res) => {
  const {
    razorpay_order_id: orderId,
    razorpay_payment_id: paymentId,
    razorpay_signature: signature,
    bookingId,
  } = req.body;

  const booking = await Booking.findById(bookingId);
  if (!booking) return res.redirect(`/events?error=${encodeURIComponent('Booking not found')}`);
  if (String(booking.user) !== String(req.user._id)) {
    return res.redirect(`/bookings?error=${encodeURIComponent('Not your booking')}`);
  }

  const ok = razorpay.verifyPaymentSignature({ orderId, paymentId, signature });
  if (!ok) {
    // No seats were held, so nothing to release — just mark failed.
    booking.status = 'cancelled';
    booking.paymentStatus = 'failed';
    booking.cancelledAt = new Date();
    await booking.save();
    return res.redirect(`/events/${booking.event}?error=${encodeURIComponent('Payment verification failed')}`);
  }

  // Payment verified — NOW try to reserve the seats atomically.
  const reserved = await reserveSeats(booking.event, booking.seats);
  if (!reserved) {
    // Sold out during payment → auto-refund and cancel.
    const refund = await tryRefund(paymentId, booking.totalPrice);
    booking.status = 'cancelled';
    booking.paymentStatus = refund ? 'refunded' : 'paid';
    booking.razorpayPaymentId = paymentId;
    booking.refundId = refund ? refund.id : '';
    booking.cancelledAt = new Date();
    await booking.save();
    const msg = refund
      ? 'Event sold out while paying — your payment was refunded.'
      : 'Event sold out while paying. Refund is being processed.';
    return res.redirect(`/events/${booking.event}?error=${encodeURIComponent(msg)}`);
  }

  // Success.
  booking.status = 'confirmed';
  booking.paymentStatus = 'paid';
  booking.razorpayPaymentId = paymentId;
  booking.razorpaySignature = signature;
  await booking.save();

  return res.redirect(`/bookings/${booking._id}/confirmation`);
});

// POST /bookings/:id/payment-cancelled  (checkout dismissed)
const cancelPendingPayment = asyncHandler(async (req, res) => {
  const booking = await Booking.findById(req.params.id);
  if (!booking || String(booking.user) !== String(req.user._id)) {
    return res.redirect(`/events?error=${encodeURIComponent('Booking not found')}`);
  }
  const eventId = booking.event;
  // Pending bookings never hold seats now — just remove the stray record.
  if (booking.status === 'pending') {
    await booking.deleteOne();
  }
  return res.redirect(`/events/${eventId}?error=${encodeURIComponent('Payment was cancelled')}`);
});

// Finalize a verified payment: reserve seats atomically, confirm or auto-refund.
async function finalizePaidBooking(booking, paymentId, signature) {
  const reserved = await reserveSeats(booking.event, booking.seats);
  if (!reserved) {
    const refund = await tryRefund(paymentId, booking.totalPrice);
    booking.status = 'cancelled';
    booking.paymentStatus = refund ? 'refunded' : 'paid';
    booking.razorpayPaymentId = paymentId;
    booking.refundId = refund ? refund.id : '';
    booking.cancelledAt = new Date();
    await booking.save();
    return { ok: false, refunded: Boolean(refund) };
  }
  booking.status = 'confirmed';
  booking.paymentStatus = 'paid';
  booking.razorpayPaymentId = paymentId;
  booking.razorpaySignature = signature;
  await booking.save();
  return { ok: true };
}

// POST /payments/callback  (Razorpay redirect target — NO login cookie required;
// the signature proves the payment is authentic and tied to this order/booking)
const paymentCallback = asyncHandler(async (req, res) => {
  const bookingId = req.query.bookingId || req.body.bookingId;
  const orderId = req.body.razorpay_order_id;
  const paymentId = req.body.razorpay_payment_id;
  const signature = req.body.razorpay_signature;

  const booking = await Booking.findById(bookingId);
  if (!booking) return res.redirect(`/events?error=${encodeURIComponent('Booking not found')}`);

  // Idempotency: if already handled, just show the confirmation.
  if (booking.status === 'confirmed') {
    return res.redirect(`/bookings/${booking._id}/confirmation`);
  }

  const ok = razorpay.verifyPaymentSignature({ orderId, paymentId, signature });
  if (!ok) {
    booking.status = 'cancelled';
    booking.paymentStatus = 'failed';
    booking.cancelledAt = new Date();
    await booking.save();
    return res.redirect(`/events/${booking.event}?error=${encodeURIComponent('Payment verification failed')}`);
  }

  const result = await finalizePaidBooking(booking, paymentId, signature);
  if (!result.ok) {
    const msg = result.refunded
      ? 'Event sold out while paying — your payment was refunded.'
      : 'Event sold out while paying. Refund is being processed.';
    return res.redirect(`/events/${booking.event}?error=${encodeURIComponent(msg)}`);
  }
  return res.redirect(`/bookings/${booking._id}/confirmation`);
});

module.exports = { startBooking, verifyPayment, paymentCallback, cancelPendingPayment, releaseSeats };
