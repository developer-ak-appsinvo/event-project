'use strict';

/**
 * Server-side rendered view controllers (Handlebars).
 * These query MongoDB directly and pass plain objects to templates.
 * Web auth uses an httpOnly JWT cookie set on login/register.
 */
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const generateToken = require('../utils/generateToken');
const { buildPagination, paginationMeta } = require('../utils/buildPagination');
const { supportsTransactions } = require('../config/db');
const { COOKIE_NAME } = require('../middlewares/webAuth');
const { publicUrl } = require('../middlewares/upload');
const razorpay = require('../config/razorpay');
const logger = require('../config/logger');
const User = require('../models/User');
const Event = require('../models/Event');
const Booking = require('../models/Booking');
const { EVENT_STATUSES } = require('../models/Event');

// Wrap an async view handler; render a friendly error page on failure.
const webAsync = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch((err) => {
    // eslint-disable-next-line no-console
    res.status(err.statusCode || 500).render('error', {
      title: 'Something went wrong',
      statusCode: err.statusCode || 500,
      message: err.message || 'Unexpected error',
    });
  });

const setAuthCookie = (res, user) => {
  const token = generateToken(user._id, user.role);
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.isProd,
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
  });
};

// GET / → events
const home = (_req, res) => res.redirect('/events');

// GET /events  (public, filters + pagination)
const eventsList = webAsync(async (req, res) => {
  const { page, limit, skip, sort } = buildPagination(req.query, '-startsAt');
  const { category, status, search } = req.query;

  const filter = {};
  if (category) filter.category = category;
  if (status) filter.status = status;
  if (search) filter.title = { $regex: search, $options: 'i' };

  const [events, total, categories] = await Promise.all([
    Event.find(filter).sort(sort).skip(skip).limit(limit).lean(),
    Event.countDocuments(filter),
    Event.distinct('category'),
  ]);

  // Virtuals are not applied to .lean() results, so derive availableSeats here.
  const eventsWithSeats = events.map((e) => ({
    ...e,
    availableSeats: Math.max((e.totalSeats || 0) - (e.bookedSeats || 0), 0),
  }));

  const meta = paginationMeta(page, limit, total);

  res.render('events/list', {
    title: 'Browse Events',
    events: eventsWithSeats,
    total,
    meta,
    categories,
    statuses: EVENT_STATUSES,
    filters: { category: category || '', status: status || '', search: search || '' },
    prevPage: meta.hasPrevPage ? page - 1 : null,
    nextPage: meta.hasNextPage ? page + 1 : null,
    query: req.query,
  });
});

// GET /events/:id  (public)
const eventDetail = webAsync(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).render('error', { title: 'Not Found', statusCode: 404, message: 'Event not found' });
  }
  const event = await Event.findById(req.params.id).populate('createdBy', 'name email').lean();
  if (!event) {
    return res.status(404).render('error', { title: 'Not Found', statusCode: 404, message: 'Event not found' });
  }
  // .lean() strips virtuals — compute availableSeats from the stored counts.
  event.availableSeats = Math.max((event.totalSeats || 0) - (event.bookedSeats || 0), 0);
  const bookable = ['upcoming', 'ongoing'].includes(event.status) && event.availableSeats > 0;
  res.render('events/detail', {
    title: event.title,
    event,
    bookable,
    error: req.query.error,
    success: req.query.success,
  });
});

// GET /login
const loginForm = (req, res) => {
  if (req.user) return res.redirect('/events');
  res.render('auth/login', {
    title: 'Log in',
    error: req.query.error,
    redirect: req.query.redirect || '/events',
  });
};

// POST /login
const doLogin = webAsync(async (req, res) => {
  const email = String(req.body.email || '').toLowerCase().trim();
  const password = String(req.body.password || '');
  const redirect = req.body.redirect || '/events';

  const user = await User.findOne({ email }).select('+password');
  if (!user || !(await user.comparePassword(password))) {
    return res.status(401).render('auth/login', {
      title: 'Log in', error: 'Invalid email or password', values: { email }, redirect,
    });
  }
  if (!user.isActive) {
    return res.status(403).render('auth/login', {
      title: 'Log in', error: 'Your account has been deactivated', values: { email }, redirect,
    });
  }
  setAuthCookie(res, user);
  res.redirect(redirect.startsWith('/') ? redirect : '/events');
});

// GET /register
const registerForm = (req, res) => {
  if (req.user) return res.redirect('/events');
  res.render('auth/register', { title: 'Create account', error: req.query.error });
};

