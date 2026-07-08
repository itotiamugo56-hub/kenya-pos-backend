// FILE: src/utils/permissions.js

// Central, server-side role -> permissions map. Adding a permission or a role
// here never requires a client release — the client only ever reads the
// resulting array from /auth/me and /auth/login.
const ROLE_PERMISSIONS = {
  cashier: ['sale:create', 'sale:read', 'till:open', 'till:close'],
  stock_clerk: [
    'sale:read',
    'product:create',
    'product:update',
    'stock:writeoff',
    'stock:receive',
    'stocktake:count',
  ],
  manager: [
    'sale:create',
    'sale:read',
    'sale:void',
    'till:open',
    'till:close',
    'product:create',
    'product:update',
    'product:delete',
    'stock:writeoff',
    'stock:writeoff:approve',
    'stock:receive',
    'stocktake:start',
    'stocktake:count',
    'stocktake:complete',
    'user:read',
    'user:pin_reset',
    'kra:retry',
    'report:read',
  ],
  owner: [
    'sale:create',
    'sale:read',
    'sale:void',
    'till:open',
    'till:close',
    'product:create',
    'product:update',
    'product:delete',
    'stock:writeoff',
    'stock:writeoff:approve',
    'stock:receive',
    'stocktake:start',
    'stocktake:count',
    'stocktake:complete',
    'user:create',
    'user:update',
    'user:delete',
    'user:read',
    'user:pin_reset',
    'branch:create',
    'branch:update',
    'device:revoke',
    'kra:retry',
    'report:read',
  ],
};

function permissionsForRole(role) {
  return ROLE_PERMISSIONS[role] || [];
}

module.exports = { ROLE_PERMISSIONS, permissionsForRole };
