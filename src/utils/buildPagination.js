'use strict';

/**
 * Parses page/limit/sort query params into Mongoose-friendly options.
 * Defaults: page 1, limit 10 (max 100), sort -createdAt.
 */
function buildPagination(query, defaultSort = '-createdAt') {
  let page = parseInt(query.page, 10);
  let limit = parseInt(query.limit, 10);

  if (Number.isNaN(page) || page < 1) page = 1;
  if (Number.isNaN(limit) || limit < 1) limit = 10;
  if (limit > 100) limit = 100;

  const skip = (page - 1) * limit;

  // Convert "field,-otherField" into a Mongoose sort object.
  const sortParam = (query.sort || defaultSort).split(',').filter(Boolean);
  const sort = {};
  sortParam.forEach((field) => {
    if (field.startsWith('-')) sort[field.slice(1)] = -1;
    else sort[field] = 1;
  });

  return { page, limit, skip, sort };
}

function paginationMeta(page, limit, total) {
  return {
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit) || 0,
    hasNextPage: page * limit < total,
    hasPrevPage: page > 1,
  };
}

module.exports = { buildPagination, paginationMeta };
