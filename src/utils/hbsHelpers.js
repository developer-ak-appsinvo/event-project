'use strict';

const env = require('../config/env');

/**
 * Handlebars template helpers used across the server-rendered views.
 */
// Make a comparison usable BOTH inline `(gt a b)` and as a block `{{#gt a b}}`.
// When Handlebars calls a block helper the final arg is an options object with
// a `.fn`; in that case we render the block/inverse instead of returning a
// boolean (which would otherwise print literally, e.g. "false").
const cmp = (test) => function (...args) {
  const options = args[args.length - 1];
  const result = test(...args);
  if (options && typeof options.fn === 'function') {
    return result ? options.fn(this) : options.inverse(this);
  }
  return result;
};

const helpers = {
  // Public sub-path prefix — a HELPER (not data) so it resolves in ANY context,
  // including inside {{#each}} loops where a data variable would be shadowed.
  basePath: () => env.basePath,

  // Comparisons (block-safe)
  eq: cmp((a, b) => a === b),
  ne: cmp((a, b) => a !== b),
  gt: cmp((a, b) => Number(a) > Number(b)),
  gte: cmp((a, b) => Number(a) >= Number(b)),
  and: cmp((a, b) => Boolean(a) && Boolean(b)),
  or: cmp((a, b) => Boolean(a) || Boolean(b)),
  not: (a) => !a,

  // Math
  inc: (v) => Number(v) + 1,
  multiply: (a, b) => Number(a) * Number(b),
  // Occupancy percentage for a progress bar.
  occupancy: (booked, total) => {
    if (!total) return 0;
    return Math.min(Math.round((Number(booked) / Number(total)) * 100), 100);
  },

  // Formatting
  currency: (v) => {
    const n = Number(v || 0);
    return n.toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
  },
  number: (v) => Number(v || 0).toLocaleString('en-US'),
  formatDate: (d) => {
    if (!d) return '—';
    return new Date(d).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
  },
  formatDateTime: (d) => {
    if (!d) return '—';
    return new Date(d).toLocaleString('en-US', {
      year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  },
  year: () => new Date().getFullYear(),

  // UI helpers
  statusClass: (status) => `status--${status}`,
  // Give each item a staggered animation delay for entrance effects.
  stagger: (index) => `${(Number(index) || 0) * 70}ms`,
  json: (ctx) => JSON.stringify(ctx),
  truncate: (str, len) => {
    if (!str) return '';
    const n = Number(len) || 120;
    return str.length > n ? `${str.slice(0, n)}…` : str;
  },
  selected: (a, b) => (a === b ? 'selected' : ''),
};

module.exports = helpers;
