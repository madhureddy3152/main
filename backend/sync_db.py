from app.db.base import Base
from app.db.session import engine, SessionLocal
from sqlalchemy import inspect, text

def sync_schema():
    # 1. Create missing tables
    Base.metadata.create_all(bind=engine)

    # 2. Add missing columns to existing tables
    inspector = inspect(engine)
    with engine.connect() as conn:
        for table_name, table in Base.metadata.tables.items():
            if inspector.has_table(table_name):
                db_cols = {c['name'] for c in inspector.get_columns(table_name)}
                for col in table.columns:
                    if col.name not in db_cols:
                        col_type = col.type.compile(engine.dialect)
                        print(f"Adding missing column '{col.name}' ({col_type}) to table '{table_name}'")
                        alter_query = f'ALTER TABLE "{table_name}" ADD COLUMN "{col.name}" {col_type} NULL;'
                        conn.execute(text(alter_query))
        conn.commit()
    
    # 2b. Drop legacy global unique constraints on support_levels and incident_form_field to enable multi-tenancy
    try:
        with engine.connect() as conn:
            conn.execute(text("DROP INDEX IF EXISTS ix_support_levels_level_code;"))
            conn.execute(text("DROP INDEX IF EXISTS ix_support_levels_level_name;"))
            conn.execute(text("ALTER TABLE support_levels DROP CONSTRAINT IF EXISTS support_levels_level_code_key;"))
            conn.execute(text("ALTER TABLE support_levels DROP CONSTRAINT IF EXISTS support_levels_level_name_key;"))
            conn.execute(text("ALTER TABLE incident_form_field DROP CONSTRAINT IF EXISTS incident_form_field_field_name_key;"))
            conn.execute(text("DROP INDEX IF EXISTS ix_incident_form_field_field_name;"))
            conn.execute(text("ALTER TABLE incident_reported_for_option DROP CONSTRAINT IF EXISTS incident_reported_for_option_option_key_key;"))
            conn.execute(text("DROP INDEX IF EXISTS ix_incident_reported_for_option_option_key;"))
            # Upgrade criteria columns to TEXT to avoid length overflows from multi-select
            conn.execute(text("ALTER TABLE assignment_routing_rule ALTER COLUMN category_name TYPE TEXT;"))
            conn.execute(text("ALTER TABLE assignment_routing_rule ALTER COLUMN subcategory_name TYPE TEXT;"))
            conn.execute(text("ALTER TABLE assignment_routing_rule ALTER COLUMN priority TYPE TEXT;"))
            conn.execute(text("ALTER TABLE assignment_routing_rule ALTER COLUMN customer_name TYPE TEXT;"))
            conn.execute(text("ALTER TABLE assignment_routing_rule ALTER COLUMN site_name TYPE TEXT;"))
            conn.execute(text("ALTER TABLE assignment_routing_rule ALTER COLUMN department TYPE TEXT;"))
            conn.execute(text("ALTER TABLE assignment_routing_rule ALTER COLUMN asset_type TYPE TEXT;"))
            conn.execute(text("ALTER TABLE assignment_routing_rule ALTER COLUMN business_service TYPE TEXT;"))
            conn.execute(text("ALTER TABLE assignment_routing_rule ALTER COLUMN impact TYPE TEXT;"))
            conn.execute(text("ALTER TABLE assignment_routing_rule ALTER COLUMN urgency TYPE TEXT;"))
            conn.execute(text("ALTER TABLE routing_rule_audit_log ADD COLUMN IF NOT EXISTS msp_id UUID NULL;"))
            conn.execute(text("ALTER TABLE routing_rule_audit_log ADD COLUMN IF NOT EXISTS customer_id UUID NULL;"))
            # Drop legacy NOT NULL constraints on optional fields
            conn.execute(text("ALTER TABLE support_levels ALTER COLUMN badge_color DROP NOT NULL;"))
            conn.execute(text("ALTER TABLE support_levels ALTER COLUMN display_order DROP NOT NULL;"))
            conn.execute(text("ALTER TABLE support_levels ALTER COLUMN is_active DROP NOT NULL;"))
            conn.execute(text("ALTER TABLE assignment_groups ALTER COLUMN owner_type DROP NOT NULL;"))
            conn.execute(text("ALTER TABLE assignment_groups ALTER COLUMN assignment_method DROP NOT NULL;"))
            conn.execute(text("ALTER TABLE assignment_groups ALTER COLUMN is_active DROP NOT NULL;"))
            conn.execute(text("ALTER TABLE assignment_groups ALTER COLUMN max_active_tickets DROP NOT NULL;"))
            conn.commit()
    except Exception as e:
        print(f"Legacy constraint drop warning: {e}")

    # 2b-2. Ensure SLA reopen_window_hours & auto_close_days support sub-hour/sub-day decimals (minutes mode)
    if engine.dialect.name == "postgresql":
        try:
            with engine.connect() as conn:
                conn.execute(text("ALTER TABLE sla ALTER COLUMN reopen_window_hours TYPE DOUBLE PRECISION USING reopen_window_hours::double precision;"))
                conn.execute(text("ALTER TABLE sla ALTER COLUMN auto_close_days TYPE DOUBLE PRECISION USING auto_close_days::double precision;"))
                conn.commit()
        except Exception as e:
            print(f"SLA float column migration warning: {e}")

    # 2c. Dynamic Multi-Tenant Data Deduplication for Routing Rules
    try:
        with engine.connect() as conn:
            # Delete any duplicate routing rules with identical rule_name, customer_id, target_assignment_group_id, msp_id
            conn.execute(text("""
                DELETE FROM assignment_routing_rule
                WHERE id IN (
                    SELECT id FROM (
                        SELECT id,
                               ROW_NUMBER() OVER (
                                   PARTITION BY rule_name, customer_id, target_assignment_group_id, msp_id, owner_type
                                   ORDER BY created_at ASC, id ASC
                               ) AS rnum
                        FROM assignment_routing_rule
                        WHERE is_deleted = false
                    ) t
                    WHERE t.rnum > 1
                );
            """))
            # Delete any duplicate incident_reported_for_option rows
            conn.execute(text("""
                DELETE FROM incident_reported_for_option
                WHERE id IN (
                    SELECT id FROM (
                        SELECT id,
                               ROW_NUMBER() OVER (
                                   PARTITION BY option_key, COALESCE(customer_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(msp_id, '00000000-0000-0000-0000-000000000000'::uuid)
                                   ORDER BY created_at ASC, id ASC
                               ) AS rnum
                        FROM incident_reported_for_option
                    ) t
                    WHERE t.rnum > 1
                );
            """))
            conn.commit()
    except Exception as e:
        print(f"Dynamic routing rule data repair warning: {e}")

    # 2c-2. Multi-Tenant Category Deduplication & Unique Constraints per Organization
    try:
        with engine.connect() as conn:
            conn.execute(text("""
                DELETE FROM categories
                WHERE id IN (
                    SELECT id FROM (
                        SELECT id,
                               ROW_NUMBER() OVER (
                                   PARTITION BY COALESCE(customer_id, '00000000-0000-0000-0000-000000000000'::uuid),
                                                COALESCE(msp_id, '00000000-0000-0000-0000-000000000000'::uuid),
                                                LOWER(TRIM(name))
                                   ORDER BY created_at ASC, id ASC
                               ) AS rnum
                        FROM categories
                    ) t
                    WHERE t.rnum > 1
                );
            """))
            conn.execute(text("""
                CREATE UNIQUE INDEX IF NOT EXISTS ix_categories_msp_name_unique
                ON categories (msp_id, LOWER(TRIM(name)))
                WHERE customer_id IS NULL;
            """))
            conn.execute(text("""
                CREATE UNIQUE INDEX IF NOT EXISTS ix_categories_customer_name_unique
                ON categories (customer_id, LOWER(TRIM(name)))
                WHERE customer_id IS NOT NULL;
            """))
            conn.commit()
    except Exception as e:
        print(f"Category tenant unique constraint sync warning: {e}")

    # 2e. Migrate ticket uniqueness constraint to tenant-scoped (msp_id, ticket_number)
    try:
        with engine.connect() as conn:
            conn.execute(text("DROP INDEX IF EXISTS ix_ticket_ticket_number;"))
            conn.execute(text("ALTER TABLE ticket DROP CONSTRAINT IF EXISTS ticket_ticket_number_key;"))
            conn.execute(text("ALTER TABLE ticket DROP CONSTRAINT IF EXISTS uq_ticket_ticket_number;"))
            conn.execute(text("""
                CREATE UNIQUE INDEX IF NOT EXISTS ix_ticket_msp_ticket_number 
                ON ticket (msp_id, ticket_number) 
                WHERE msp_id IS NOT NULL;
            """))
            conn.execute(text("CREATE INDEX IF NOT EXISTS ix_ticket_ticket_number ON ticket (ticket_number);"))
            conn.commit()
    except Exception as e:
        print(f"Ticket tenant unique constraint migration warning: {e}")

    # 2f. Ensure ticket.category is NOT NULL with default 'General IT'
    try:
        with engine.connect() as conn:
            conn.execute(text("UPDATE ticket SET category = 'General IT' WHERE category IS NULL OR category = '';"))
            conn.execute(text("ALTER TABLE ticket ALTER COLUMN category SET NOT NULL;"))
            conn.execute(text("ALTER TABLE ticket ALTER COLUMN category SET DEFAULT 'General IT';"))
            conn.commit()
    except Exception as e:
        print(f"Ticket category NOT NULL constraint sync warning: {e}")

    # 2f-2. Normalize any legacy customer domains missing TLD (.com)
    try:
        with engine.connect() as conn:
            conn.execute(text("UPDATE customer SET domain = CONCAT(domain, '.com') WHERE domain IS NOT NULL AND domain != '' AND domain NOT LIKE '%.%';"))
            conn.commit()
    except Exception as e:
        print(f"Customer domain normalization warning: {e}")

    # 2g. Enterprise 100K+ Scaling Composite Indexes
    try:
        with engine.connect() as conn:
            # 1. Tenant + Status + Deleted (Listing & Status Filtering)
            conn.execute(text("""
                CREATE INDEX IF NOT EXISTS ix_ticket_msp_status_del 
                ON ticket (msp_id, status, is_deleted);
            """))
            # 2. Tenant + Deleted + CreatedAt DESC (Pagination & Chronological Sort)
            conn.execute(text("""
                CREATE INDEX IF NOT EXISTS ix_ticket_msp_created_del 
                ON ticket (msp_id, is_deleted, created_at DESC);
            """))
            # 3. Customer + Status + Deleted (Customer Portal Filtering)
            conn.execute(text("""
                CREATE INDEX IF NOT EXISTS ix_ticket_cust_status_del 
                ON ticket (customer_id, status, is_deleted);
            """))
            # 4. Customer + Deleted + CreatedAt DESC (Customer Portal Pagination)
            conn.execute(text("""
                CREATE INDEX IF NOT EXISTS ix_ticket_cust_created_del 
                ON ticket (customer_id, is_deleted, created_at DESC);
            """))
            # 5. Queue / Assignment Group + Status + Deleted (Queue Routing & Available Queue)
            conn.execute(text("""
                CREATE INDEX IF NOT EXISTS ix_ticket_group_status_del 
                ON ticket (assignment_group_id, status, is_deleted);
            """))
            # 6. Assigned Agent + Status + Deleted (My Assigned Incidents)
            conn.execute(text("""
                CREATE INDEX IF NOT EXISTS ix_ticket_assigned_status_del 
                ON ticket (assigned_to_id, status, is_deleted);
            """))
            # 7. Tenant + Type + Deleted (Incident vs Service Request Counts)
            conn.execute(text("""
                CREATE INDEX IF NOT EXISTS ix_ticket_msp_type_del 
                ON ticket (msp_id, ticket_type, is_deleted);
            """))
            # 9. Partial Index for Active Incident Escalations / Breaches
            conn.execute(text("""
                CREATE INDEX IF NOT EXISTS ix_ticket_active_escalation 
                ON ticket (msp_id, status, is_deleted) 
                WHERE status NOT IN ('Resolved', 'Closed', 'Cancelled');
            """))
            conn.commit()
            print("Enterprise 100K+ scaling composite indexes created/verified successfully.")
    except Exception as e:
        print(f"Scaling composite indexes warning: {e}")

    print("Database schema sync completed successfully.")
    
    # 3. Data Repair & Multi-Tenant Audit
    audit_and_repair_tenant_data()

