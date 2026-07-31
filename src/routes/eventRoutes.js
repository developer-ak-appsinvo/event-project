'use strict';

const express = require('express');
const validate = require('../middlewares/validate');
const { protect, restrictTo } = require('../middlewares/authMiddleware');
const {
  createEventSchema,
  updateEventSchema,
  listEventsSchema,
  eventIdSchema,
} = require('../validators/eventValidator');
const {
  createEvent,
  listEvents,
  getEvent,
  updateEvent,
  deleteEvent,
} = require('../controllers/eventController');

const router = express.Router();

// Public
router.get('/', validate(listEventsSchema), listEvents);
router.get('/:id', validate(eventIdSchema), getEvent);

// Admin only
router.post('/', protect, restrictTo('admin'), validate(createEventSchema), createEvent);
router.patch('/:id', protect, restrictTo('admin'), validate(updateEventSchema), updateEvent);
router.delete('/:id', protect, restrictTo('admin'), validate(eventIdSchema), deleteEvent);

module.exports = router;