// POST /register
const doRegister = webAsync(async (req, res) => {
  const name = String(req.body.name || '').trim();
  const email = String(req.body.email || '').toLowerCase().trim();
  const password = String(req.body.password || '');
  const confirmPassword = String(req.body.confirmPassword || '');

  if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 6) {
    return res.status(400).render('auth/register', {
      title: 'Create account',
      error: 'Please provide a valid name, email, and a password of at least 6 characters.',
      values: { name, email },
    });
  }

  if (password !== confirmPassword) {
    return res.status(400).render('auth/register', {
      title: 'Create account',
      error: 'Passwords do not match.',
      values: { name, email },
    });
  }

  const exists = await User.findOne({ email });
  if (exists) {
    return res.status(409).render('auth/register', {
      title: 'Create account', error: 'Email is already registered', values: { name, email },
    });
  }

  const user = await User.create({ name, email, password, role: 'user' });
  setAuthCookie(res, user);
  res.redirect('/events?success=' + encodeURIComponent('Welcome! Your account is ready.'));
});

// POST /logout
const doLogout = (req, res) => {
  res.clearCookie(COOKIE_NAME);
  res.redirect('/events');
};

// GET /bookings  (auth)
const myBookings = webAsync(async (req, res) => {
  const { page, limit, skip, sort } = buildPagination(req.query);
  const filter = { user: req.user._id };
  const [bookings, total] = await Promise.all([
    Booking.find(filter).sort(sort).skip(skip).limit(limit)
      .populate('event', 'title venue startsAt price status').lean(),
    Booking.countDocuments(filter),
  ]);
  const meta = paginationMeta(page, limit, total);
  res.render('bookings/my', {
    title: 'My Bookings',
    bookings,
    meta,
    total,
    prevPage: meta.hasPrevPage ? page - 1 : null,
    nextPage: meta.hasNextPage ? page + 1 : null,
    error: req.query.error,
    success: req.query.success,
  });
});

// POST /events/:id/book  (auth) — atomic seat reservation.
const doBook = webAsync(async (req, res) => {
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

  // Atomic reserve: only succeeds if enough seats remain.
  const reserved = await Event.findOneAndUpdate(
    {
      _id: eventId,
      status: { $in: ['upcoming', 'ongoing'] },
      $expr: { $lte: [{ $add: ['$bookedSeats', seats] }, '$totalSeats'] },
    },
    { $inc: { bookedSeats: seats } },
    { new: true }
  );
  if (!reserved) {
    return res.redirect(`${back}?error=${encodeURIComponent('Not enough seats available')}`);
  }

  try {
    await Booking.create({
      event: eventId,
      user: req.user._id,
      seats,
      totalPrice: event.price * seats,
      status: 'confirmed',
    });
  } catch (err) {
    // Compensate on failure.
    await Event.updateOne({ _id: eventId }, { $inc: { bookedSeats: -seats } });
    throw err;
  }

  res.redirect(`/bookings?success=${encodeURIComponent(`Booked ${seats} seat(s) for "${event.title}"`)}`);
});

// POST /bookings/:id/cancel  (auth)
const doCancel = webAsync(async (req, res) => {
  const booking = await Booking.findById(req.params.id);
  if (!booking) return res.redirect(`/bookings?error=${encodeURIComponent('Booking not found')}`);

  const isOwner = String(booking.user) === String(req.user._id);
  if (!isOwner && req.user.role !== 'admin') {
    return res.redirect(`/bookings?error=${encodeURIComponent('You cannot cancel this booking')}`);
  }
  if (booking.status === 'cancelled') {
    return res.redirect(`/bookings?error=${encodeURIComponent('Booking already cancelled')}`);
  }

  // Refund via Razorpay if this was a paid booking.
  if (razorpay.paymentsEnabled && booking.paymentStatus === 'paid' && booking.razorpayPaymentId) {
    try {
      const refund = await razorpay.instance.payments.refund(booking.razorpayPaymentId, {
        amount: razorpay.toMinorUnit(booking.totalPrice),
      });
      booking.refundId = refund.id;
      booking.paymentStatus = 'refunded';
    } catch (err) {
      logger.error(`Refund failed for booking ${booking._id}: ${err.message}`);
      // Proceed with cancellation; refund can be retried from the dashboard.
    }
  }

  booking.status = 'cancelled';
  booking.cancelledAt = new Date();
  await booking.save();
  await Event.updateOne(
    { _id: booking.event, bookedSeats: { $gte: booking.seats } },
    { $inc: { bookedSeats: -booking.seats } }
  );

  res.redirect(`/bookings?success=${encodeURIComponent('Booking cancelled and seats released')}`);
});

