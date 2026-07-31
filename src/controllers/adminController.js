'use strict';

/**
 * Admin controller: aggregate views over events, bookings, users, and stats.
 */
const asyncHandler = require('../utils/asyncHandler');
const ApiResponse = require('../utils/ApiResponse');
const ApiError = require('../utils/ApiError');
const { buildPagination, paginationMeta } = require('../utils/buildPagination');
const Event = require('../models/Event');
const Booking = require('../models/Booking');
const User = require('../models/User');

// GET /api/admin/events — all events with per-event booking stats.
const listAllEvents = asyncHandler(async (req, res) => {
  const { page, limit, skip, sort } = buildPagination(req.query);

  const [events, total] = await Promise.all([
    Event.find().sort(sort).skip(skip).limit(limit).lean({ virtuals: true }),
    Event.countDocuments(),
  ]);

  const eventIds = events.map((e) => e._id);

  // Confirmed-booking aggregates grouped by event.
  const stats = await Booking.aggregate([
    { $match: { event: { $in: eventIds }, status: 'confirmed' } },
    {
      $group: {
        _id: '$event',
        confirmedBookings: { $sum: 1 },
        seatsBooked: { $sum: '$seats' },
        revenue: { $sum: '$totalPrice' },
      },
    },
  ]);
  const statMap = new Map(stats.map((s) => [String(s._id), s]));

  const enriched = events.map((e) => {
    const s = statMap.get(String(e._id)) || {};
    const availableSeats = Math.max(e.totalSeats - e.bookedSeats, 0);
    return {
      ...e,
      availableSeats,
      stats: {
        confirmedBookings: s.confirmedBookings || 0,
        seatsBooked: s.seatsBooked || 0,
        revenue: s.revenue || 0,
        occupancyPct: e.totalSeats ? Number(((e.bookedSeats / e.totalSeats) * 100).toFixed(2)) : 0,
      },
    };
  });

  return ApiResponse(res, 200, 'Events fetched', { events: enriched }, paginationMeta(page, limit, total));
});

// GET /api/admin/bookings — all bookings, filters: event, user, status.
const listAllBookings = asyncHandler(async (req, res) => {
  const { page, limit, skip, sort } = buildPagination(req.query);
  const { event, user, status } = req.query;

  const filter = {};
  if (event) filter.event = event;
  if (user) filter.user = user;
  if (status) filter.status = status;

  const [bookings, total] = await Promise.all([
    Booking.find(filter)
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .populate('event', 'title venue startsAt price status')
      .populate('user', 'name email role'),
    Booking.countDocuments(filter),
  ]);

  return ApiResponse(res, 200, 'Bookings fetched', { bookings }, paginationMeta(page, limit, total));
});

// GET /api/admin/users — all registered users.
const listAllUsers = asyncHandler(async (req, res) => {
  const { page, limit, skip, sort } = buildPagination(req.query);

  const [users, total] = await Promise.all([
    User.find().sort(sort).skip(skip).limit(limit),
    User.countDocuments(),
  ]);

  return ApiResponse(res, 200, 'Users fetched', { users }, paginationMeta(page, limit, total));
});

// PATCH /api/admin/users/:id/status — activate/deactivate a user.
const setUserStatus = asyncHandler(async (req, res) => {
  const { isActive } = req.body;
  const user = await User.findById(req.params.id);
  if (!user) throw ApiError.notFound('User not found');

  // Prevent an admin from locking themselves out.
  if (String(user._id) === String(req.user._id) && isActive === false) {
    throw ApiError.badRequest('You cannot deactivate your own account');
  }

  user.isActive = isActive;
  await user.save();
  return ApiResponse(res, 200, `User ${isActive ? 'activated' : 'deactivated'}`, { user });
});

// GET /api/admin/stats — dashboard summary.
const dashboardStats = asyncHandler(async (_req, res) => {
  const [
    totalEvents,
    totalUsers,
    totalBookings,
    confirmedBookings,
    revenueAgg,
    seatAgg,
    eventsByStatus,
  ] = await Promise.all([
    Event.countDocuments(),
    User.countDocuments(),
    Booking.countDocuments(),
    Booking.countDocuments({ status: 'confirmed' }),
    Booking.aggregate([
      { $match: { status: 'confirmed' } },
      { $group: { _id: null, revenue: { $sum: '$totalPrice' }, seatsBooked: { $sum: '$seats' } } },
    ]),
    Event.aggregate([
      { $group: { _id: null, totalSeats: { $sum: '$totalSeats' }, bookedSeats: { $sum: '$bookedSeats' } } },
    ]),
    Event.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
  ]);

  const revenue = revenueAgg[0]?.revenue || 0;
  const seatsBooked = revenueAgg[0]?.seatsBooked || 0;
  const totalSeats = seatAgg[0]?.totalSeats || 0;
  const bookedSeats = seatAgg[0]?.bookedSeats || 0;
  const occupancyPct = totalSeats ? Number(((bookedSeats / totalSeats) * 100).toFixed(2)) : 0;

  const statusBreakdown = eventsByStatus.reduce((acc, s) => {
    acc[s._id] = s.count;
    return acc;
  }, {});

  return ApiResponse(res, 200, 'Dashboard stats', {
    totals: {
      events: totalEvents,
      users: totalUsers,
      bookings: totalBookings,
      confirmedBookings,
      cancelledBookings: totalBookings - confirmedBookings,
      revenue,
      seatsBooked,
    },
    seats: { totalSeats, bookedSeats, availableSeats: Math.max(totalSeats - bookedSeats, 0), occupancyPct },
    eventsByStatus: statusBreakdown,
  });
});

module.exports = {
  listAllEvents,
  listAllBookings,
  listAllUsers,
  setUserStatus,
  dashboardStats,
};
