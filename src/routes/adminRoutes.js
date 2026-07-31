'use strict';

const express = require('express');
const validate = require('../middlewares/validate');
const { protect, restrictTo } = require('../middlewares/authMiddleware');
const { listBookingsSchema } = require('../validators/bookingValidator');
const { listEventsSchema } = require('../validators/eventValidator');
const { setUserStatusSchema } = require('../validators/adminValidator');
const {
  listAllEvents,
  listAllBookings,
  listAllUsers,
  setUserStatus,
  dashboardStats,
} = require('../controllers/adminController');

const router = express.Router();

// Every admin route is protected and admin-restricted.
router.use(protect, restrictTo('admin'));

router.get('/events', validate(listEventsSchema), listAllEvents);
router.get('/bookings', validate(listBookingsSchema), listAllBookings);
router.get('/users', listAllUsers);
router.patch('/users/:id/status', validate(setUserStatusSchema), setUserStatus);
router.get('/stats', dashboardStats);

module.exports = router;
