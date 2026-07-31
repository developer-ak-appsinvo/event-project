'use strict';

/**
 * Auth controller: register, login, and current-user profile.
 */
const asyncHandler = require('../utils/asyncHandler');
const ApiResponse = require('../utils/ApiResponse');
const ApiError = require('../utils/ApiError');
const generateToken = require('../utils/generateToken');
const User = require('../models/User');

// POST /api/auth/register  (public) — always registers a normal user.
const register = asyncHandler(async (req, res) => {
  const { name, email, password } = req.body;

  const exists = await User.findOne({ email });
  if (exists) {
    throw ApiError.conflict('Email is already registered');
  }

  const user = await User.create({ name, email, password, role: 'user' });
  const token = generateToken(user._id, user.role);

  return ApiResponse(res, 201, 'Registration successful', {
    user,
    token,
  });
});

// POST /api/auth/login  (public)
const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  // password is select:false, so request it explicitly.
  const user = await User.findOne({ email }).select('+password');
  if (!user || !(await user.comparePassword(password))) {
    throw ApiError.unauthorized('Invalid email or password');
  }
  if (!user.isActive) {
    throw ApiError.forbidden('Your account has been deactivated');
  }

  const token = generateToken(user._id, user.role);

  return ApiResponse(res, 200, 'Login successful', {
    user, // toJSON strips password
    token,
  });
});

// GET /api/auth/me  (protected)
const me = asyncHandler(async (req, res) => {
  return ApiResponse(res, 200, 'Profile fetched', { user: req.user });
});

module.exports = { register, login, me };
