'use strict';

/**
 * Razorpay client + helpers.
 * If keys are not configured, `instance` is null and `paymentsEnabled` is false,
 * so callers fall back to the free/mock booking flow. All amounts are handled
 * in the smallest currency unit (paise for INR).
 */
const crypto = require('crypto');
const Razorpay = require('razorpay');
const env = require('./env');
const logger = require('./logger');

let instance = null;
if (env.paymentsEnabled) {
  instance = new Razorpay({ key_id: env.razorpay.keyId, key_secret: env.razorpay.keySecret });
  logger.info('Razorpay payments enabled');
} else {
  logger.warn('Razorpay keys not set — running in free/mock booking mode');
}

// Convert a major-unit amount (e.g. rupees) to the smallest unit (paise).
const toMinorUnit = (amount) => Math.round(Number(amount) * 100);

// Verify the checkout signature returned by Razorpay Checkout.
function verifyPaymentSignature({ orderId, paymentId, signature }) {
  if (!env.razorpay.keySecret) return false;
  const expected = crypto
    .createHmac('sha256', env.razorpay.keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
  // timing-safe compare
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = {
  instance,
  paymentsEnabled: env.paymentsEnabled,
  currency: env.razorpay.currency,
  toMinorUnit,
  verifyPaymentSignature,
};
