-- Enterprise ITSM 100K+ Incident Scaling Migration: Composite & Partial Indexes
-- Ensures high-throughput, low-latency lookups under heavy concurrency

-- 1. Tenant + Status + Deleted (Essential for all incident listing and filter combinations)
CREATE INDEX IF NOT EXISTS ix_ticket_msp_status_del 
ON ticket (msp_id, status, is_deleted);

-- 2. Tenant + Deleted + CreatedAt DESC (Powers high-concurrency pagination ordered by time)
CREATE INDEX IF NOT EXISTS ix_ticket_msp_created_del 
ON ticket (msp_id, is_deleted, created_at DESC);

-- 3. Customer + Status + Deleted (Powers tenant customer portal incident views)
CREATE INDEX IF NOT EXISTS ix_ticket_cust_status_del 
ON ticket (customer_id, status, is_deleted);

-- 4. Customer + Deleted + CreatedAt DESC (Customer portal pagination)
CREATE INDEX IF NOT EXISTS ix_ticket_cust_created_del 
ON ticket (customer_id, is_deleted, created_at DESC);

-- 5. Queue / Assignment Group + Status + Deleted (Powers Available Queue & Group views)
CREATE INDEX IF NOT EXISTS ix_ticket_group_status_del 
ON ticket (assignment_group_id, status, is_deleted);

-- 6. Assigned Agent + Status + Deleted (Powers 'My Incidents' filtered views)
CREATE INDEX IF NOT EXISTS ix_ticket_assigned_status_del 
ON ticket (assigned_to_id, status, is_deleted);

-- 7. Tenant + Type + Deleted (Fast counting of Incidents vs Service Requests)
CREATE INDEX IF NOT EXISTS ix_ticket_msp_type_del 
ON ticket (msp_id, ticket_type, is_deleted);

-- 8. Partial Index for NMT Alert Deduplication & Lookups (Extreme speed at 500 alerts/sec)
CREATE INDEX IF NOT EXISTS ix_ticket_nmt_alert_id_partial 
ON ticket (nmt_alert_id) 
WHERE nmt_alert_id IS NOT NULL;

-- 9. Partial Index for Active Escalations & SLA Breaches (Excludes resolved/closed/cancelled)
CREATE INDEX IF NOT EXISTS ix_ticket_active_escalation 
ON ticket (msp_id, status, is_deleted) 
WHERE status NOT IN ('Resolved', 'Closed', 'Cancelled');