def audit_and_repair_tenant_data():
    db = SessionLocal()
    try:
        # Get or verify default MSP
        msp_res = db.execute(text("SELECT id FROM msp LIMIT 1;")).fetchone()
        default_msp_id = str(msp_res[0]) if msp_res else None

        if not default_msp_id:
            from app.core.config import settings
            db.execute(
                text("""
                    INSERT INTO msp (id, name, code, domain, is_active, created_at, updated_at)
                    VALUES (gen_random_uuid(), :name, :code, :domain, true, NOW(), NOW());
                """),
                {"name": settings.MSP_NAME, "code": settings.MSP_CODE, "domain": settings.MSP_DOMAIN}
            )
            db.commit()
            msp_res = db.execute(text("SELECT id FROM msp LIMIT 1;")).fetchone()
            default_msp_id = str(msp_res[0]) if msp_res else None

        if default_msp_id:
            # Backfill customer.msp_id
            db.execute(text(f"UPDATE customer SET msp_id = '{default_msp_id}' WHERE msp_id IS NULL;"))
            
            # List of tables with msp_id / customer_id columns to audit & backfill
            tenant_tables = [
                "users", "assignment_groups", "group_member", "group_manager",
                "category", "subcategory", "support_level", "assignment_routing_rule",
                "sla", "contract", "sla_contract", "escalation_rule", "ticket",
                "ticket_work_notes", "customer_comments", "ticket_timeline",
                "ticket_attachment", "in_app_notification", "knowledge_article",
                "admin_system_configs",
                "incident_form_field", "incident_conditional_rule",
                "incident_priority_matrix", "incident_reported_for_option"
            ]

            inspector = inspect(engine)
            for tbl in tenant_tables:
                if inspector.has_table(tbl):
                    db_cols = {c['name'] for c in inspector.get_columns(tbl)}
                    if "msp_id" in db_cols:
                        # 1. Backfill msp_id from customer if customer_id exists
                        if "customer_id" in db_cols:
                            db.execute(text(f"""
                                UPDATE "{tbl}" t
                                SET msp_id = c.msp_id
                                FROM customer c
                                WHERE t.customer_id = c.id AND t.msp_id IS NULL;
                            """))
                        # 2. Backfill remaining empty msp_id with default MSP ID
                        db.execute(text(f"""
                            UPDATE "{tbl}"
                            SET msp_id = '{default_msp_id}'
                            WHERE msp_id IS NULL;
                        """))
            db.commit()

            # 2e. Integration Correlation & Audit Columns
            try:
                with engine.connect() as conn:
                    conn.execute(text("ALTER TABLE integration_event_logs ADD COLUMN IF NOT EXISTS external_event_id VARCHAR(255) NULL;"))
                    conn.execute(text("ALTER TABLE integration_event_logs ADD COLUMN IF NOT EXISTS correlation_id VARCHAR(255) NULL;"))
                    conn.execute(text("ALTER TABLE integration_event_logs ADD COLUMN IF NOT EXISTS application_name VARCHAR(255) NULL;"))
                    conn.execute(text("ALTER TABLE integration_event_logs ADD COLUMN IF NOT EXISTS processed_at TIMESTAMP NULL;"))
                    conn.execute(text("ALTER TABLE webhook_delivery_logs ADD COLUMN IF NOT EXISTS incident_id UUID NULL;"))
                    conn.execute(text("ALTER TABLE webhook_delivery_logs ADD COLUMN IF NOT EXISTS integration_id UUID NULL;"))
                    conn.execute(text("ALTER TABLE webhook_delivery_logs ADD COLUMN IF NOT EXISTS correlation_id VARCHAR(255) NULL;"))
                    conn.execute(text("ALTER TABLE webhook_delivery_logs ADD COLUMN IF NOT EXISTS external_event_id VARCHAR(255) NULL;"))
                    conn.execute(text("ALTER TABLE webhook_delivery_logs ADD COLUMN IF NOT EXISTS application_name VARCHAR(255) NULL;"))
                    conn.execute(text("ALTER TABLE ticket ADD COLUMN IF NOT EXISTS correlation_id VARCHAR(255) NULL;"))
                    conn.execute(text("ALTER TABLE integration_correlations ADD COLUMN IF NOT EXISTS external_app_id VARCHAR(255) NULL;"))
                    conn.execute(text("ALTER TABLE integration_correlations ADD COLUMN IF NOT EXISTS inbound_event_id UUID NULL;"))
                    conn.commit()
            except Exception as e:
                print(f"Integration correlation columns sync warning: {e}")

            # 3b. Backfill incident_counters for all existing MSPs based on current MAX ticket numbers
            try:
                msp_rows = db.execute(text("SELECT id, name FROM msp;")).fetchall()
                for msp_row in msp_rows:
                    m_id = str(msp_row[0])
                    for t_type, prefix in [("incident", "INC"), ("service_request", "SR")]:
                        max_ticket = db.execute(text(f"""
                            SELECT MAX(
                                NULLIF(
                                    regexp_replace(ticket_number, '^{prefix}0*', ''),
                                    ''
                                )::integer
                            )
                            FROM ticket
                            WHERE msp_id = '{m_id}' AND ticket_number ~ '^{prefix}[0-9]+$' AND is_deleted = false;
                        """)).scalar()
                        
                        initial_last_num = 0
                        if max_ticket is not None:
                            initial_last_num = max_ticket

                        db.execute(text(f"""
                            INSERT INTO incident_counters (id, msp_id, ticket_type, last_number, created_at, updated_at)
                            VALUES (gen_random_uuid(), '{m_id}', '{t_type}', {initial_last_num}, NOW(), NOW())
                            ON CONFLICT (msp_id, ticket_type)
                            DO UPDATE SET last_number = EXCLUDED.last_number, updated_at = NOW();
                        """))
                db.commit()
                print("Incident counters initialized/backfilled successfully.")
            except Exception as e:
                print(f"Incident counters backfill warning: {e}")
                db.rollback()

            print("Multi-tenant database audit and data backfill completed successfully.")
    except Exception as e:
        print(f"Data audit warning: {e}")
        db.rollback()
    finally:
        db.close()

if __name__ == "__main__":
    sync_schema()
