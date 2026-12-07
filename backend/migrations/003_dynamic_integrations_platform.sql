-- 003_dynamic_integrations_platform.sql
-- Dynamic Application-Agnostic Integration Platform Migration

-- 1. Create integrations table
CREATE TABLE IF NOT EXISTS integrations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
    updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
    created_by UUID NULL,
    updated_by UUID NULL,
    is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
    deleted_at TIMESTAMP WITHOUT TIME ZONE NULL,
    msp_id UUID NULL REFERENCES msp(id) ON DELETE SET NULL,
    customer_id UUID NULL REFERENCES customer(id) ON DELETE SET NULL,
    organization_id UUID NULL REFERENCES organization(id) ON DELETE SET NULL,

    name VARCHAR(255) NOT NULL,
    integration_type VARCHAR(100) NOT NULL DEFAULT 'custom',
    status VARCHAR(50) NOT NULL DEFAULT 'active',
    description TEXT NULL,
    owner VARCHAR(255) NULL,

    default_assignment_group_id UUID NULL REFERENCES assignment_groups(id) ON DELETE SET NULL,
    default_category VARCHAR(100) NULL,
    default_subcategory VARCHAR(100) NULL,
    default_ticket_type VARCHAR(50) NOT NULL DEFAULT 'incident',
    default_priority VARCHAR(50) NULL,
    default_impact VARCHAR(50) NULL,
    default_urgency VARCHAR(50) NULL,
    source_name VARCHAR(100) NULL,

    scopes JSONB NOT NULL DEFAULT '["incidents:create", "incidents:read"]'::jsonb,
    mapping_config JSONB NOT NULL DEFAULT '{}'::jsonb,
    dedupe_config JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS ix_integrations_name ON integrations(name);
CREATE INDEX IF NOT EXISTS ix_integrations_type ON integrations(integration_type);
CREATE INDEX IF NOT EXISTS ix_integrations_status ON integrations(status);
CREATE INDEX IF NOT EXISTS ix_integrations_msp_id ON integrations(msp_id);
CREATE INDEX IF NOT EXISTS ix_integrations_customer_id ON integrations(customer_id);

-- 2. Create integration_credentials table
CREATE TABLE IF NOT EXISTS integration_credentials (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
    updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
    created_by UUID NULL,
    updated_by UUID NULL,
    is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
    deleted_at TIMESTAMP WITHOUT TIME ZONE NULL,
    msp_id UUID NULL REFERENCES msp(id) ON DELETE SET NULL,
    customer_id UUID NULL REFERENCES customer(id) ON DELETE SET NULL,
    organization_id UUID NULL REFERENCES organization(id) ON DELETE SET NULL,

    integration_id UUID NOT NULL REFERENCES integrations(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    key_prefix VARCHAR(32) NOT NULL,
    hashed_secret VARCHAR(255) NOT NULL,
    scopes JSONB NOT NULL DEFAULT '["incidents:create"]'::jsonb,
    rate_limit_per_minute INT NOT NULL DEFAULT 120,
    expires_at TIMESTAMP WITHOUT TIME ZONE NULL,
    is_revoked BOOLEAN NOT NULL DEFAULT FALSE,
    revoked_at TIMESTAMP WITHOUT TIME ZONE NULL,
    last_used_at TIMESTAMP WITHOUT TIME ZONE NULL
);

CREATE INDEX IF NOT EXISTS ix_int_cred_integration_id ON integration_credentials(integration_id);
CREATE INDEX IF NOT EXISTS ix_int_cred_prefix_revoked ON integration_credentials(key_prefix, is_revoked);

-- 3. Create integration_event_logs table
CREATE TABLE IF NOT EXISTS integration_event_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
    updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
    created_by UUID NULL,
    updated_by UUID NULL,
    is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
    deleted_at TIMESTAMP WITHOUT TIME ZONE NULL,
    msp_id UUID NULL REFERENCES msp(id) ON DELETE SET NULL,
    customer_id UUID NULL REFERENCES customer(id) ON DELETE SET NULL,
    organization_id UUID NULL REFERENCES organization(id) ON DELETE SET NULL,

    integration_id UUID NULL REFERENCES integrations(id) ON DELETE SET NULL,
    credential_id UUID NULL REFERENCES integration_credentials(id) ON DELETE SET NULL,
    endpoint VARCHAR(255) NULL,
    method VARCHAR(10) NULL DEFAULT 'POST',
    client_ip VARCHAR(64) NULL,
    redacted_headers JSONB NULL,
    raw_payload JSONB NULL,
    mapped_result JSONB NULL,
    status VARCHAR(50) NOT NULL,
    error_message TEXT NULL,
    incident_id UUID NULL REFERENCES ticket(id) ON DELETE SET NULL,
    incident_number VARCHAR(50) NULL,
    idempotency_key VARCHAR(255) NULL,
    duration_ms FLOAT NOT NULL DEFAULT 0.0
);

-- Drop any legacy NOT NULL constraints if table pre-existed
ALTER TABLE integration_event_logs ALTER COLUMN source_system DROP NOT NULL;
ALTER TABLE integration_event_logs ALTER COLUMN external_id DROP NOT NULL;
ALTER TABLE integration_event_logs ALTER COLUMN event_type DROP NOT NULL;
ALTER TABLE integration_event_logs ALTER COLUMN is_active_alert DROP NOT NULL;
ALTER TABLE integration_event_logs ALTER COLUMN is_active_alert SET DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS ix_int_log_int_status ON integration_event_logs(integration_id, status, created_at);
CREATE INDEX IF NOT EXISTS ix_int_log_idempotency ON integration_event_logs(integration_id, idempotency_key);
CREATE INDEX IF NOT EXISTS ix_int_log_incident_id ON integration_event_logs(incident_id);

-- 4. Alter ticket table for generic integration tracking
ALTER TABLE ticket ADD COLUMN IF NOT EXISTS integration_id UUID NULL REFERENCES integrations(id) ON DELETE SET NULL;
ALTER TABLE ticket ADD COLUMN IF NOT EXISTS external_reference_id VARCHAR NULL;
ALTER TABLE ticket ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR NULL;

CREATE INDEX IF NOT EXISTS ix_ticket_integration_id ON ticket(integration_id);
CREATE INDEX IF NOT EXISTS ix_ticket_external_reference_id ON ticket(external_reference_id);
CREATE INDEX IF NOT EXISTS ix_ticket_idempotency_key ON ticket(idempotency_key);