// GET /admin  (admin) — dashboard with stats + recent data.
const adminDashboard = webAsync(async (req, res) => {
  const [
    totalEvents, totalUsers, totalBookings, confirmedBookings,
    revenueAgg, seatAgg, eventsByStatus, recentEvents, recentBookings, recentUsers,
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
    Event.find().sort('-createdAt').limit(6).lean(),
    Booking.find().sort('-createdAt').limit(8)
      .populate('event', 'title').populate('user', 'name email avatar role').lean(),
    User.find().sort('-createdAt').limit(8).lean(),
  ]);

  const revenue = revenueAgg[0]?.revenue || 0;
  const seatsBooked = revenueAgg[0]?.seatsBooked || 0;
  const totalSeats = seatAgg[0]?.totalSeats || 0;
  const bookedSeats = seatAgg[0]?.bookedSeats || 0;
  const occupancyPct = totalSeats ? Math.round((bookedSeats / totalSeats) * 100) : 0;

  const statusMap = eventsByStatus.reduce((acc, s) => ((acc[s._id] = s.count), acc), {});

  const recentEventsWithSeats = recentEvents.map((e) => ({
    ...e,
    availableSeats: Math.max((e.totalSeats || 0) - (e.bookedSeats || 0), 0),
  }));

  res.render('admin/dashboard', {
    title: 'Admin Dashboard',
    layoutClass: 'admin',
    error: req.query.error,
    success: req.query.success,
    stats: {
      totalEvents, totalUsers, totalBookings, confirmedBookings,
      cancelledBookings: totalBookings - confirmedBookings,
      revenue, seatsBooked, totalSeats, bookedSeats, occupancyPct,
    },
    statusBreakdown: EVENT_STATUSES.map((s) => ({ status: s, count: statusMap[s] || 0 })),
    recentEvents: recentEventsWithSeats,
    recentBookings,
    recentUsers,
  });
});

// ── Admin event management (create / edit / delete) ──────────────

// Format a Date for an <input type="datetime-local"> value.
function toDateTimeLocal(d) {
  if (!d) return '';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

// Normalize raw form fields into typed values.
function parseEventForm(b) {
  return {
    title: String(b.title || '').trim(),
    description: String(b.description || '').trim(),
    category: String(b.category || '').trim(),
    venue: String(b.venue || '').trim(),
    startsAt: b.startsAt ? new Date(b.startsAt) : null,
    endsAt: b.endsAt ? new Date(b.endsAt) : null,
    totalSeats: parseInt(b.totalSeats, 10),
    price: parseFloat(b.price),
    status: EVENT_STATUSES.includes(b.status) ? b.status : 'upcoming',
  };
}

// Return a list of human-readable validation errors ([] when valid).
function validateEventForm(d) {
  const e = [];
  if (d.title.length < 3) e.push('Title must be at least 3 characters.');
  if (d.description.length < 10) e.push('Description must be at least 10 characters.');
  if (!d.category) e.push('Category is required.');
  if (!d.venue) e.push('Venue is required.');
  if (!d.startsAt || Number.isNaN(d.startsAt.getTime())) e.push('A valid start date/time is required.');
  if (!d.endsAt || Number.isNaN(d.endsAt.getTime())) e.push('A valid end date/time is required.');
  if (d.startsAt && d.endsAt && d.endsAt <= d.startsAt) e.push('End must be after the start.');
  if (!Number.isInteger(d.totalSeats) || d.totalSeats < 1) e.push('Total seats must be a positive whole number.');
  if (Number.isNaN(d.price) || d.price < 0) e.push('Price must be 0 or more.');
  return e;
}

// GET /admin/events/new
const newEventForm = (req, res) => {
  res.render('admin/event-form', {
    title: 'Create Event',
    mode: 'create',
    action: '/admin/events',
    statuses: EVENT_STATUSES,
    values: { status: 'upcoming' },
  });
};

// POST /admin/events
const createEventWeb = webAsync(async (req, res) => {
  const data = parseEventForm(req.body);
  const errors = validateEventForm(data);
  if (req.uploadError) errors.push(req.uploadError);
  const rerender = (msg) =>
    res.status(400).render('admin/event-form', {
      title: 'Create Event', mode: 'create', action: '/admin/events',
      statuses: EVENT_STATUSES, values: req.body, error: msg,
    });
  if (errors.length) return rerender(errors.join(' '));
  if (req.file) data.image = publicUrl(req.file.filename);
  try {
    const event = await Event.create({ ...data, bookedSeats: 0, createdBy: req.user._id });
    return res.redirect(`/events/${event._id}?success=${encodeURIComponent('Event created successfully')}`);
  } catch (err) {
    return rerender(err.message);
  }
});

// GET /admin/events/:id/edit
const editEventForm = webAsync(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(404).render('error', { title: 'Not Found', statusCode: 404, message: 'Event not found' });
  }
  const event = await Event.findById(req.params.id).lean();
  if (!event) {
    return res.status(404).render('error', { title: 'Not Found', statusCode: 404, message: 'Event not found' });
  }
  res.render('admin/event-form', {
    title: 'Edit Event',
    mode: 'edit',
    action: `/admin/events/${event._id}`,
    eventId: event._id,
    statuses: EVENT_STATUSES,
    values: {
      ...event,
      startsAt: toDateTimeLocal(event.startsAt),
      endsAt: toDateTimeLocal(event.endsAt),
    },
  });
});

