'use strict';

/**
 * Centralized, validated environment configuration.
 * Loads .env once and exposes a typed, frozen config object.
 * Fails fast on missing critical secrets.
 */
const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const required = ['MONGO_URI', 'JWT_SECRET'];
const missing = required.filter((key) => !process.env[key]);
if (missing.length) {
  // eslint-disable-next-line no-console
  console.error(`FATAL: Missing required environment variables: ${missing.join(', ')}`);
  process.exit(1);
}

const toInt = (val, fallback) => {
  const n = parseInt(val, 10);
  return Number.isNaN(n) ? fallback : n;
};

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: toInt(process.env.PORT, 5000),

  mongoUri: process.env.MONGO_URI,

  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',

  corsOrigin: process.env.CORS_ORIGIN || '*',
  rateLimitWindowMs: toInt(process.env.RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
  rateLimitMax: toInt(process.env.RATE_LIMIT_MAX, 20),
  bcryptSaltRounds: toInt(process.env.BCRYPT_SALT_ROUNDS, 12),

  admin: {
    name: process.env.ADMIN_NAME || 'Super Admin',
    email: process.env.ADMIN_EMAIL || 'admin@example.com',
    password: process.env.ADMIN_PASSWORD || 'Admin@12345',
  },

  // Public base URL (used for QR ticket verification links).
  appBaseUrl: process.env.APP_BASE_URL || `http://localhost:${toInt(process.env.PORT, 5000)}`,

  // Razorpay payment gateway. When keyId/keySecret are absent the app runs in
  // a free/mock booking mode (bookings confirm immediately without payment).
  razorpay: {
    keyId: process.env.RAZORPAY_KEY_ID || '',
    keySecret: process.env.RAZORPAY_KEY_SECRET || '',
    currency: 'INR', // hardcoded: Razorpay test accounts support INR
  },

  logLevel: process.env.LOG_LEVEL || 'info',
};

// Public sub-path the app is served under (e.g. "/event-project" behind nginx).
// Empty = served at domain root. Normalize to a leading slash, no trailing slash.
let basePath = String(process.env.BASE_PATH || '').trim();
if (basePath && !basePath.startsWith('/')) basePath = '/' + basePath;
if (basePath.endsWith('/')) basePath = basePath.slice(0, -1);
env.basePath = basePath;

env.isProd = env.nodeEnv === 'production';
env.paymentsEnabled = Boolean(env.razorpay.keyId && env.razorpay.keySecret);

module.exports = Object.freeze(env);
