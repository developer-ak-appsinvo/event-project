'use strict';

/**
 * Event controller: CRUD + public listing with filters, pagination, search.
 */
const asyncHandler = require('../utils/asyncHandler');
const ApiResponse = require('../utils/ApiResponse');
const ApiError = require('../utils/ApiError');
const { buildPagination, paginationMeta } = require('../utils/buildPagination');
const Event = require('../models/Event');

// POST /api/events  (admin)
const createEvent = asyncHandler(async (req, res) => {
  const event = await Event.create({
    ...req.body,
    bookedSeats: 0,
    createdBy: req.user._id,
  });
  return ApiResponse(res, 201, 'Event created', { event });
});

// GET /api/events  (public) — filters: category, status, date range, search; paginated.
const listEvents = asyncHandler(async (req, res) => {
  const { page, limit, skip, sort } = buildPagination(req.query, '-startsAt');
  const { category, status, search, from, to } = req.query;

  const filter = {};
  if (category) filter.category = category;
  if (status) filter.status = status;

  // Date range on startsAt.
  if (from || to) {
    filter.startsAt = {};
    if (from) filter.startsAt.$gte = from;
    if (to) filter.startsAt.$lte = to;
  }

  // Case-insensitive title search (regex keeps it simple and index-agnostic).
  if (search) {
    filter.title = { $regex: search, $options: 'i' };
  }

  const [events, total] = await Promise.all([
    Event.find(filter).sort(sort).skip(skip).limit(limit),
    Event.countDocuments(filter),
  ]);

  return ApiResponse(
    res,
    200,
    'Events fetched',
    { events },
    paginationMeta(page, limit, total)
  );
});

// GET /api/events/:id  (public)
const getEvent = asyncHandler(async (req, res) => {
  const event = await Event.findById(req.params.id).populate('createdBy', 'name email');
  if (!event) throw ApiError.notFound('Event not found');
  return ApiResponse(res, 200, 'Event fetched', { event });
});

// PATCH /api/events/:id  (admin)
const updateEvent = asyncHandler(async (req, res) => {
  const event = await Event.findById(req.params.id);
  if (!event) throw ApiError.notFound('Event not found');

  // Guard: totalSeats cannot drop below already-booked seats.
  if (req.body.totalSeats !== undefined && req.body.totalSeats < event.bookedSeats) {
    throw ApiError.badRequest(
      `totalSeats (${req.body.totalSeats}) cannot be less than already booked seats (${event.bookedSeats})`
    );
  }

  Object.assign(event, req.body);
  await event.save(); // runs schema validators
  return ApiResponse(res, 200, 'Event updated', { event });
});

// DELETE /api/events/:id  (admin) — soft-cancels if bookings exist, else hard delete.
const deleteEvent = asyncHandler(async (req, res) => {
  const event = await Event.findById(req.params.id);
  if (!event) throw ApiError.notFound('Event not found');

  if (event.bookedSeats > 0) {
    // Preserve booking history: mark as cancelled rather than deleting.
    event.status = 'cancelled';
    await event.save();
    return ApiResponse(res, 200, 'Event has bookings; marked as cancelled', { event });
  }

  await event.deleteOne();
  return ApiResponse(res, 200, 'Event deleted', { id: req.params.id });
});

module.exports = { createEvent, listEvents, getEvent, updateEvent, deleteEvent };