// POST /admin/events/:id  (update)
const updateEventWeb = webAsync(async (req, res) => {
  const event = await Event.findById(req.params.id);
  if (!event) return res.redirect(`/admin?error=${encodeURIComponent('Event not found')}`);

  const data = parseEventForm(req.body);
  const errors = validateEventForm(data);
  if (req.uploadError) errors.push(req.uploadError);
  if (Number.isInteger(data.totalSeats) && data.totalSeats < event.bookedSeats) {
    errors.push(`Total seats cannot be below already-booked seats (${event.bookedSeats}).`);
  }
  const rerender = (msg) =>
    res.status(400).render('admin/event-form', {
      title: 'Edit Event', mode: 'edit', action: `/admin/events/${event._id}`,
      eventId: event._id, statuses: EVENT_STATUSES,
      values: { ...req.body, image: event.image }, error: msg,
    });
  if (errors.length) return rerender(errors.join(' '));

  // Only replace the image when a new file was uploaded.
  if (req.file) data.image = publicUrl(req.file.filename);
  else data.image = event.image;
  Object.assign(event, data);
  try {
    await event.save();
  } catch (err) {
    return rerender(err.message);
  }
  return res.redirect(`/events/${event._id}?success=${encodeURIComponent('Event updated successfully')}`);
});

// POST /admin/events/:id/delete  (delete, or cancel if it has bookings)
const deleteEventWeb = webAsync(async (req, res) => {
  const event = await Event.findById(req.params.id);
  if (!event) return res.redirect(`/admin?error=${encodeURIComponent('Event not found')}`);

  if (event.bookedSeats > 0) {
    event.status = 'cancelled';
    await event.save();
    return res.redirect(`/admin?success=${encodeURIComponent('Event has bookings — marked as cancelled')}`);
  }
  await event.deleteOne();
  return res.redirect(`/admin?success=${encodeURIComponent('Event deleted')}`);
});

// ── Profile ──────────────────────────────────────────────────────

// GET /profile
const profilePage = webAsync(async (req, res) => {
  const [totalBookings, confirmedBookings] = await Promise.all([
    Booking.countDocuments({ user: req.user._id }),
    Booking.countDocuments({ user: req.user._id, status: 'confirmed' }),
  ]);
  res.render('profile', {
    title: 'My Profile',
    profileUser: req.user.toObject({ virtuals: true }),
    stats: { totalBookings, confirmedBookings },
    error: req.query.error,
    success: req.query.success,
  });
});

// POST /profile/password
const changePassword = webAsync(async (req, res) => {
  const currentPassword = String(req.body.currentPassword || '');
  const newPassword = String(req.body.newPassword || '');
  const confirmPassword = String(req.body.confirmPassword || '');

  const fail = (msg) => res.redirect(`/profile?error=${encodeURIComponent(msg)}`);
  if (newPassword.length < 6) return fail('New password must be at least 6 characters.');
  if (newPassword !== confirmPassword) return fail('New passwords do not match.');

  const user = await User.findById(req.user._id).select('+password');
  if (!user || !(await user.comparePassword(currentPassword))) {
    return fail('Current password is incorrect.');
  }
  user.password = newPassword; // hashed by pre-save hook
  await user.save();
  return res.redirect(`/profile?success=${encodeURIComponent('Password updated successfully')}`);
});

// POST /profile/avatar
const updateAvatar = webAsync(async (req, res) => {
  if (req.uploadError) return res.redirect(`/profile?error=${encodeURIComponent(req.uploadError)}`);
  if (!req.file) return res.redirect(`/profile?error=${encodeURIComponent('Please choose an image')}`);
  await User.updateOne({ _id: req.user._id }, { $set: { avatar: publicUrl(req.file.filename) } });
  return res.redirect(`/profile?success=${encodeURIComponent('Profile photo updated')}`);
});

module.exports = {
  home, eventsList, eventDetail,
  loginForm, doLogin, registerForm, doRegister, doLogout,
  myBookings, doBook, doCancel, adminDashboard,
  newEventForm, createEventWeb, editEventForm, updateEventWeb, deleteEventWeb,
  profilePage, changePassword, updateAvatar,
};
