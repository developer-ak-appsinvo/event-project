'use strict';

const express = require('express');
const rateLimit = require('express-rate-limit');
const env = require('../config/env');
const validate = require('../middlewares/validate');
const { protect } = require('../middlewares/authMiddleware');
const { registerSchema, loginSchema } = require('../validators/authValidator');
const { register, login, me } = require('../controllers/authController');

const router = express.Router();

// Stricter rate limiting on auth endpoints to slow brute-force attempts.
const authLimiter = rateLimit({
  windowMs: env.rateLimitWindowMs,
  max: env.rateLimitMax,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many attempts, please try again later' },
});

router.post('/register', authLimiter, validate(registerSchema), register);
router.post('/login', authLimiter, validate(loginSchema), login);
router.get('/me', protect, me);

module.exports = router;
