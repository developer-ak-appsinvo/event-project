'use strict';

/**
 * Express application factory.
 * Serves BOTH:
 *   - a JSON REST API under /api/*
 *   - server-rendered Handlebars views under / (public site + admin dashboard)
 * Kept separate from server.js so it can be imported by tests without listening.
 */
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const mongoSanitize = require('express-mongo-sanitize');
const cookieParser = require('cookie-parser');
const { engine } = require('express-handlebars');

const env = require('./config/env');
const hbsHelpers = require('./utils/hbsHelpers');
const { attachUser } = require('./middlewares/webAuth');
const { errorHandler, notFoundHandler } = require('./middlewares/errorHandler');

const authRoutes = require('./routes/authRoutes');
const eventRoutes = require('./routes/eventRoutes');
const bookingRoutes = require('./routes/bookingRoutes');
const adminRoutes = require('./routes/adminRoutes');
const viewRoutes = require('./routes/viewRoutes');

const app = express();

// Trust first proxy so client IPs (rate limiting) work behind load balancers.
app.set('trust proxy', 1);

// ── View engine (Handlebars) ─────────────────────────────────────
app.engine(
  'hbs',
  engine({
    extname: '.hbs',
    defaultLayout: 'main',
    layoutsDir: path.join(__dirname, 'views', 'layouts'),
    partialsDir: path.join(__dirname, 'views', 'partials'),
    helpers: hbsHelpers,
  })
);
app.set('view engine', 'hbs');
app.set('views', path.join(__dirname, 'views'));

// Expose the public sub-path prefix to all templates ({{basePath}}).
app.locals.basePath = env.basePath;

// ── Security headers ─────────────────────────────────────────────
// Relax CSP a little so inline entrance animations / count-up script and the
// Google Fonts stylesheet used by the views can run.
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'", 'https://checkout.razorpay.com'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:', 'https://*.razorpay.com'],
        connectSrc: ["'self'", 'https://*.razorpay.com', 'https://lumberjack.razorpay.com'],
        frameSrc: ["'self'", 'https://api.razorpay.com', 'https://checkout.razorpay.com'],
      },
    },
  })
);

// ── CORS ─────────────────────────────────────────────────────────
const corsOrigins = env.corsOrigin === '*' ? '*' : env.corsOrigin.split(',').map((o) => o.trim());
app.use(cors({ origin: corsOrigins, credentials: true }));

// ── Body & cookie parsing ────────────────────────────────────────
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Auto-prefix internal redirects with basePath so the app works under a sub-path
// (e.g. /event-project) without changing every res.redirect() call.
if (env.basePath) {
  app.use((_req, res, next) => {
    const original = res.redirect.bind(res);
    res.redirect = (url) => {
      if (typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') && !url.startsWith(env.basePath + '/')) {
        url = env.basePath + url;
      }
      return original(url);
    };
    next();
  });
}

// ── NoSQL injection sanitization ─────────────────────────────────
app.use(mongoSanitize());

// ── Static assets (CSS / JS for the views) ───────────────────────
app.use('/static', express.static(path.join(__dirname, 'public')));

// ── No caching for dynamic responses ─────────────────────────────
// Pages depend on the logged-in user and live data, so they must never be
// cached by the browser or a CDN (this prevents Vercel from serving a stale
// 404/redirect after login/logout/back navigation). Static assets above are
// unaffected because express.static handles them before this runs.
app.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');
  next();
});

// ── Baseline global rate limit ───────────────────────────────────
app.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 1000,
    standardHeaders: true,
    legacyHeaders: false,
  })
);

// ── Health check ─────────────────────────────────────────────────
app.get('/health', (_req, res) => {
  res.status(200).json({ success: true, message: 'OK', uptime: process.uptime() });
});

// ── JSON API routes ──────────────────────────────────────────────
app.use('/api/auth', authRoutes);
app.use('/api/events', eventRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/admin', adminRoutes);

// ── Server-rendered views (attachUser makes req.user available) ──
app.use(attachUser, viewRoutes);

// ── 404 + centralized error handler ──────────────────────────────
// API 404s return JSON; everything else falls through to a rendered page.
app.use('/api', notFoundHandler);
app.use((req, res, next) => {
  if (req.accepts('html')) {
    return res.status(404).render('error', {
      title: 'Not Found',
      statusCode: 404,
      message: `Page not found: ${req.originalUrl}`,
    });
  }
  return notFoundHandler(req, res, next);
});
app.use(errorHandler);

module.exports = app;
