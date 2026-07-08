// FILE: src/utils/pagination.js
const { z } = require('zod');

// Cross-cutting convention: default limit=20, max limit=100, page is 1-indexed.
const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

function parsePagination(query) {
  const result = paginationSchema.safeParse({
    page: query.page,
    limit: query.limit,
  });
  if (!result.success) {
    // Fall back to defaults rather than fail the whole request on a bad page/limit value.
    return { page: 1, limit: 20 };
  }
  return result.data;
}

function offsetFor({ page, limit }) {
  return (page - 1) * limit;
}

module.exports = { parsePagination, offsetFor };
