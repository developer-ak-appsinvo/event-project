'use strict';

/**
 * Cookie-based authentication for the server-rendered Handlebars views.
 * The web login/register flow stores the JWT in an httpOnly cookie; these
 * helpers read it, load the user, and expose res.locals.user to templates.
 *
 * - attachUser: optional — sets req.user/res.locals.user if a valid cookie
 *   exists, otherwise continues as a guest. Used on every page.
 * - requireWeb: redirects to /login when not authenticated.
 * - requireAdminWeb: renders 403 for non-admins.
 */
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const User = require('../models/User');

const COOKIE_NAME = 'token';

async function loadUserFromCookie(req) {
  const token = req.cookies && req.cookies[COOKIE_NAME];
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, env.jwtSecret);
    const user = await User.findById(decoded.sub);
    if (!user || !user.isActive) return null;
    return user;
  } catch (_err) {
    return null;
  }
}

const attachUser = async (req, res, next) => {
  try {
    const user = await loadUserFromCookie(req);
    if (user) {
      req.user = user; // full Mongoose doc (has methods) for controllers
      // Templates need a PLAIN object: Handlebars blocks prototype getters,
      // which is how Mongoose exposes document fields.
      res.locals.user = user.toObject({ virtuals: true });
      res.locals.isAdmin = user.role === 'admin';
    }
    res.locals.currentPath = req.path;
    next();
  } catch (err) {
    next(err);
  }
};

const requireWeb = (req, res, next) => {
  if (!req.user) {
    const redirect = encodeURIComponent(req.originalUrl);
    return res.redirect(`/login?redirect=${redirect}&error=${encodeURIComponent('Please log in to continue')}`);
  }
  return next();
};

const requireAdminWeb = (req, res, next) => {
  if (!req.user) return res.redirect('/login');
  if (req.user.role !== 'admin') {
    return res.status(403).render('error', {
      title: 'Forbidden',
      statusCode: 403,
      message: 'Admin access required.',
    });
  }
  return next();
};

module.exports = { attachUser, requireWeb, requireAdminWeb, COOKIE_NAME };
