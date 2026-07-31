'use strict';

const express = require('express');
const validate = require('../middlewares/validate');
const { protect, restrictTo } = require('../middlewares/authMiddleware');
const {
  createBookingSchema,
  bookingIdSchema,
} = require('../validators/bookingValidator');
const {
  createBooking,
  myBookings,
  getBooking,
  cancelBooking,
} = require('../controllers/bookingController');

const router = express.Router();

// All booking routes require authentication.
router.use(protect);

router.post('/', restrictTo('user', 'admin'), validate(createBookingSchema), createBooking);
router.get('/my', myBookings);
router.get('/:id', validate(bookingIdSchema), getBooking);
router.patch('/:id/cancel', validate(bookingIdSchema), cancelBooking);

module.exports = router;
