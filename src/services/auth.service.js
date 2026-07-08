// FILE: src/services/auth.service.js
const crypto = require('crypto');
const db = require('../config/db');
const env = require('../config/env');
const ApiError = require('../utils/apiError');
const { permissionsForRole } = require('../utils/permissions');
const {
  hashPin,
  comparePin,
  isWeakPin,
  generateTemporaryPin,
} = require('../utils/password');
const {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} = require('../utils/jwt');
const { recordAudit } = require('./audit.service');

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

async function login({ branch_id, user_id, pin, device_id }) {
  const userResult = await db.query(
    `SELECT id, branch_id, name, role, pin_hash, active, failed_pin_attempts, locked_until,
            temp_pin_hash, temp_pin_expires_at
     FROM users WHERE id = $1 AND branch_id = $2`,
    [user_id, branch_id]
  );
  const user = userResult.rows[0];

  if (!user) {
    throw ApiError.unauthorized('Invalid credentials', 'invalid_credentials');
  }

  if (!user.active) {
    throw ApiError.forbidden('User account is deactivated', 'user_deactivated');
  }

  if (user.locked_until && new Date(user.locked_until) > new Date()) {
    throw ApiError.locked(
      `Account locked until ${new Date(user.locked_until).toISOString()}`,
      'account_locked'
    );
  }

  // Accept either the permanent PIN or a still-valid temporary PIN issued via pin/reset.
  let pinValid = await comparePin(pin, user.pin_hash);
  let usedTempPin = false;
  if (!pinValid && user.temp_pin_hash && user.temp_pin_expires_at &&
      new Date(user.temp_pin_expires_at) > new Date()) {
    pinValid = await comparePin(pin, user.temp_pin_hash);
    usedTempPin = pinValid;
  }

  if (!pinValid) {
    const attempts = user.failed_pin_attempts + 1;
    if (attempts >= env.LOGIN_MAX_FAILED_ATTEMPTS) {
      const lockUntil = new Date(Date.now() + env.LOGIN_LOCKOUT_MINUTES * 60000);
      await db.query(
        'UPDATE users SET failed_pin_attempts = $1, locked_until = $2, updated_at = now() WHERE id = $3',
        [attempts, lockUntil, user.id]
      );
      throw ApiError.locked(
        `Account locked after ${attempts} failed attempts`,
        'account_locked'
      );
    }
    await db.query(
      'UPDATE users SET failed_pin_attempts = $1, updated_at = now() WHERE id = $2',
      [attempts, user.id]
    );
    throw ApiError.unauthorized('Invalid PIN', 'invalid_pin');
  }

  // Verify device belongs to the same branch and is active, if supplied.
  let deviceRow = null;
  if (device_id) {
    const deviceResult = await db.query(
      'SELECT id, branch_id, active FROM devices WHERE id = $1',
      [device_id]
    );
    deviceRow = deviceResult.rows[0];
    if (!deviceRow || deviceRow.branch_id !== branch_id) {
      throw ApiError.unauthorized('Unknown device for this branch', 'invalid_device');
    }
    if (!deviceRow.active) {
      throw ApiError.forbidden('Device has been revoked', 'device_revoked');
    }
  }

  // Successful login: reset lockout counters, clear any temp PIN, stamp last_login_at.
  await db.query(
    `UPDATE users
     SET failed_pin_attempts = 0, locked_until = NULL,
         temp_pin_hash = CASE WHEN $1 THEN NULL ELSE temp_pin_hash END,
         temp_pin_expires_at = CASE WHEN $1 THEN NULL ELSE temp_pin_expires_at END,
         last_login_at = now(), updated_at = now()
     WHERE id = $2`,
    [usedTempPin, user.id]
  );

  const accessToken = signAccessToken(user, device_id || null);
  const { token: refreshToken, jti } = signRefreshToken(user, device_id || null);

  await db.query(
    `INSERT INTO refresh_tokens (id, user_id, device_id, expires_at)
     VALUES ($1, $2, $3, now() + ($4 || ' seconds')::interval)`,
    [jti, user.id, device_id || null, env.JWT_REFRESH_EXPIRES_IN]
  );

  if (device_id) {
    await db.query('UPDATE devices SET last_seen_at = now() WHERE id = $1', [device_id]);
  }

  await recordAudit({
    performedBy: user.id,
    action: 'login',
    entityType: 'user',
    entityId: user.id,
    metadata: { device_id: device_id || null, used_temp_pin: usedTempPin },
  });

  return {
    access_token: accessToken,
    refresh_token: refreshToken,
    expires_in: env.JWT_ACCESS_EXPIRES_IN,
    user: {
      id: user.id,
      name: user.name,
      role: user.role,
      branch_id: user.branch_id,
    },
  };
}

async function refresh({ refresh_token }) {
  let payload;
  try {
    payload = verifyRefreshToken(refresh_token);
  } catch (err) {
    throw ApiError.unauthorized('Invalid or expired refresh token', 'invalid_refresh_token');
  }

  if (payload.type !== 'refresh') {
    throw ApiError.unauthorized('Invalid token type', 'invalid_refresh_token');
  }

  const tokenResult = await db.query(
    'SELECT id, user_id, device_id, expires_at, revoked FROM refresh_tokens WHERE id = $1',
    [payload.jti]
  );
  const tokenRow = tokenResult.rows[0];

  if (!tokenRow || tokenRow.revoked || new Date(tokenRow.expires_at) < new Date()) {
    throw ApiError.unauthorized('Invalid or expired refresh token', 'invalid_refresh_token');
  }

  if (tokenRow.device_id) {
    const deviceResult = await db.query('SELECT active FROM devices WHERE id = $1', [
      tokenRow.device_id,
    ]);
    const device = deviceResult.rows[0];
    if (!device || !device.active) {
      throw ApiError.forbidden('Device has been revoked', 'device_revoked');
    }
  }

  const userResult = await db.query(
    'SELECT id, branch_id, role, active FROM users WHERE id = $1',
    [tokenRow.user_id]
  );
  const user = userResult.rows[0];
  if (!user || !user.active) {
    throw ApiError.unauthorized('User no longer active', 'user_inactive');
  }

  const accessToken = signAccessToken(user, tokenRow.device_id);

  return {
    access_token: accessToken,
    expires_in: env.JWT_ACCESS_EXPIRES_IN,
  };
}

