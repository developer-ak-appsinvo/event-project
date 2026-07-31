'use strict';

/**
 * Server-rendered page routes (Handlebars). Mounted at '/'.
 * attachUser (applied in app.js) has already populated req.user/res.locals.user.
 */
const express = require('express');
const { requireWeb, requireAdminWeb } = require('../middlewares/webAuth');
const { uploadEventImage, uploadAvatar } = require('../middlewares/upload');
const pay = require('../controllers/paymentController');
const ticket = require('../controllers/ticketController');
const vc = require('../controllers/viewController');

const router = express.Router();

// Home
router.get('/', vc.home);

// Public events
router.get('/events', vc.eventsList);
router.get('/events/:id', vc.eventDetail);

// Auth (web forms + cookie session)
router.get('/login', vc.loginForm);
router.post('/login', vc.doLogin);
router.get('/register', vc.registerForm);
router.post('/register', vc.doRegister);
router.post('/logout', vc.doLogout);

// Bookings + payments (require login)
router.post('/events/:id/book', requireWeb, pay.startBooking);
router.post('/bookings/verify', requireWeb, pay.verifyPayment);
// Razorpay redirect callback (public: verified by signature, not by cookie)
router.post('/payments/callback', pay.paymentCallback);
router.get('/payments/callback', pay.paymentCallback);
router.post('/bookings/:id/payment-cancelled', requireWeb, pay.cancelPendingPayment);
router.get('/bookings', requireWeb, vc.myBookings);
router.get('/bookings/:id/confirmation', requireWeb, ticket.confirmation);
router.get('/bookings/:id/ticket.pdf', requireWeb, ticket.ticketPdf);
router.post('/bookings/:id/cancel', requireWeb, vc.doCancel);

// Public ticket verification (QR scan target)
router.get('/verify/:id', ticket.verify);

// Profile (require login)
router.get('/profile', requireWeb, vc.profilePage);
router.post('/profile/password', requireWeb, vc.changePassword);
router.post('/profile/avatar', requireWeb, uploadAvatar, vc.updateAvatar);

// Admin dashboard + event management (require admin)
router.get('/admin', requireAdminWeb, vc.adminDashboard);
router.get('/admin/events/new', requireAdminWeb, vc.newEventForm);
router.post('/admin/events', requireAdminWeb, uploadEventImage, vc.createEventWeb);
router.get('/admin/events/:id/edit', requireAdminWeb, vc.editEventForm);
router.post('/admin/events/:id', requireAdminWeb, uploadEventImage, vc.updateEventWeb);
router.post('/admin/events/:id/delete', requireAdminWeb, vc.deleteEventWeb);

module.exports = router;
