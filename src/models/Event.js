'use strict';

/**
 * Event model.
 * - availableSeats is a virtual = totalSeats - bookedSeats.
 * - Validates that endsAt is after startsAt and bookedSeats <= totalSeats.
 */
const mongoose = require('mongoose');

const EVENT_STATUSES = ['upcoming', 'ongoing', 'completed', 'cancelled'];

const eventSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Title is required'],
      trim: true,
      maxlength: 200,
      index: true,
    },
    description: {
      type: String,
      required: [true, 'Description is required'],
      trim: true,
      maxlength: 5000,
    },
    category: {
      type: String,
      required: [true, 'Category is required'],
      trim: true,
      index: true,
    },
    venue: {
      type: String,
      required: [true, 'Venue is required'],
      trim: true,
    },
    startsAt: {
      type: Date,
      required: [true, 'startsAt is required'],
    },
    endsAt: {
      type: Date,
      required: [true, 'endsAt is required'],
      validate: {
        validator: function validateEnd(value) {
          return !this.startsAt || value > this.startsAt;
        },
        message: 'endsAt must be after startsAt',
      },
    },
    totalSeats: {
      type: Number,
      required: [true, 'totalSeats is required'],
      min: [1, 'totalSeats must be at least 1'],
    },
    bookedSeats: {
      type: Number,
      default: 0,
      min: [0, 'bookedSeats cannot be negative'],
      validate: {
        validator: function validateBooked(value) {
          return value <= this.totalSeats;
        },
        message: 'bookedSeats cannot exceed totalSeats',
      },
    },
    price: {
      type: Number,
      required: [true, 'price is required'],
      min: [0, 'price cannot be negative'],
    },
    image: {
      type: String,
      default: '',
      trim: true,
    },
    status: {
      type: String,
      enum: EVENT_STATUSES,
      default: 'upcoming',
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  { timestamps: true }
);

// Virtual: seats still available for booking.
eventSchema.virtual('availableSeats').get(function availableSeats() {
  return Math.max(this.totalSeats - this.bookedSeats, 0);
});

eventSchema.set('toJSON', { virtuals: true, versionKey: false });
eventSchema.set('toObject', { virtuals: true, versionKey: false });

// Text index to support search by title/description.
eventSchema.index({ title: 'text', description: 'text' });

module.exports = mongoose.model('Event', eventSchema);
module.exports.EVENT_STATUSES = EVENT_STATUSES;
