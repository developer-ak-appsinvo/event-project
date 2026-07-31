'use strict';

/**
 * MongoDB connection helper (Mongoose) — safe for BOTH a long-running server
 * and serverless (Vercel) environments.
 *
 * On serverless, each invocation may reuse a warm container. We cache the
 * connection promise on `global` so we connect once and reuse it, and we
 * `await connectDB()` before handling requests (see api/index.js) to avoid
 * Mongoose "buffering timed out" errors.
 */
const mongoose = require('mongoose');
const env = require('./env');
const logger = require('./logger');

mongoose.set('strictQuery', true);

let transactionsSupported = false;
let listenersBound = false;

// Cache across serverless invocations (module state can be reused in a warm
// container; global survives re-imports within the same runtime).
let cached = global.__eventify_mongoose;
if (!cached) cached = global.__eventify_mongoose = { conn: null, promise: null };

function bindListeners() {
  if (listenersBound) return;
  listenersBound = true;
  mongoose.connection.on('connected', () => logger.info('MongoDB connected'));
  mongoose.connection.on('error', (err) => logger.error(`MongoDB error: ${err.message}`));
  mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));
}

async function detectTransactions(conn) {
  try {
    const admin = conn.connection.db.admin();
    const info = await admin.command({ hello: 1 });
    transactionsSupported = Boolean(info.setName || info.msg === 'isdbgrid');
  } catch (err) {
    transactionsSupported = false;
  }
}

async function connectDB() {
  // Already connected — reuse.
  if (cached.conn && mongoose.connection.readyState === 1) return cached.conn;

  bindListeners();

  if (!cached.promise) {
    cached.promise = mongoose
      .connect(env.mongoUri, {
        serverSelectionTimeoutMS: 10000,
        // Fail fast instead of buffering forever when not connected.
        bufferCommands: false,
        maxPoolSize: 10,
      })
      .then(async (conn) => {
        await detectTransactions(conn);
        logger.info(
          `Transactions ${transactionsSupported ? 'supported' : 'NOT supported'} — booking will use ${
            transactionsSupported ? 'sessions' : 'atomic conditional updates'
          }`
        );
        return conn;
      });
  }

  try {
    cached.conn = await cached.promise;
  } catch (err) {
    cached.promise = null; // allow retry on next request
    throw err;
  }
  return cached.conn;
}

async function disconnectDB() {
  await mongoose.connection.close();
  cached.conn = null;
  cached.promise = null;
  logger.info('MongoDB connection closed');
}

const supportsTransactions = () => transactionsSupported;

module.exports = { connectDB, disconnectDB, supportsTransactions };
