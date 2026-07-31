'use strict';

/**
 * Standalone seed script: creates (or updates) the default admin user
 * from environment variables. Idempotent — safe to run repeatedly.
 *
 *   npm run seed:admin
 */
const mongoose = require('mongoose');
const env = require('../config/env');
const logger = require('../config/logger');
const User = require('../models/User');

async function seedAdmin() {
  await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 10000 });
  logger.info('Connected to MongoDB for admin seeding');

  const existing = await User.findOne({ email: env.admin.email }).select('+password');

  if (existing) {
    existing.role = 'admin';
    existing.isActive = true;
    logger.info(`Admin already exists (${env.admin.email}); ensured role=admin, isActive=true`);
    await existing.save();
  } else {
    await User.create({
      name: env.admin.name,
      email: env.admin.email,
      password: env.admin.password, // hashed by pre-save hook
      role: 'admin',
      isActive: true,
    });
    logger.info(`Admin user created: ${env.admin.email}`);
  }

  await mongoose.connection.close();
  logger.info('Admin seeding complete');
}

// Run only when invoked directly.
if (require.main === module) {
  seedAdmin()
    .then(() => process.exit(0))
    .catch((err) => {
      logger.error(`Admin seeding failed: ${err.message}`);
      process.exit(1);
    });
}

module.exports = seedAdmin;
