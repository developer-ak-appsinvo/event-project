'use strict';

/**
 * Vercel serverless entrypoint.
 * Ensures the (cached) MongoDB connection is ready BEFORE the Express app
 * handles the request — this prevents Mongoose "buffering timed out" errors
 * that happen when a query runs before a connection exists.
 */
const app = require('../src/app');
const { connectDB } = require('../src/config/db');

module.exports = async (req, res) => {
  try {
    await connectDB();
  } catch (err) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    return res.end(
      JSON.stringify({ success: false, message: 'Database connection failed', detail: err.message })
    );
  }
  return app(req, res);
};
