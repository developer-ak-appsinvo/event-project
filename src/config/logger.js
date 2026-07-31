'use strict';

/**
 * Winston logger: colorized console output plus rotating file transports.
 * error.log captures errors only; combined.log captures everything.
 */
const fs = require('fs');
const path = require('path');
const winston = require('winston');
const env = require('./env');

// Serverless platforms (Vercel/Lambda) have a read-only filesystem except /tmp,
// so we only write log files in normal (long-running) environments.
const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const logDir = path.resolve(process.cwd(), 'logs');
let fileLogging = false;
if (!isServerless) {
  try {
    if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true });
    fileLogging = true;
  } catch (_err) {
    fileLogging = false;
  }
}

const { combine, timestamp, printf, colorize, errors, json } = winston.format;

const consoleFormat = combine(
  colorize(),
  timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
  errors({ stack: true }),
  printf(({ level, message, timestamp: ts, stack }) => {
    return `${ts} [${level}] ${stack || message}`;
  })
);

const fileFormat = combine(timestamp(), errors({ stack: true }), json());

const logger = winston.createLogger({
  level: env.logLevel,
  defaultMeta: { service: 'event-booking-api' },
  transports: [
    new winston.transports.Console({ format: consoleFormat }),
    ...(fileLogging
      ? [
          new winston.transports.File({
            filename: path.join(logDir, 'error.log'),
            level: 'error',
            format: fileFormat,
            maxsize: 5 * 1024 * 1024,
            maxFiles: 5,
          }),
          new winston.transports.File({
            filename: path.join(logDir, 'combined.log'),
            format: fileFormat,
            maxsize: 5 * 1024 * 1024,
            maxFiles: 5,
          }),
        ]
      : []),
  ],
  exitOnError: false,
});

// Stream helper for morgan-like usage if ever needed.
logger.stream = {
  write: (message) => logger.info(message.trim()),
};

module.exports = logger;
