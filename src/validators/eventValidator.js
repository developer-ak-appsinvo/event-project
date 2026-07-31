'use strict';

const { z } = require('zod');
const { EVENT_STATUSES } = require('../models/Event');

// Reusable Mongo ObjectId validator.
const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid id');

// Accept ISO date strings and coerce to Date.
const dateField = z.coerce.date({ errorMap: () => ({ message: 'Invalid date' }) });

const createEventSchema = z.object({
  body: z
    .object({
      title: z.string().trim().min(3).max(200),
      description: z.string().trim().min(10).max(5000),
      category: z.string().trim().min(2).max(60),
      venue: z.string().trim().min(2).max(200),
      startsAt: dateField,
      endsAt: dateField,
      totalSeats: z.coerce.number().int().positive('totalSeats must be > 0'),
      price: z.coerce.number().min(0, 'price cannot be negative'),
      status: z.enum(EVENT_STATUSES).optional(),
    })
    .refine((d) => d.endsAt > d.startsAt, {
      message: 'endsAt must be after startsAt',
      path: ['endsAt'],
    }),
});

const updateEventSchema = z.object({
  params: z.object({ id: objectId }),
  body: z
    .object({
      title: z.string().trim().min(3).max(200).optional(),
      description: z.string().trim().min(10).max(5000).optional(),
      category: z.string().trim().min(2).max(60).optional(),
      venue: z.string().trim().min(2).max(200).optional(),
      startsAt: dateField.optional(),
      endsAt: dateField.optional(),
      totalSeats: z.coerce.number().int().positive().optional(),
      price: z.coerce.number().min(0).optional(),
      status: z.enum(EVENT_STATUSES).optional(),
    })
    .refine((d) => Object.keys(d).length > 0, { message: 'No fields to update' })
    .refine((d) => !(d.startsAt && d.endsAt) || d.endsAt > d.startsAt, {
      message: 'endsAt must be after startsAt',
      path: ['endsAt'],
    }),
});

const listEventsSchema = z.object({
  query: z.object({
    page: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().positive().max(100).optional(),
    sort: z.string().optional(),
    category: z.string().trim().optional(),
    status: z.enum(EVENT_STATUSES).optional(),
    search: z.string().trim().optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
  }),
});

const eventIdSchema = z.object({
  params: z.object({ id: objectId }),
});

module.exports = {
  createEventSchema,
  updateEventSchema,
  listEventsSchema,
  eventIdSchema,
  objectId,
};
