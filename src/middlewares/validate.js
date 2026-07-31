'use strict';

/**
 * Schema validation middleware factory (Zod).
 * Validates and REPLACES req.body/query/params with parsed, typed values.
 * Usage: router.post('/', validate(schema), handler)
 * where schema = z.object({ body, query, params }) (each optional).
 */
const { ZodError } = require('zod');
const ApiError = require('../utils/ApiError');

const validate = (schema) => (req, _res, next) => {
  try {
    const parsed = schema.parse({
      body: req.body,
      query: req.query,
      params: req.params,
    });
    if (parsed.body) req.body = parsed.body;
    // req.query / req.params can be read-only getters on some setups; assign safely.
    if (parsed.query) Object.defineProperty(req, 'query', { value: parsed.query, writable: true, configurable: true });
    if (parsed.params) req.params = parsed.params;
    return next();
  } catch (err) {
    if (err instanceof ZodError) {
      const details = err.errors.map((e) => ({
        field: e.path.join('.').replace(/^(body|query|params)\.?/, ''),
        message: e.message,
      }));
      return next(ApiError.badRequest('Validation failed', details));
    }
    return next(err);
  }
};

module.exports = validate;
