// FILE: src/middleware/auth.middleware.js
const { verifyAccessToken } = require('../utils/jwt');
const ApiError = require('../utils/apiError');
const db = require('../config/db');

/**
 * Fastify preHandler: verifies the Authorization: Bearer <jwt> header,
 * confirms the user still exists and is active, and attaches the result
 * to request.authUser for downstream handlers.
 */
async function requireAuth(request, reply) {
  const header = request.headers['authorization'];
  if (!header || !header.startsWith('Bearer ')) {
    throw ApiError.unauthorized('Missing or malformed Authorization header');
  }

  const token = header.slice('Bearer '.length).trim();
  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch (err) {
    throw ApiError.unauthorized('Invalid or expired access token');
  }

  if (payload.type !== 'access') {
    throw ApiError.unauthorized('Invalid token type');
  }

  const result = await db.query(
    'SELECT id, branch_id, role, active FROM users WHERE id = $1',
    [payload.sub]
  );
  const user = result.rows[0];

  if (!user) {
    throw ApiError.notFound('User no longer exists', 'user_not_found');
  }
  if (!user.active) {
    throw ApiError.forbidden('User account is deactivated', 'user_deactivated');
  }

  request.authUser = {
    id: user.id,
    branch_id: user.branch_id,
    role: user.role,
    device_id: payload.device_id || null,
  };
}

/**
 * Fastify preHandler factory: requires the caller to hold one of the given roles.
 * Must run after requireAuth.
 */
function requireRole(...roles) {
  return async function (request, reply) {
    if (!request.authUser) {
      throw ApiError.unauthorized();
    }
    if (!roles.includes(request.authUser.role)) {
      throw ApiError.forbidden(
        `Requires one of roles: ${roles.join(', ')}`,
        'insufficient_role'
      );
    }
  };
}

module.exports = { requireAuth, requireRole };
