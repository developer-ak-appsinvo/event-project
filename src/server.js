'use strict';

/**
 * Server entrypoint: connects to MongoDB, starts HTTP server, and installs
 * graceful shutdown handlers for SIGINT/SIGTERM plus safety nets for
 * unhandled rejections and uncaught exceptions.
 */
const app = require('./app');
const env = require('./config/env');
const logger = require('./config/logger');
const { connectDB, disconnectDB } = require('./config/db');

let server;

async function start() {
  await connectDB();
  server = app.listen(env.port, () => {
    logger.info(`Server running in ${env.nodeEnv} mode on port ${env.port}`);
  });
}

// Graceful shutdown: stop accepting connections, then close the DB.
async function shutdown(signal) {
  logger.info(`${signal} received — shutting down gracefully`);
  try {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
      logger.info('HTTP server closed');
    }
    await disconnectDB();
    process.exit(0);
  } catch (err) {
    logger.error(`Error during shutdown: ${err.message}`);
    process.exit(1);
  }
}

['SIGINT', 'SIGTERM'].forEach((signal) => {
  process.on(signal, () => shutdown(signal));
});

process.on('unhandledRejection', (reason) => {
  logger.error(`Unhandled Rejection: ${reason instanceof Error ? reason.stack : reason}`);
  shutdown('unhandledRejection');
});

process.on('uncaughtException', (err) => {
  logger.error(`Uncaught Exception: ${err.stack || err.message}`);
  // Uncaught exceptions leave the process in an undefined state — exit.
  process.exit(1);
});

start().catch((err) => {
  logger.error(`Failed to start server: ${err.stack || err.message}`);
  process.exit(1);
});
