-- Phase 3: Dynamic Integration Platform - Inbound HMAC Verification & OAuth2 Client Credentials
ALTER TABLE integrations ADD COLUMN IF NOT EXISTS hmac_config JSONB DEFAULT '{}'::jsonb;

ALTER TABLE integration_credentials ADD COLUMN IF NOT EXISTS client_id VARCHAR(64);

CREATE INDEX IF NOT EXISTS ix_integration_credentials_client_id ON integration_credentials (client_id);