async function logout({ refresh_token }) {
  let payload;
  try {
    payload = verifyRefreshToken(refresh_token);
  } catch (err) {
    throw ApiError.unauthorized('Invalid refresh token', 'invalid_refresh_token');
  }

  const tokenResult = await db.query(
    'SELECT id, revoked FROM refresh_tokens WHERE id = $1',
    [payload.jti]
  );
  const tokenRow = tokenResult.rows[0];

  if (!tokenRow) {
    throw ApiError.notFound('Token already invalidated', 'token_not_found');
  }
  if (tokenRow.revoked) {
    throw ApiError.notFound('Token already invalidated', 'token_not_found');
  }

  await db.query(
    'UPDATE refresh_tokens SET revoked = true, revoked_at = now() WHERE id = $1',
    [tokenRow.id]
  );

  return { success: true };
}

async function me(authUser) {
  const result = await db.query(
    'SELECT id, name, role, branch_id, active FROM users WHERE id = $1',
    [authUser.id]
  );
  const user = result.rows[0];
  if (!user) {
    throw ApiError.notFound('User deleted since token issued', 'user_not_found');
  }
  return {
    id: user.id,
    name: user.name,
    role: user.role,
    branch_id: user.branch_id,
    permissions: permissionsForRole(user.role),
  };
}

async function changePin(authUser, { current_pin, new_pin }) {
  if (isWeakPin(new_pin)) {
    throw ApiError.badRequest(
      'New PIN must be 4-6 digits and not a simple sequence or repeated digit',
      'new_pin',
      'weak_pin'
    );
  }

  const result = await db.query('SELECT pin_hash FROM users WHERE id = $1', [authUser.id]);
  const user = result.rows[0];
  if (!user) {
    throw ApiError.notFound('User not found', 'user_not_found');
  }

  const valid = await comparePin(current_pin, user.pin_hash);
  if (!valid) {
    throw ApiError.unauthorized('Current PIN is incorrect', 'invalid_current_pin');
  }

  const newHash = await hashPin(new_pin);
  await db.query(
    'UPDATE users SET pin_hash = $1, updated_at = now() WHERE id = $2',
    [newHash, authUser.id]
  );

  await recordAudit({
    performedBy: authUser.id,
    action: 'pin_change',
    entityType: 'user',
    entityId: authUser.id,
  });

  return { success: true };
}

async function resetPin(authUser, { user_id }) {
  if (!['manager', 'owner'].includes(authUser.role)) {
    throw ApiError.forbidden('Only manager or owner can reset a PIN', 'insufficient_role');
  }

  const result = await db.query(
    'SELECT id, branch_id FROM users WHERE id = $1',
    [user_id]
  );
  const targetUser = result.rows[0];
  if (!targetUser) {
    throw ApiError.notFound('User not found', 'user_not_found');
  }
  if (targetUser.branch_id !== authUser.branch_id && authUser.role !== 'owner') {
    throw ApiError.forbidden('No cross-branch access', 'cross_branch_denied');
  }

  const tempPin = generateTemporaryPin();
  const tempHash = await hashPin(tempPin);

  await db.query(
    `UPDATE users
     SET temp_pin_hash = $1, temp_pin_expires_at = now() + ($2 || ' seconds')::interval,
         failed_pin_attempts = 0, locked_until = NULL, updated_at = now()
     WHERE id = $3`,
    [tempHash, env.TEMP_PIN_EXPIRES_IN, user_id]
  );

  await recordAudit({
    performedBy: authUser.id,
    action: 'override',
    entityType: 'user',
    entityId: user_id,
    metadata: { reason: 'pin_reset' },
  });

  return {
    temporary_pin: tempPin,
    expires_in: env.TEMP_PIN_EXPIRES_IN,
  };
}

async function registerDevice({ branch_id, device_name, platform }) {
  const branchResult = await db.query('SELECT id FROM branches WHERE id = $1', [branch_id]);
  if (!branchResult.rows[0]) {
    throw ApiError.badRequest('branch_id does not exist', 'branch_id', 'invalid_branch');
  }

  const existing = await db.query(
    'SELECT id FROM devices WHERE branch_id = $1 AND device_name = $2',
    [branch_id, device_name]
  );
  if (existing.rows[0]) {
    throw ApiError.conflict('Device already registered', 'device_already_registered');
  }

  const deviceToken = crypto.randomBytes(32).toString('hex');
  const deviceTokenHash = hashToken(deviceToken);

  const result = await db.query(
    `INSERT INTO devices (branch_id, device_name, platform, device_token_hash, last_seen_at)
     VALUES ($1, $2, $3, $4, now())
     RETURNING id`,
    [branch_id, device_name, platform, deviceTokenHash]
  );

  return {
    device_id: result.rows[0].id,
    device_token: deviceToken,
  };
}

module.exports = {
  login,
  refresh,
  logout,
  me,
  changePin,
  resetPin,
  registerDevice,
};
