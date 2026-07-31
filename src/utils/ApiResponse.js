'use strict';

/**
 * Standard success envelope: { success: true, message, data }.
 * Optionally attaches pagination meta.
 */
function ApiResponse(res, statusCode, message, data = null, meta = undefined) {
  const payload = { success: true, message };
  if (data !== null && data !== undefined) payload.data = data;
  if (meta) payload.meta = meta;
  return res.status(statusCode).json(payload);
}

module.exports = ApiResponse;
