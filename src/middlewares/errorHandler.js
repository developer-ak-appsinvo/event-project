'use strict';

/**
 * Global error handling middleware + 404 handler.
 * Normalizes Mongoose CastError, ValidationError, and duplicate-key (11000)
 * into a consistent JSON shape: { success: false, message, details? }.
 */
const env = require('../config/env');
const logger = require('../config/logger');
const ApiError = require('../utils/ApiError');

// 404 for unmatched routes.
function notFoundHandler(req, _res, next) {
  next(ApiError.notFound(`Route not found: ${req.method} ${req.originalUrl}`));
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, _next) {
  let statusCode = err.statusCode || 500;
  let message = err.message || 'Internal server error';
  let details = err.details;

  // Mongoose bad ObjectId.
  if (err.name === 'CastError') {
    statusCode = 400;
    message = `Invalid value for '${err.path}': ${err.value}`;
  }

  // Mongoose schema validation.
  if (err.name === 'ValidationError') {
    statusCode = 400;
    message = 'Validation failed';
    details = Object.values(err.errors).map((e) => ({
      field: e.path,
      message: e.message,
    }));
  }

  // Duplicate key.
  if (err.code === 11000) {
    statusCode = 409;
    const field = Object.keys(err.keyValue || {})[0] || 'field';
    message = `Duplicate value for '${field}'`;
    details = err.keyValue;
  }

  // JWT errors (in case they surface here).
  if (err.name === 'JsonWebTokenError') {
    statusCode = 401;
    message = 'Invalid token';
  }
  if (err.name === 'TokenExpiredError') {
    statusCode = 401;
    message = 'Token expired';
  }

  // Log server errors with stack; log expected errors at warn level.
  if (statusCode >= 500) {
    logger.error(`${req.method} ${req.originalUrl} -> ${message}\n${err.stack}`);
  } else {
    logger.warn(`${req.method} ${req.originalUrl} -> ${statusCode} ${message}`);
  }

  const body = { success: false, message };
  if (details) body.details = details;
  if (!env.isProd && statusCode >= 500) body.stack = err.stack;

  res.status(statusCode).json(body);
}

module.exports = { errorHandler, notFoundHandler };
