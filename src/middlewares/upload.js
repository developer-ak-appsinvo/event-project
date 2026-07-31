'use strict';

/**
 * Multer configuration for event image uploads.
 * Stores files on disk under src/public/uploads (served at /static/uploads),
 * accepts common image types only, and caps size at 3 MB.
 */
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const ApiError = require('../utils/ApiError');

// On serverless (Vercel) the app filesystem is read-only except /tmp. Writing to
// /tmp prevents crashes, but such files are NOT served by express.static and do
// not persist — use cloud storage (S3/Cloudinary) for uploads in production.
const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const UPLOAD_DIR = isServerless
  ? path.join('/tmp', 'uploads')
  : path.join(__dirname, '..', 'public', 'uploads');
try {
  if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
} catch (_err) {
  /* ignore — dir may be unavailable on some platforms */
}

const ALLOWED = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase() || '.jpg';
    const name = `evt-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
    cb(null, name);
  },
});

const fileFilter = (_req, file, cb) => {
  if (ALLOWED.includes(file.mimetype)) return cb(null, true);
  return cb(ApiError.badRequest('Only JPG, PNG, WEBP or GIF images are allowed'));
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 3 * 1024 * 1024 }, // 3 MB
});

// Public URL for a stored file (relative to the app origin).
const publicUrl = (filename) => `/static/uploads/${filename}`;

// Form-friendly single-image middleware: on failure it stashes the message on
// req.uploadError (so the view controller can re-render the form) instead of
// forwarding to the global error handler.
const uploadEventImage = (req, res, next) => {
  upload.single('image')(req, res, (err) => {
    if (err) req.uploadError = err.message || 'Image upload failed';
    next();
  });
};

const uploadAvatar = (req, res, next) => {
  upload.single('avatar')(req, res, (err) => {
    if (err) req.uploadError = err.message || 'Image upload failed';
    next();
  });
};

module.exports = { upload, uploadEventImage, uploadAvatar, publicUrl, UPLOAD_DIR };
