'use strict';

const { z } = require('zod');
const { objectId } = require('./eventValidator');
const { BOOKING_STATUSES } = require('../models/Booking');

const createBookingSchema = z.object({
  body: z.object({
    event: objectId,
    seats: z.coerce.number().int().positive('seats must be at least 1').max(100),
  }),
});

const bookingIdSchema = z.object({
  params: z.object({ id: objectId }),
});

const listBookingsSchema = z.object({
  query: z.object({
    page: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().positive().max(100).optional(),
    sort: z.string().optional(),
    status: z.enum(BOOKING_STATUSES).optional(),
    event: objectId.optional(),
    user: objectId.optional(),
  }),
});

module.exports = { createBookingSchema, bookingIdSchema, listBookingsSchema };
