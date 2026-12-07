ALTER TABLE ticket ADD COLUMN IF NOT EXISTS sla_due_at TIMESTAMP WITHOUT TIME ZONE;
ALTER TABLE ticket ADD COLUMN IF NOT EXISTS sla_breached_at TIMESTAMP WITHOUT TIME ZONE;

-- Backfill sla_due_at
UPDATE ticket
SET sla_due_at = COALESCE(resolution_sla_due, response_sla_due)
WHERE sla_due_at IS NULL AND COALESCE(resolution_sla_due, response_sla_due) IS NOT NULL;

-- Backfill sla_breached_at for historical records that breached
UPDATE ticket
SET sla_breached_at = COALESCE(resolution_sla_due, response_sla_due)
WHERE sla_breached_at IS NULL 
  AND (
    resolution_breached = TRUE 
    OR response_breached = TRUE 
    OR (resolved_at IS NOT NULL AND resolution_sla_due IS NOT NULL AND resolved_at > resolution_sla_due)
    OR (status NOT IN ('Resolved', 'Closed', 'Cancelled') AND resolution_sla_due IS NOT NULL AND resolution_sla_due <= NOW())
  );

CREATE INDEX IF NOT EXISTS ix_ticket_sla_due_at ON ticket (sla_due_at);
CREATE INDEX IF NOT EXISTS ix_ticket_sla_breached_at ON ticket (sla_breached_at);

