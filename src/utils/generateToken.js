'use strict';

/**
 * Signs a JWT for a user id with a configurable expiry.
 */
const jwt = require('jsonwebtoken');
const env = require('../config/env');

function generateToken(userId, role) {
  return jwt.sign({ sub: String(userId), role }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn,
  });
}

module.exports = generateToken;
