// FILE: src/services/audit.service.js
const db = require('../config/db');

/**
 * Records one audit event. `metadata` is freeform JSON per the spec so new
 * event shapes never require a schema change.
 */
async function recordAudit({ performedBy, action, entityType, entityId = null, metadata = {} }) {
  await db.query(
    `INSERT INTO audit_logs (performed_by, action, entity_type, entity_id, metadata)
     VALUES ($1, $2, $3, $4, $5)`,
    [performedBy, action, entityType, entityId, JSON.stringify(metadata)]
  );
}

module.exports = { recordAudit };
