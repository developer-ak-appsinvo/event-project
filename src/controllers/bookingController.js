'use strict';

/**
 * Booking controller.
 *
 * Overbooking prevention:
 *   The critical section is "reserve N seats iff N seats remain".
 *   We use a single atomic findOneAndUpdate with a conditional filter:
 *     { _id, status not cancelled, $expr: bookedSeats + N <= totalSeats }
 *     $inc: { bookedSeats: +N }
 *   Because the read-check-write happens in one atomic Mongo operation,
 *   concurrent requests cannot both succeed past capacity — no transaction
 *   required. When a replica set IS available we additionally wrap the
 *   event update + booking insert in a transaction so the two writes are
 *   all-or-nothing.
 */
const mongoose = require('mongoose');
const asyncHandler = require('../utils/asyncHandler');
const ApiResponse = require('../utils/ApiResponse');
const ApiError = require('../utils/ApiError');
const { buildPagination, paginationMeta } = require('../utils/buildPagination');
const { supportsTransactions } = require('../config/db');
const Event = require('../models/Event');
const Booking = require('../models/Booking');

// Atomically reserve seats on an event. Returns the updated event or null if
// the event is not bookable / not enough seats.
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

// POST /api/bookings  (user)
const createBooking = asyncHandler(async (req, res) => {
  const { event: eventId, seats } = req.body;

  // Fetch to validate existence/price up front and produce clear errors.
  const event = await Event.findById(eventId);
  if (!event) throw ApiError.notFound('Event not found');
  if (!['upcoming', 'ongoing'].includes(event.status)) {
    throw ApiError.badRequest(`Cannot book a ${event.status} event`);
  }
  if (event.availableSeats < seats) {
    throw ApiError.conflict(`Only ${event.availableSeats} seat(s) available`);
  }

  const totalPrice = event.price * seats;
  let booking;

  if (supportsTransactions()) {
    // Transactional path: reserve + insert atomically.
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const reserved = await reserveSeats(eventId, seats, session);
        if (!reserved) {
          throw ApiError.conflict('Not enough seats available (concurrent booking)');
        }
        const created = await Booking.create(
          [{ event: eventId, user: req.user._id, seats, totalPrice, status: 'confirmed' }],
          { session }
        );
        booking = created[0];
      });
    } finally {
      await session.endSession();
    }
  } else {
    // Non-transactional fallback: still safe because reserveSeats is atomic.
    const reserved = await reserveSeats(eventId, seats);
    if (!reserved) {
      throw ApiError.conflict('Not enough seats available (concurrent booking)');
    }
    try {
      booking = await Booking.create({
        event: eventId,
        user: req.user._id,
        seats,
        totalPrice,
        status: 'confirmed',
      });
    } catch (err) {
      // Compensate: release the seats we just reserved.
      await Event.updateOne({ _id: eventId }, { $inc: { bookedSeats: -seats } });
      throw err;
    }
  }

  await booking.populate('event', 'title venue startsAt price status');
  return ApiResponse(res, 201, 'Booking confirmed', { booking });
});

// GET /api/bookings/my  (user)
const myBookings = asyncHandler(async (req, res) => {
  const { page, limit, skip, sort } = buildPagination(req.query);
  const filter = { user: req.user._id };

  const [bookings, total] = await Promise.all([
    Booking.find(filter)
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .populate('event', 'title venue startsAt price status'),
    Booking.countDocuments(filter),
  ]);

  return ApiResponse(res, 200, 'Bookings fetched', { bookings }, paginationMeta(page, limit, total));
});

// GET /api/bookings/:id  (owner or admin)
const getBooking = asyncHandler(async (req, res) => {
  const booking = await Booking.findById(req.params.id)
    .populate('event', 'title venue startsAt price status')
    .populate('user', 'name email');
  if (!booking) throw ApiError.notFound('Booking not found');

  const isOwner = String(booking.user._id) === String(req.user._id);
  if (!isOwner && req.user.role !== 'admin') {
    throw ApiError.forbidden('You cannot view this booking');
  }

  return ApiResponse(res, 200, 'Booking fetched', { booking });
});

// PATCH /api/bookings/:id/cancel  (owner) — releases seats back to the event.
const cancelBooking = asyncHandler(async (req, res) => {
  const booking = await Booking.findById(req.params.id);
  if (!booking) throw ApiError.notFound('Booking not found');

  const isOwner = String(booking.user) === String(req.user._id);
  if (!isOwner && req.user.role !== 'admin') {
    throw ApiError.forbidden('You cannot cancel this booking');
  }
  if (booking.status === 'cancelled') {
    throw ApiError.badRequest('Booking is already cancelled');
  }

  if (supportsTransactions()) {
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        booking.status = 'cancelled';
        booking.cancelledAt = new Date();
        await booking.save({ session });
        await Event.updateOne(
          { _id: booking.event },
          { $inc: { bookedSeats: -booking.seats } },
          { session }
        );
      });
    } finally {
      await session.endSession();
    }
  } else {
    booking.status = 'cancelled';
    booking.cancelledAt = new Date();
    await booking.save();
    // $inc with a floor guard so bookedSeats never goes negative.
    await Event.updateOne(
      { _id: booking.event, bookedSeats: { $gte: booking.seats } },
      { $inc: { bookedSeats: -booking.seats } }
    );
  }

  await booking.populate('event', 'title venue startsAt price status');
  return ApiResponse(res, 200, 'Booking cancelled and seats released', { booking });
});

module.exports = { createBooking, myBookings, getBooking, cancelBooking };
