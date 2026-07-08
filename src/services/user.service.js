// FILE: src/services/user.service.js
const db = require('../config/db');
const ApiError = require('../utils/apiError');
const { parsePagination, offsetFor } = require('../utils/pagination');
const { hashPin, isWeakPin } = require('../utils/password');
const { recordAudit } = require('./audit.service');

// Who may create which role. Additive-only: adding a role here never breaks
// existing clients since /auth/me.permissions is what the UI actually reads.
const CREATION_MATRIX = {
  owner: ['owner', 'manager', 'cashier', 'stock_clerk'],
  manager: ['cashier', 'stock_clerk'],
};

// Who may update/deactivate which role.
const MANAGE_MATRIX = {
  owner: ['owner', 'manager', 'cashier', 'stock_clerk'],
  manager: ['cashier', 'stock_clerk'],
};

function assertBranchAccess(authUser, branchId) {
  if (authUser.role === 'owner') return; // owner has cross-branch access
  if (authUser.branch_id !== branchId) {
    throw ApiError.forbidden('No cross-branch access', 'cross_branch_denied');
  }
}

async function listUsers(authUser, query) {
  const { page, limit } = parsePagination(query);
  const offset = offsetFor({ page, limit });

  let branchId = query.branch_id || null;
  if (authUser.role !== 'owner') {
    // Managers/others are hard-scoped to their own branch regardless of query param.
    if (branchId && branchId !== authUser.branch_id) {
      throw ApiError.forbidden('No cross-branch access', 'cross_branch_denied');
    }
    branchId = authUser.branch_id;
  }

  const conditions = [];
  const params = [];
  let idx = 1;

  if (branchId) {
    conditions.push(`branch_id = $${idx++}`);
    params.push(branchId);
  }
  if (query.role) {
    conditions.push(`role = $${idx++}`);
    params.push(query.role);
  }
  if (query.active !== undefined) {
    conditions.push(`active = $${idx++}`);
    params.push(query.active === 'true' || query.active === true);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const countResult = await db.query(
    `SELECT COUNT(*)::int AS total FROM users ${whereClause}`,
    params
  );
  const total = countResult.rows[0].total;

  const dataResult = await db.query(
    `SELECT id, name, role, branch_id, active, created_at
     FROM users ${whereClause}
     ORDER BY created_at DESC
     LIMIT $${idx++} OFFSET $${idx++}`,
    [...params, limit, offset]
  );

  return { data: dataResult.rows, page, limit, total };
}

async function getUser(authUser, userId) {
  const result = await db.query(
    `SELECT id, name, role, branch_id, active, last_login_at, created_at
     FROM users WHERE id = $1`,
    [userId]
  );
  const user = result.rows[0];
  if (!user) {
    throw ApiError.notFound('User not found', 'user_not_found');
  }
  assertBranchAccess(authUser, user.branch_id);
  return user;
}

async function createUser(authUser, { branch_id, name, role, pin }) {
  if (!['owner', 'manager'].includes(authUser.role)) {
    throw ApiError.forbidden('Only manager or owner can create users', 'insufficient_role');
  }
  assertBranchAccess(authUser, branch_id);

  const allowedRoles = CREATION_MATRIX[authUser.role] || [];
  if (!allowedRoles.includes(role)) {
    throw ApiError.forbidden(
      `${authUser.role} is not permitted to create role '${role}'`,
      'role_not_permitted'
    );
  }

  if (isWeakPin(pin)) {
    throw ApiError.badRequest(
      'PIN must be 4-6 digits and not a simple sequence or repeated digit',
      'pin',
      'weak_pin'
    );
  }

  // Explicit pre-check for a fast, precise 400 on the common case; the DB
  // constraint (users_branch_name_unique) is the race-safe backstop.
  const dup = await db.query(
    'SELECT 1 FROM users WHERE branch_id = $1 AND name = $2',
    [branch_id, name]
  );
  if (dup.rows.length > 0) {
    throw ApiError.badRequest(
      'A user with this name already exists in this branch',
      'name',
      'duplicate_name'
    );
  }

  const pinHash = await hashPin(pin);
  const result = await db.query(
    `INSERT INTO users (branch_id, name, role, pin_hash)
     VALUES ($1, $2, $3, $4)
     RETURNING id, name, role, branch_id, active`,
    [branch_id, name, role, pinHash]
  );
  const created = result.rows[0];

  await recordAudit({
    performedBy: authUser.id,
    action: 'user_create',
    entityType: 'user',
    entityId: created.id,
    metadata: { role },
  });

  return created;
}

async function updateUser(authUser, userId, updates) {
  const existingResult = await db.query(
    'SELECT id, branch_id, role FROM users WHERE id = $1',
    [userId]
  );
  const existing = existingResult.rows[0];
  if (!existing) {
    throw ApiError.notFound('User not found', 'user_not_found');
  }

  if (!['owner', 'manager'].includes(authUser.role)) {
    throw ApiError.forbidden('Only manager or owner can update users', 'insufficient_role');
  }
  assertBranchAccess(authUser, existing.branch_id);

  const manageable = MANAGE_MATRIX[authUser.role] || [];
  if (!manageable.includes(existing.role)) {
    throw ApiError.forbidden(
      `${authUser.role} cannot modify a user with role '${existing.role}'`,
      'role_not_permitted'
    );
  }
  if (updates.role && !((CREATION_MATRIX[authUser.role] || []).includes(updates.role))) {
    throw ApiError.forbidden(
      `${authUser.role} is not permitted to assign role '${updates.role}'`,
      'role_not_permitted'
    );
  }

  const setClauses = [];
  const params = [];
  let idx = 1;

  if (updates.name !== undefined) {
    setClauses.push(`name = $${idx++}`);
    params.push(updates.name);
  }
  if (updates.role !== undefined) {
    setClauses.push(`role = $${idx++}`);
    params.push(updates.role);
  }
  if (updates.active !== undefined) {
    setClauses.push(`active = $${idx++}`);
    params.push(updates.active);
  }

  if (setClauses.length === 0) {
    throw ApiError.badRequest('No updatable fields supplied', null, 'empty_update');
  }

  setClauses.push(`updated_at = now()`);
  params.push(userId);

  let result;
  try {
    result = await db.query(
      `UPDATE users SET ${setClauses.join(', ')} WHERE id = $${idx}
       RETURNING id, name, role, branch_id, active, last_login_at, created_at`,
      params
    );
  } catch (err) {
    if (err.code === '23505' && err.constraint === 'users_branch_name_unique') {
      throw ApiError.badRequest(
        'A user with this name already exists in this branch',
        'name',
        'duplicate_name'
      );
    }
    throw err;
  }

  await recordAudit({
    performedBy: authUser.id,
    action: 'user_update',
    entityType: 'user',
    entityId: userId,
    metadata: updates,
  });

  return result.rows[0];
}

async function deleteUser(authUser, userId) {
  const existingResult = await db.query(
    'SELECT id, branch_id, role, active FROM users WHERE id = $1',
    [userId]
  );
  const existing = existingResult.rows[0];
  if (!existing) {
    throw ApiError.notFound('User not found', 'user_not_found');
  }

  if (!['owner', 'manager'].includes(authUser.role)) {
    throw ApiError.forbidden('Only manager or owner can deactivate users', 'insufficient_role');
  }
  assertBranchAccess(authUser, existing.branch_id);

  const manageable = MANAGE_MATRIX[authUser.role] || [];
  if (!manageable.includes(existing.role)) {
    throw ApiError.forbidden(
      `${authUser.role} cannot deactivate a user with role '${existing.role}'`,
      'role_not_permitted'
    );
  }

  await db.query(
    'UPDATE users SET active = false, updated_at = now() WHERE id = $1',
    [userId]
  );

  await recordAudit({
    performedBy: authUser.id,
    action: 'user_deactivate',
    entityType: 'user',
    entityId: userId,
  });

  return { success: true, deactivated: true };
}

async function getAuditLog(authUser, userId, query) {
  if (!['owner', 'manager'].includes(authUser.role)) {
    throw ApiError.forbidden('Only manager or owner can view audit logs', 'insufficient_role');
  }

  const targetResult = await db.query('SELECT id, branch_id FROM users WHERE id = $1', [userId]);
  const target = targetResult.rows[0];
  if (!target) {
    throw ApiError.notFound('User not found', 'user_not_found');
  }
  assertBranchAccess(authUser, target.branch_id);

  const { page, limit } = parsePagination(query);
  const offset = offsetFor({ page, limit });

  const conditions = ['performed_by = $1'];
  const params = [userId];
  let idx = 2;

  if (query.from) {
    conditions.push(`created_at >= $${idx++}`);
    params.push(query.from);
  }
  if (query.to) {
    conditions.push(`created_at <= $${idx++}`);
    params.push(query.to);
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;

  const countResult = await db.query(
    `SELECT COUNT(*)::int AS total FROM audit_logs ${whereClause}`,
    params
  );
  const total = countResult.rows[0].total;

  const dataResult = await db.query(
    `SELECT id, action, entity_type, entity_id, metadata, created_at
     FROM audit_logs ${whereClause}
     ORDER BY created_at DESC
     LIMIT $${idx++} OFFSET $${idx++}`,
    [...params, limit, offset]
  );

  return { data: dataResult.rows, page, total };
}

module.exports = {
  listUsers,
  getUser,
  createUser,
  updateUser,
  deleteUser,
  getAuditLog,
};
