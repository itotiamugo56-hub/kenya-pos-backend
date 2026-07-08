-- FILE: migrations/002_users.sql
-- Milestone 2: User Management foundation additions

-- Enforce "dup name" as a 400-level app rule (spec: POST /users -> 400 dup name),
-- backed by a real DB constraint as a race-safety net. The app layer checks first
-- and returns 400; this constraint exists only to guarantee correctness under
-- concurrent requests, and the error handler translates a hit on this exact
-- constraint back into a 400 (see errorHandler.js).
ALTER TABLE users
    ADD CONSTRAINT users_branch_name_unique UNIQUE (branch_id, name);

CREATE INDEX IF NOT EXISTS idx_users_branch_role ON users(branch_id, role);

CREATE TABLE IF NOT EXISTS audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    performed_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id UUID,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_performed_by ON audit_logs(performed_by, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id);
