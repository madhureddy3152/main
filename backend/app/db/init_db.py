import os
import json
import app.db.base
from app.db.session import SessionLocal, engine
from app.db.base_class import Base
from app.models.user import User
from app.models.organization import Organization
from app.models.assignment_group import AssignmentGroup, GroupMember
from app.models.support_level import SupportLevel
from app.core.security import get_password_hash

from sqlalchemy import text

def init_db():
    """
    Initializes the database on startup.
    Ensures that default system assignment groups, default support levels, and the single MSP Admin
    account exist. Credentials are read from environment variables.
    """
    # Ensure all tables exist and all missing columns are added automatically
    from sync_db import sync_schema
    sync_schema()
    
    db = SessionLocal()
    try:
        # ── Phase 1: MSP + Customer Slug Migrations ────────────────────────
        # Add slug, subdomain, status columns. Safe/idempotent: IF NOT EXISTS guards.
        db.execute(text("ALTER TABLE msp ADD COLUMN IF NOT EXISTS slug VARCHAR NULL;"))
        db.execute(text("ALTER TABLE msp ADD COLUMN IF NOT EXISTS subdomain VARCHAR NULL;"))
        db.execute(text("ALTER TABLE msp ADD COLUMN IF NOT EXISTS status VARCHAR NOT NULL DEFAULT 'active';"))
        db.execute(text("ALTER TABLE customer ADD COLUMN IF NOT EXISTS slug VARCHAR NULL;"))
        db.execute(text("ALTER TABLE customer ADD COLUMN IF NOT EXISTS status VARCHAR NOT NULL DEFAULT 'active';"))
        db.commit()

        # Auto-populate slugs from existing code (XEVYTE → xevyte) — only for records where slug IS NULL
        # This is safe: code is already unique; we derive slug = lower(code)
        db.execute(text("UPDATE msp SET slug = LOWER(code) WHERE slug IS NULL;"))
        db.execute(text("UPDATE msp SET subdomain = slug WHERE subdomain IS NULL;"))
        db.execute(text("UPDATE customer SET slug = LOWER(code) WHERE slug IS NULL;"))
        db.commit()

        # Add unique index on msp.slug (skip if already exists)
        db.execute(text("""
            DO $$ BEGIN
              CREATE UNIQUE INDEX IF NOT EXISTS ix_msp_slug ON msp (slug) WHERE slug IS NOT NULL;
            EXCEPTION WHEN others THEN NULL;
            END $$;
        """))
        db.execute(text("""
            DO $$ BEGIN
              CREATE UNIQUE INDEX IF NOT EXISTS ix_msp_subdomain ON msp (subdomain) WHERE subdomain IS NOT NULL;
            EXCEPTION WHEN others THEN NULL;
            END $$;
        """))
        db.execute(text("""
            DO $$ BEGIN
              CREATE UNIQUE INDEX IF NOT EXISTS ix_customer_msp_slug ON customer (msp_id, slug) WHERE slug IS NOT NULL;
            EXCEPTION WHEN others THEN NULL;
            END $$;
        """))
        db.execute(text("""
            DO $$ BEGIN
              CREATE UNIQUE INDEX IF NOT EXISTS ix_group_members_unique_active ON group_members (group_id, user_id) WHERE is_deleted = false;
            EXCEPTION WHEN others THEN NULL;
            END $$;
        """))
        db.execute(text("""
            DO $$ BEGIN
              CREATE UNIQUE INDEX IF NOT EXISTS ix_group_managers_unique_active ON group_managers (group_id, manager_id) WHERE is_deleted = false;
            EXCEPTION WHEN others THEN NULL;
            END $$;
        """))
        db.commit()


        # Auto-migrate columns for existing database tables

        db.execute(text("ALTER TABLE assignment_groups ADD COLUMN IF NOT EXISTS support_level_id UUID NULL;"))
        db.execute(text("ALTER TABLE admin_system_configs ADD COLUMN IF NOT EXISTS default_intake_group_id UUID NULL;"))
        db.execute(text("ALTER TABLE admin_system_configs ADD COLUMN IF NOT EXISTS default_assignment_strategy VARCHAR DEFAULT 'Group Queue';"))
        db.execute(text("ALTER TABLE admin_system_configs ADD COLUMN IF NOT EXISTS allow_manual_assignment BOOLEAN DEFAULT TRUE;"))
        db.execute(text("ALTER TABLE admin_system_configs ADD COLUMN IF NOT EXISTS allow_auto_claim BOOLEAN DEFAULT TRUE;"))
        db.execute(text("ALTER TABLE customer ADD COLUMN IF NOT EXISTS primary_group_id UUID NULL;"))
        db.execute(text("ALTER TABLE customer ADD COLUMN IF NOT EXISTS backup_group_id UUID NULL;"))
        db.execute(text("ALTER TABLE customer ADD COLUMN IF NOT EXISTS escalation_group_id UUID NULL;"))
        db.execute(text("ALTER TABLE customer ADD COLUMN IF NOT EXISTS assignment_strategy VARCHAR DEFAULT 'Manual Claim';"))
        db.execute(text("ALTER TABLE customer ADD COLUMN IF NOT EXISTS csm_id UUID NULL;"))
        db.execute(text("ALTER TABLE customer ADD COLUMN IF NOT EXISTS business_hours VARCHAR DEFAULT '24x7 Coverage';"))
        db.execute(text("ALTER TABLE customer ADD COLUMN IF NOT EXISTS sla_contract VARCHAR DEFAULT 'SLA 1 Target';"))
        db.execute(text("ALTER TABLE customer ADD COLUMN IF NOT EXISTS contract_tier VARCHAR DEFAULT 'Premium Support';"))
        db.execute(text("ALTER TABLE customer ADD COLUMN IF NOT EXISTS support_team_available BOOLEAN DEFAULT TRUE;"))
        db.execute(text("ALTER TABLE customer ADD COLUMN IF NOT EXISTS dedicated_engineer_ids TEXT NULL;"))
        # user: add user_type to explicitly segregate 'msp' internal staff from 'customer' employees
        db.execute(text("ALTER TABLE \"user\" ADD COLUMN IF NOT EXISTS user_type VARCHAR DEFAULT 'msp';"))
        db.execute(text("UPDATE \"user\" SET user_type = 'customer' WHERE customer_id IS NOT NULL OR role = 'customer_admin';"))
        db.execute(text("UPDATE \"user\" SET user_type = 'msp' WHERE user_type IS NULL OR user_type = '';"))
        # PostgreSQL trigger: when a customer is deleted in DB, automatically deactivate/soft-delete employees
        try:
            db.execute(text("""
                CREATE OR REPLACE FUNCTION trg_customer_before_delete_cleanup()
                RETURNS TRIGGER AS $$
                BEGIN
                    UPDATE "user"
                    SET is_active = FALSE,
                        is_deleted = TRUE,
                        activation_status = 'Disabled',
                        user_type = 'customer'
                    WHERE customer_id = OLD.id;
                    RETURN OLD;
                END;
                $$ LANGUAGE plpgsql;

                DROP TRIGGER IF EXISTS trg_customer_before_delete ON customer;
                CREATE TRIGGER trg_customer_before_delete
                BEFORE DELETE ON customer
                FOR EACH ROW
                EXECUTE FUNCTION trg_customer_before_delete_cleanup();
            """))
        except Exception:
            pass
        # admin_system_configs: add msp_id + customer_id for per-tenant config records
        db.execute(text("ALTER TABLE admin_system_configs ADD COLUMN IF NOT EXISTS msp_id UUID NULL;"))
        db.execute(text("ALTER TABLE admin_system_configs ADD COLUMN IF NOT EXISTS customer_id UUID NULL;"))
        db.execute(text("ALTER TABLE admin_system_configs ADD COLUMN IF NOT EXISTS internal_sla_id UUID NULL;"))
        db.execute(text("ALTER TABLE admin_system_configs ADD COLUMN IF NOT EXISTS internal_sla_tier VARCHAR NULL;"))
        db.execute(text("ALTER TABLE msp ADD COLUMN IF NOT EXISTS internal_sla_id UUID NULL;"))
        db.execute(text("ALTER TABLE msp ADD COLUMN IF NOT EXISTS internal_sla_tier VARCHAR NULL;"))
        db.execute(text("ALTER TABLE ticket ADD COLUMN IF NOT EXISTS sla_id UUID NULL;"))
        db.execute(text("ALTER TABLE sla ADD COLUMN IF NOT EXISTS business_days JSON NULL;"))
        db.execute(text("ALTER TABLE sla ADD COLUMN IF NOT EXISTS business_hours_start VARCHAR DEFAULT '09:00';"))
        db.execute(text("ALTER TABLE sla ADD COLUMN IF NOT EXISTS business_hours_end VARCHAR DEFAULT '18:00';"))
        db.execute(text("ALTER TABLE sla ADD COLUMN IF NOT EXISTS timezone VARCHAR DEFAULT 'IST (+5:30)';"))
        db.execute(text("ALTER TABLE sla ADD COLUMN IF NOT EXISTS reopen_window_unit VARCHAR DEFAULT 'days';"))
        if db.bind and db.bind.dialect.name == "postgresql":
            try:
                db.execute(text("ALTER TABLE sla ALTER COLUMN reopen_window_hours TYPE DOUBLE PRECISION USING reopen_window_hours::double precision;"))
                db.execute(text("ALTER TABLE sla ALTER COLUMN auto_close_days TYPE DOUBLE PRECISION USING auto_close_days::double precision;"))
            except Exception:
                db.rollback()
        db.execute(text("ALTER TABLE assignment_groups ADD COLUMN IF NOT EXISTS routing_method_updated_at TIMESTAMP NULL;"))
        db.execute(text("UPDATE assignment_groups SET routing_method_updated_at = updated_at WHERE routing_method_updated_at IS NULL;"))
        try:
            db.execute(text("ALTER TABLE support_levels ALTER COLUMN badge_color DROP NOT NULL;"))
            db.execute(text("ALTER TABLE support_levels ALTER COLUMN display_order DROP NOT NULL;"))
            db.execute(text("ALTER TABLE support_levels ALTER COLUMN is_active DROP NOT NULL;"))
            db.execute(text("ALTER TABLE assignment_groups ALTER COLUMN owner_type DROP NOT NULL;"))
            db.execute(text("ALTER TABLE assignment_groups ALTER COLUMN assignment_method DROP NOT NULL;"))
            db.execute(text("ALTER TABLE assignment_groups ALTER COLUMN is_active DROP NOT NULL;"))
            db.execute(text("ALTER TABLE assignment_groups ALTER COLUMN max_active_tickets DROP NOT NULL;"))
        except Exception:
            pass
        db.commit()
        # Auto-migrate columns for existing database tables
        db.execute(text("""
            CREATE TABLE IF NOT EXISTS assignment_routing_rule (
                id UUID PRIMARY KEY,
                rule_name VARCHAR(255) NOT NULL,
                priority_order INT NOT NULL DEFAULT 1,
                is_active BOOLEAN NOT NULL DEFAULT TRUE,
                category_name VARCHAR(255) NOT NULL DEFAULT '*',
                subcategory_name VARCHAR(255) NOT NULL DEFAULT '*',
                priority VARCHAR(100) NULL DEFAULT '*',
                impact VARCHAR(100) NULL DEFAULT '*',
                urgency VARCHAR(100) NULL DEFAULT '*',
                site_name VARCHAR(255) NULL DEFAULT '*',
                department VARCHAR(255) NULL DEFAULT '*',
                asset_type VARCHAR(255) NULL DEFAULT '*',
                business_service VARCHAR(255) NULL DEFAULT '*',
                is_vip_user BOOLEAN NULL,
                organization_id UUID NULL,
                target_assignment_group_id UUID NOT NULL,
                target_assignment_group_name VARCHAR(255) NOT NULL,
                enable_auto_assignment BOOLEAN NOT NULL DEFAULT TRUE,
                assignment_strategy VARCHAR(100) NOT NULL DEFAULT 'group_queue',
                created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
                updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
                created_by_id UUID NULL,
                created_by UUID NULL,
                updated_by UUID NULL,
                is_deleted BOOLEAN DEFAULT FALSE,
                deleted_at TIMESTAMP WITHOUT TIME ZONE NULL
            );
            CREATE TABLE IF NOT EXISTS routing_rule_audit_log (
                id UUID PRIMARY KEY,
                rule_id UUID NULL,
                rule_name VARCHAR(255) NOT NULL,
                action_type VARCHAR(50) NOT NULL,
                changed_by_id UUID NULL,
                changed_by_name VARCHAR(255) NOT NULL DEFAULT 'System Admin',
                changes_json TEXT NULL,
                timestamp TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
                created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
                updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
                created_by UUID NULL,
                updated_by UUID NULL,
                is_deleted BOOLEAN DEFAULT FALSE,
                deleted_at TIMESTAMP WITHOUT TIME ZONE NULL
            );
            ALTER TABLE assignment_routing_rule ADD COLUMN IF NOT EXISTS created_by UUID NULL;
            ALTER TABLE assignment_routing_rule ADD COLUMN IF NOT EXISTS created_by_id UUID NULL;
            ALTER TABLE assignment_routing_rule ADD COLUMN IF NOT EXISTS updated_by UUID NULL;
            ALTER TABLE assignment_routing_rule ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;
            ALTER TABLE assignment_routing_rule ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP WITHOUT TIME ZONE NULL;
            ALTER TABLE assignment_routing_rule ADD COLUMN IF NOT EXISTS target_groups_json TEXT NULL;
            ALTER TABLE routing_rule_audit_log ADD COLUMN IF NOT EXISTS created_by UUID NULL;
            ALTER TABLE routing_rule_audit_log ADD COLUMN IF NOT EXISTS created_by_id UUID NULL;
            ALTER TABLE routing_rule_audit_log ADD COLUMN IF NOT EXISTS updated_by UUID NULL;
            ALTER TABLE routing_rule_audit_log ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;
            ALTER TABLE routing_rule_audit_log ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP WITHOUT TIME ZONE NULL;
            ALTER TABLE routing_rule_audit_log ADD COLUMN IF NOT EXISTS msp_id UUID NULL;
            ALTER TABLE routing_rule_audit_log ADD COLUMN IF NOT EXISTS customer_id UUID NULL;
            ALTER TABLE assignment_routing_rule ALTER COLUMN category_name TYPE TEXT;
            ALTER TABLE assignment_routing_rule ALTER COLUMN subcategory_name TYPE TEXT;
            ALTER TABLE assignment_routing_rule ALTER COLUMN priority TYPE TEXT;
            ALTER TABLE assignment_routing_rule ALTER COLUMN customer_name TYPE TEXT;
            ALTER TABLE assignment_routing_rule ALTER COLUMN site_name TYPE TEXT;
            ALTER TABLE assignment_routing_rule ALTER COLUMN department TYPE TEXT;
            ALTER TABLE assignment_routing_rule ALTER COLUMN asset_type TYPE TEXT;
            ALTER TABLE assignment_routing_rule ALTER COLUMN business_service TYPE TEXT;
            ALTER TABLE assignment_routing_rule ALTER COLUMN impact TYPE TEXT;
            ALTER TABLE assignment_routing_rule ALTER COLUMN urgency TYPE TEXT;
        """))
        db.commit()

        db.execute(text("ALTER TABLE \"user\" ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN DEFAULT TRUE;"))
        db.execute(text("ALTER TABLE \"user\" ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMP WITHOUT TIME ZONE NULL;"))
        db.execute(text("ALTER TABLE \"user\" ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMP WITHOUT TIME ZONE NULL;"))
        db.execute(text("ALTER TABLE \"user\" ADD COLUMN IF NOT EXISTS notifications_enabled BOOLEAN DEFAULT TRUE;"))
        db.execute(text("ALTER TABLE \"user\" ADD COLUMN IF NOT EXISTS email_notifications_enabled BOOLEAN DEFAULT TRUE;"))
        db.execute(text("ALTER TABLE \"user\" ADD COLUMN IF NOT EXISTS in_app_notifications_enabled BOOLEAN DEFAULT TRUE;"))
        db.execute(text("ALTER TABLE \"user\" ADD COLUMN IF NOT EXISTS notification_mode VARCHAR DEFAULT 'all';"))

        db.execute(text("""
            CREATE TABLE IF NOT EXISTS problems (
                id UUID PRIMARY KEY,
                problem_number VARCHAR NOT NULL,
                title VARCHAR NOT NULL,
                description TEXT NOT NULL,
                category VARCHAR NOT NULL DEFAULT 'General IT',
                subcategory VARCHAR NULL,
                priority VARCHAR DEFAULT 'P3 - Moderate',
                impact VARCHAR DEFAULT 'Medium',
                urgency VARCHAR DEFAULT 'Medium',
                status VARCHAR DEFAULT 'New',
                assignment_group_id UUID NULL,
                assigned_group VARCHAR NULL,
                assigned_to_id UUID NULL,
                root_cause TEXT NULL,
                workaround TEXT NULL,
                is_known_error BOOLEAN DEFAULT FALSE,
                known_error_details TEXT NULL,
                permanent_resolution TEXT NULL,
                resolution_code VARCHAR NULL,
                resolved_by UUID NULL,
                resolved_at TIMESTAMP WITHOUT TIME ZONE NULL,
                closed_by UUID NULL,
                closed_at TIMESTAMP WITHOUT TIME ZONE NULL,
                hold_reason VARCHAR NULL,
                customer_name VARCHAR NULL,
                msp_id UUID NULL,
                customer_id UUID NULL,
                organization_id UUID NULL,
                created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
                updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
                created_by UUID NULL,
                updated_by UUID NULL,
                is_deleted BOOLEAN DEFAULT FALSE,
                deleted_at TIMESTAMP WITHOUT TIME ZONE NULL
            );

            CREATE TABLE IF NOT EXISTS problem_incidents (
                id UUID PRIMARY KEY,
                problem_id UUID NOT NULL,
                incident_id UUID NOT NULL,
                linked_by_id UUID NULL,
                msp_id UUID NULL,
                customer_id UUID NULL,
                organization_id UUID NULL,
                created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
                updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
                created_by UUID NULL,
                updated_by UUID NULL,
                is_deleted BOOLEAN DEFAULT FALSE,
                deleted_at TIMESTAMP WITHOUT TIME ZONE NULL
            );

            CREATE TABLE IF NOT EXISTS problem_timelines (
                id UUID PRIMARY KEY,
                problem_id UUID NOT NULL,
                actor_id UUID NULL,
                action_type VARCHAR NOT NULL,
                description TEXT NOT NULL,
                details JSONB NULL,
                msp_id UUID NULL,
                customer_id UUID NULL,
                organization_id UUID NULL,
                created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
                updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
                created_by UUID NULL,
                updated_by UUID NULL,
                is_deleted BOOLEAN DEFAULT FALSE,
                deleted_at TIMESTAMP WITHOUT TIME ZONE NULL
            );

            CREATE TABLE IF NOT EXISTS problem_tasks (
                id UUID PRIMARY KEY,
                task_number VARCHAR NOT NULL,
                problem_id UUID NOT NULL,
                title VARCHAR NOT NULL,
                description TEXT NOT NULL,
                status VARCHAR NOT NULL DEFAULT 'New',
                priority VARCHAR NOT NULL DEFAULT 'P3 - Moderate',
                assignment_group_id UUID NULL,
                assigned_group VARCHAR NULL,
                assigned_to_id UUID NULL,
                work_notes TEXT NULL,
                completion_notes TEXT NULL,
                completed_by_id UUID NULL,
                completed_at TIMESTAMP WITHOUT TIME ZONE NULL,
                msp_id UUID NULL,
                customer_id UUID NULL,
                organization_id UUID NULL,
                created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
                updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
                created_by UUID NULL,
                updated_by UUID NULL,
                is_deleted BOOLEAN DEFAULT FALSE,
                deleted_at TIMESTAMP WITHOUT TIME ZONE NULL
            );
        """))
        db.commit()

        def safe_alter(tbl, col_def):
            try:
                db.execute(text(f"ALTER TABLE {tbl} ADD COLUMN IF NOT EXISTS {col_def};"))
                db.commit()
            except Exception:
                db.rollback()

        # 3-Tier Multi-Tenant MSP Column Alterations
        safe_alter("\"user\"", "msp_id UUID NULL")
        safe_alter("\"user\"", "customer_id UUID NULL")
        safe_alter("\"user\"", "department_id UUID NULL")
        safe_alter("ticket", "msp_id UUID NULL")
        safe_alter("ticket", "customer_id UUID NULL")
        safe_alter("ticket", "contract_id UUID NULL")
        safe_alter("asset", "msp_id UUID NULL")
        safe_alter("asset", "customer_id UUID NULL")
        safe_alter("asset", "department_id UUID NULL")
        safe_alter("site", "msp_id UUID NULL")
        safe_alter("site", "customer_id UUID NULL")
        safe_alter("knowledge_articles", "msp_id UUID NULL")
        safe_alter("knowledge_articles", "customer_id UUID NULL")
        safe_alter("knowledge_articles", "visibility VARCHAR DEFAULT 'public'")
        safe_alter("support_levels", "msp_id UUID NULL")
        safe_alter("support_levels", "customer_id UUID NULL")
        safe_alter("assignment_groups", "msp_id UUID NULL")
        safe_alter("assignment_groups", "customer_id UUID NULL")
        safe_alter("group_members", "msp_id UUID NULL")
        safe_alter("group_members", "customer_id UUID NULL")
        safe_alter("group_managers", "msp_id UUID NULL")
        safe_alter("group_managers", "customer_id UUID NULL")
        safe_alter("escalation_rules", "msp_id UUID NULL")
        safe_alter("escalation_rules", "customer_id UUID NULL")
        safe_alter("assignment_routing_rule", "msp_id UUID NULL")
        safe_alter("assignment_routing_rule", "customer_id UUID NULL")
        safe_alter("assignment_routing_rule", "customer_name VARCHAR NULL")
        safe_alter("admin_system_configs", "msp_id UUID NULL")
        safe_alter("admin_system_configs", "customer_id UUID NULL")
        safe_alter("categories", "msp_id UUID NULL")
        safe_alter("categories", "customer_id UUID NULL")
        safe_alter("subcategories", "msp_id UUID NULL")
        safe_alter("subcategories", "customer_id UUID NULL")
        safe_alter("incident_form_fields", "msp_id UUID NULL")
        safe_alter("incident_form_fields", "customer_id UUID NULL")
        safe_alter("incident_conditional_rules", "msp_id UUID NULL")
        safe_alter("incident_conditional_rules", "customer_id UUID NULL")
        safe_alter("incident_priority_matrices", "msp_id UUID NULL")
        safe_alter("incident_priority_matrices", "customer_id UUID NULL")
        safe_alter("incident_reported_for_options", "msp_id UUID NULL")
        safe_alter("incident_reported_for_options", "customer_id UUID NULL")
        safe_alter("sla", "msp_id UUID NULL")
        safe_alter("sla", "customer_id UUID NULL")
        safe_alter("ticket_sla", "msp_id UUID NULL")
        safe_alter("ticket_sla", "customer_id UUID NULL")
        safe_alter("audit_logs", "msp_id UUID NULL")
        safe_alter("audit_logs", "customer_id UUID NULL")
        safe_alter("in_app_notifications", "msp_id UUID NULL")
        safe_alter("in_app_notifications", "customer_id UUID NULL")
        safe_alter("ticket_timelines", "msp_id UUID NULL")
        safe_alter("ticket_timelines", "customer_id UUID NULL")
        safe_alter("ticket_comments", "msp_id UUID NULL")
        safe_alter("ticket_comments", "customer_id UUID NULL")
        safe_alter("ticket_work_notes", "msp_id UUID NULL")
        safe_alter("ticket_work_notes", "customer_id UUID NULL")
        safe_alter("ticket_attachments", "msp_id UUID NULL")
        safe_alter("ticket_attachments", "customer_id UUID NULL")

        # Problem Management Extended ITIL Columns
        safe_alter("problems", "problem_type VARCHAR NOT NULL DEFAULT 'Reactive'")
        safe_alter("problems", "source VARCHAR NOT NULL DEFAULT 'Manual'")
        safe_alter("problems", "affected_service VARCHAR NULL")
        safe_alter("problems", "configuration_item VARCHAR NULL")
        safe_alter("problems", "suspected_cause TEXT NULL")
        safe_alter("problems", "contributing_factors TEXT NULL")
        safe_alter("problems", "evidence_references TEXT NULL")
        safe_alter("problems", "investigation_findings TEXT NULL")
        safe_alter("problems", "investigation_owner_id UUID NULL")
        safe_alter("problems", "workaround_available BOOLEAN DEFAULT FALSE")
        safe_alter("problems", "workaround_instructions TEXT NULL")
        safe_alter("problems", "workaround_status VARCHAR DEFAULT 'Draft'")
        safe_alter("problems", "workaround_reviewed_at TIMESTAMP WITHOUT TIME ZONE NULL")
        safe_alter("problems", "workaround_reviewed_by_id UUID NULL")
        safe_alter("problems", "related_change_number VARCHAR NULL")
        safe_alter("problems", "related_change_title VARCHAR NULL")
        safe_alter("problems", "related_change_status VARCHAR NULL")
        safe_alter("problems", "permanent_fix_description TEXT NULL")
        safe_alter("problems", "verification_result TEXT NULL")
        safe_alter("problems", "resolution_notes TEXT NULL")
        safe_alter("problems", "closure_reason VARCHAR NULL")
        safe_alter("problems", "closure_notes TEXT NULL")
        safe_alter("problems", "reopen_reason TEXT NULL")
        safe_alter("problems", "duplicate_of_id UUID NULL")
        safe_alter("problems", "kb_article_id UUID NULL")
        safe_alter("problems", "verification_status VARCHAR DEFAULT 'Not Required'")
        safe_alter("problems", "verification_notes TEXT NULL")
        safe_alter("problems", "verified_by_id UUID NULL")
        safe_alter("problems", "verified_at TIMESTAMP WITHOUT TIME ZONE NULL")

        try:
            db.execute(text("""
                CREATE UNIQUE INDEX IF NOT EXISTS uq_active_incident_problem_link 
                ON problem_incidents (incident_id) 
                WHERE is_deleted = FALSE;
            """))
            db.commit()
        except Exception:
            db.rollback()

        db.execute(text("ALTER TABLE ticket ADD COLUMN IF NOT EXISTS group_assigned_at TIMESTAMP WITHOUT TIME ZONE NULL;"))
        db.execute(text("ALTER TABLE ticket ADD COLUMN IF NOT EXISTS created_by_user_id UUID NULL;"))
        db.execute(text("ALTER TABLE ticket ADD COLUMN IF NOT EXISTS requested_for_user_id UUID NULL;"))
        db.execute(text("ALTER TABLE ticket ADD COLUMN IF NOT EXISTS reported_for_type VARCHAR DEFAULT 'myself';"))
        db.execute(text("ALTER TABLE ticket ADD COLUMN IF NOT EXISTS on_behalf_of_name VARCHAR NULL;"))
        db.execute(text("ALTER TABLE ticket ADD COLUMN IF NOT EXISTS on_behalf_of_email VARCHAR NULL;"))
        db.execute(text("ALTER TABLE ticket ADD COLUMN IF NOT EXISTS on_behalf_of_phone VARCHAR NULL;"))
        db.execute(text("ALTER TABLE ticket ADD COLUMN IF NOT EXISTS custom_fields JSON NULL;"))
        db.execute(text("ALTER TABLE ticket ADD COLUMN IF NOT EXISTS acknowledged_at TIMESTAMP WITHOUT TIME ZONE NULL;"))
        db.execute(text("ALTER TABLE ticket ADD COLUMN IF NOT EXISTS acknowledged_by_id UUID NULL;"))
        db.execute(text("ALTER TABLE ticket ADD COLUMN IF NOT EXISTS acknowledgement_sla_due TIMESTAMP WITHOUT TIME ZONE NULL;"))
        db.execute(text("ALTER TABLE ticket ADD COLUMN IF NOT EXISTS acknowledgement_breached BOOLEAN DEFAULT FALSE;"))
        db.execute(text("ALTER TABLE ticket ADD COLUMN IF NOT EXISTS reopen_reason TEXT NULL;"))
        db.execute(text("ALTER TABLE ticket ADD COLUMN IF NOT EXISTS reopened_count INT DEFAULT 0;"))
        db.execute(text("ALTER TABLE ticket ADD COLUMN IF NOT EXISTS reopened_at TIMESTAMP WITHOUT TIME ZONE NULL;"))
        db.execute(text("ALTER TABLE assignment_groups ADD COLUMN IF NOT EXISTS max_active_tickets INT DEFAULT 50;"))
        db.execute(text("ALTER TABLE assignment_groups ADD COLUMN IF NOT EXISTS business_hours VARCHAR DEFAULT '24x7 Coverage';"))
        db.execute(text("ALTER TABLE assignment_groups ADD COLUMN IF NOT EXISTS escalation_policy VARCHAR DEFAULT 'Standard Tiered Escalation';"))
        db.execute(text("ALTER TABLE assignment_groups ADD COLUMN IF NOT EXISTS queue_policy VARCHAR DEFAULT 'Standard Manual Queue';"))
        db.execute(text("ALTER TABLE assignment_groups ADD COLUMN IF NOT EXISTS sla_policy VARCHAR DEFAULT 'Default Enterprise SLA';"))
        db.execute(text("ALTER TABLE assignment_groups ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;"))
        db.execute(text("ALTER TABLE assignment_groups ADD COLUMN IF NOT EXISTS owner_type VARCHAR DEFAULT 'MSP' NOT NULL;"))
        db.execute(text("UPDATE assignment_groups SET owner_type = 'CUSTOMER' WHERE customer_id IS NOT NULL;"))
        db.execute(text("UPDATE assignment_groups SET owner_type = 'MSP' WHERE customer_id IS NULL;"))
        db.execute(text("ALTER TABLE group_members ADD COLUMN IF NOT EXISTS member_role VARCHAR DEFAULT 'Engineer';"))
        db.execute(text("""
            CREATE TABLE IF NOT EXISTS group_managers (
                id UUID PRIMARY KEY,
                tenant_id UUID NULL,
                organization_id UUID NULL,
                group_id UUID NOT NULL,
                manager_id UUID NOT NULL,
                created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (now() AT TIME ZONE 'utc'),
                updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (now() AT TIME ZONE 'utc')
            );
        """))
        db.execute(text("""
            CREATE TABLE IF NOT EXISTS escalation_rules (
                id UUID PRIMARY KEY,
                tenant_id UUID NULL,
                organization_id UUID NULL,
                name VARCHAR NOT NULL,
                description TEXT NULL,
                trigger_type VARCHAR DEFAULT 'unassigned_time',
                trigger_value INT DEFAULT 30,
                priority VARCHAR DEFAULT 'All',
                source_group_id UUID NULL,
                target_group_id UUID NULL,
                action_type VARCHAR DEFAULT 'reassign_group',
                is_active BOOLEAN DEFAULT TRUE,
                created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (now() AT TIME ZONE 'utc'),
                updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (now() AT TIME ZONE 'utc')
            );
        """))
        db.execute(text("ALTER TABLE escalation_rules ADD COLUMN IF NOT EXISTS category VARCHAR DEFAULT '*';"))
        db.execute(text("ALTER TABLE escalation_rules ADD COLUMN IF NOT EXISTS assignment_strategy VARCHAR DEFAULT 'Manual Claim';"))
        db.execute(text("ALTER TABLE escalation_rules ADD COLUMN IF NOT EXISTS notify_roles_json TEXT NULL;"))
        db.execute(text("ALTER TABLE escalation_rules ADD COLUMN IF NOT EXISTS notification_channels_json TEXT NULL;"))
        db.execute(text("ALTER TABLE escalation_rules ADD COLUMN IF NOT EXISTS increase_priority BOOLEAN DEFAULT FALSE;"))
        db.execute(text("ALTER TABLE escalation_rules ADD COLUMN IF NOT EXISTS require_manager_approval BOOLEAN DEFAULT FALSE;"))
        db.execute(text("ALTER TABLE escalation_rules ADD COLUMN IF NOT EXISTS work_note_template TEXT NULL;"))
        db.execute(text("ALTER TABLE admin_system_configs ADD COLUMN IF NOT EXISTS timezone VARCHAR DEFAULT 'Asia/Kolkata (IST +5:30)';"))
        db.execute(text("ALTER TABLE in_app_notifications ADD COLUMN IF NOT EXISTS ticket_number VARCHAR NULL;"))
        db.execute(text("ALTER TABLE in_app_notifications ADD COLUMN IF NOT EXISTS notification_type VARCHAR NULL;"))
        db.execute(text("""
            CREATE TABLE IF NOT EXISTS notification_matrix_configs (
                id UUID PRIMARY KEY,
                tenant_id UUID NULL,
                organization_id UUID NULL,
                role VARCHAR NOT NULL,
                event_type VARCHAR NOT NULL,
                email_enabled BOOLEAN DEFAULT TRUE,
                in_app_enabled BOOLEAN DEFAULT TRUE,
                is_mandatory BOOLEAN DEFAULT FALSE,
                created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (now() AT TIME ZONE 'utc'),
                updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (now() AT TIME ZONE 'utc')
            );
        """))
        db.execute(text("CREATE INDEX IF NOT EXISTS ix_notification_matrix_configs_role ON notification_matrix_configs (role);"))
        db.execute(text("CREATE INDEX IF NOT EXISTS ix_notification_matrix_configs_event_type ON notification_matrix_configs (event_type);"))

        # Seed default notification matrix configurations if empty
        from app.models.notification_matrix import NotificationMatrixConfig
        if db.query(NotificationMatrixConfig).count() == 0:
            default_matrix_entries = [
                # Requester
                NotificationMatrixConfig(role="requester", event_type="INCIDENT_CREATED", email_enabled=True, in_app_enabled=True, is_mandatory=True),
                NotificationMatrixConfig(role="requester", event_type="PUBLIC_COMMENT_ADDED", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="requester", event_type="PENDING_CUSTOMER", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="requester", event_type="WORK_RESUMED", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="requester", event_type="INCIDENT_RESOLVED", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="requester", event_type="INCIDENT_CLOSED", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="requester", event_type="INCIDENT_REOPENED", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="requester", event_type="ON_HOLD", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="requester", event_type="TEAM_TRANSFER", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="requester", event_type="AUTO_CLOSE_REMINDER", email_enabled=True, in_app_enabled=True, is_mandatory=False),

                # Agent
                NotificationMatrixConfig(role="agent", event_type="INCIDENT_CREATED", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="agent", event_type="INCIDENT_ASSIGNED", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="agent", event_type="FIRST_RESPONSE", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="agent", event_type="PUBLIC_COMMENT_ADDED", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="agent", event_type="COMMENT_WITH_ATTACHMENTS", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="agent", event_type="PENDING_CUSTOMER", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="agent", event_type="ON_HOLD", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="agent", event_type="INCIDENT_RESOLVED", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="agent", event_type="INCIDENT_CLOSED", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="agent", event_type="INCIDENT_REOPENED", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="agent", event_type="REASSIGNMENT", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="agent", event_type="CUSTOMER_REPLIED", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="agent", event_type="TEAM_TRANSFER", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="agent", event_type="INCIDENT_ESCALATED", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="agent", event_type="USER_MENTIONED", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="agent", event_type="TICKET_UNASSIGNED", email_enabled=False, in_app_enabled=True, is_mandatory=False),

                # Manager
                NotificationMatrixConfig(role="manager", event_type="INCIDENT_CREATED", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="manager", event_type="INCIDENT_ASSIGNED", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="manager", event_type="FIRST_RESPONSE", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="manager", event_type="PUBLIC_COMMENT_ADDED", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="manager", event_type="COMMENT_WITH_ATTACHMENTS", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="manager", event_type="PENDING_CUSTOMER", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="manager", event_type="ON_HOLD", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="manager", event_type="INCIDENT_RESOLVED", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="manager", event_type="INCIDENT_CLOSED", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="manager", event_type="INCIDENT_REOPENED", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="manager", event_type="SLA_BREACHED", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="manager", event_type="SLA_WARNING", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="manager", event_type="UNASSIGNED_THRESHOLD_EXCEEDED", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="manager", event_type="NEGATIVE_CSAT_RECEIVED", email_enabled=True, in_app_enabled=True, is_mandatory=False),

                # Admin
                NotificationMatrixConfig(role="admin", event_type="SYSTEM_HEALTH_ALERT", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="admin", event_type="AGENT_ADDED", email_enabled=True, in_app_enabled=True, is_mandatory=False),
                NotificationMatrixConfig(role="admin", event_type="AUTOMATION_FAILURE", email_enabled=True, in_app_enabled=True, is_mandatory=False),
            ]
            db.add_all(default_matrix_entries)
            db.commit()
        db.execute(text("UPDATE ticket SET waiting_for_msp = TRUE, assigned_group = 'General', status = 'New' WHERE assigned_group = 'Pending MSP' OR status = 'Pending MSP';"))
        # SLA tiers and policies are created manually by administrators through the UI.
        # No default hardcoded SLAs are seeded here.

        # Default Organization is created on-demand when an MSP/Customer is registered.
        # No hardcoded org is seeded here.

        # Support levels are created manually by administrators through the UI.
        # No default hardcoded support levels are seeded.

        # 3. Default MSP Administrator Account (read from environment variables)
        # MSP admins have role='admin' with msp_id set — NOT is_superuser (that's platform-only)
        admin_email = os.environ.get("ADMIN_EMAIL", "")
        admin_password = os.environ.get("ADMIN_PASSWORD", "")
        if admin_email and admin_password:
            admin = db.query(User).filter(User.email == admin_email).first()
            if not admin:
                admin = User(
                    email=admin_email,
                    full_name=os.environ.get("ADMIN_NAME", "MSP Administrator"),
                    hashed_password=get_password_hash(admin_password),
                    role="admin",
                    is_active=True,
                    is_superuser=False,
                    assignment_group_id=None,
                    must_change_password=False
                )
                db.add(admin)
                db.commit()
                db.refresh(admin)
                print(f"Initialized MSP Administrator account: {admin_email}")
            else:
                admin.role = "admin"
                admin.is_active = True
                admin.is_superuser = False
                db.add(admin)
                db.commit()

        # 4. Default Admin System Configuration
        from app.models.admin_config import AdminSystemConfig
        sys_config = db.query(AdminSystemConfig).first()
        if not sys_config:
            sys_config = AdminSystemConfig(
                reopen_sla_policy="continue",
                reopen_assignment_policy="previous_engineer",
                auto_close_enabled=True,
                auto_close_days=5,
                acknowledgement_sla_enabled=True,
                acknowledgement_target_minutes=15,
                default_business_hours_mode="24x7"
            )
            db.add(sys_config)
            db.commit()

        # 5. Categories Taxonomy
        # Categories and subcategories are created dynamically by administrators via the Admin Console.
        # No hardcoded default categories are seeded.

        # 6. Default Assignment Routing Rules Seeding
        db.execute(text("""
            CREATE TABLE IF NOT EXISTS assignment_routing_rule (
                id UUID PRIMARY KEY,
                rule_name VARCHAR(255) NOT NULL,
                priority_order INT NOT NULL DEFAULT 1,
                is_active BOOLEAN NOT NULL DEFAULT TRUE,
                category_name VARCHAR(255) NOT NULL DEFAULT '*',
                subcategory_name VARCHAR(255) NOT NULL DEFAULT '*',
                priority VARCHAR(100) NULL DEFAULT '*',
                impact VARCHAR(100) NULL DEFAULT '*',
                urgency VARCHAR(100) NULL DEFAULT '*',
                site_name VARCHAR(255) NULL DEFAULT '*',
                department VARCHAR(255) NULL DEFAULT '*',
                asset_type VARCHAR(255) NULL DEFAULT '*',
                business_service VARCHAR(255) NULL DEFAULT '*',
                is_vip_user BOOLEAN NULL,
                organization_id UUID NULL,
                target_assignment_group_id UUID NOT NULL,
                target_assignment_group_name VARCHAR(255) NOT NULL,
                enable_auto_assignment BOOLEAN NOT NULL DEFAULT TRUE,
                assignment_strategy VARCHAR(100) NOT NULL DEFAULT 'group_queue',
                created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
                updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
                created_by_id UUID NULL,
                created_by UUID NULL,
                updated_by UUID NULL,
                is_deleted BOOLEAN DEFAULT FALSE,
                deleted_at TIMESTAMP WITHOUT TIME ZONE NULL
            );
            ALTER TABLE assignment_routing_rule ADD COLUMN IF NOT EXISTS created_by UUID NULL;
            ALTER TABLE assignment_routing_rule ADD COLUMN IF NOT EXISTS created_by_id UUID NULL;
            ALTER TABLE routing_rule_audit_log ADD COLUMN IF NOT EXISTS created_by UUID NULL;
            ALTER TABLE routing_rule_audit_log ADD COLUMN IF NOT EXISTS created_by_id UUID NULL;
            CREATE TABLE IF NOT EXISTS routing_rule_audit_log (
                id UUID PRIMARY KEY,
                rule_id UUID NULL,
                rule_name VARCHAR(255) NOT NULL,
                action_type VARCHAR(50) NOT NULL,
                changed_by_id UUID NULL,
                changed_by_name VARCHAR(255) NOT NULL DEFAULT 'System Admin',
                changes_json TEXT NULL,
                timestamp TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
                created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
                updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
                created_by UUID NULL,
                updated_by UUID NULL,
                is_deleted BOOLEAN DEFAULT FALSE,
                deleted_at TIMESTAMP WITHOUT TIME ZONE NULL
            );
        """))
        db.commit()

        # Assignment routing rules are created manually by administrators.
        # No hardcoded routing rules are seeded.

        # ── Incident Form Configuration ────────────────────────────────────────
        # Create tables (backup if SQLAlchemy auto-create hasn't run yet)
        db.execute(text("""
            CREATE TABLE IF NOT EXISTS incident_form_field (
                id UUID PRIMARY KEY,
                field_name VARCHAR(100) NOT NULL UNIQUE,
                field_label VARCHAR(255) NOT NULL,
                field_type VARCHAR(50) NOT NULL DEFAULT 'text',
                section VARCHAR(100) DEFAULT 'general',
                display_order INT NOT NULL DEFAULT 99,
                is_visible BOOLEAN NOT NULL DEFAULT TRUE,
                is_required BOOLEAN NOT NULL DEFAULT FALSE,
                is_read_only BOOLEAN NOT NULL DEFAULT FALSE,
                is_active BOOLEAN NOT NULL DEFAULT TRUE,
                default_value VARCHAR(500) NULL,
                placeholder VARCHAR(500) NULL,
                help_text TEXT NULL,
                width VARCHAR(20) NOT NULL DEFAULT 'full',
                max_length INT NULL,
                min_length INT NULL,
                role_visibility TEXT NULL,
                editable_after_creation BOOLEAN NOT NULL DEFAULT TRUE,
                created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
                updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
                created_by UUID NULL,
                updated_by UUID NULL,
                is_deleted BOOLEAN DEFAULT FALSE,
                deleted_at TIMESTAMP WITHOUT TIME ZONE NULL
            );
            ALTER TABLE incident_form_field ADD COLUMN IF NOT EXISTS options_json TEXT NULL;
            ALTER TABLE incident_form_field ADD COLUMN IF NOT EXISTS is_custom BOOLEAN NOT NULL DEFAULT FALSE;
            CREATE TABLE IF NOT EXISTS incident_conditional_rule (
                id UUID PRIMARY KEY,
                rule_name VARCHAR(255) NOT NULL DEFAULT '',
                trigger_field VARCHAR(100) NOT NULL,
                trigger_value VARCHAR(255) NOT NULL,
                target_field VARCHAR(100) NOT NULL,
                action VARCHAR(20) NOT NULL DEFAULT 'show',
                priority_order INT NOT NULL DEFAULT 1,
                is_active BOOLEAN NOT NULL DEFAULT TRUE,
                created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
                updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
                created_by UUID NULL,
                updated_by UUID NULL,
                is_deleted BOOLEAN DEFAULT FALSE,
                deleted_at TIMESTAMP WITHOUT TIME ZONE NULL
            );
            CREATE TABLE IF NOT EXISTS incident_priority_matrix (
                id UUID PRIMARY KEY,
                impact VARCHAR(20) NOT NULL,
                urgency VARCHAR(20) NOT NULL,
                priority VARCHAR(30) NOT NULL,
                priority_code VARCHAR(5) NOT NULL DEFAULT 'P4',
                color VARCHAR(20) DEFAULT 'gray',
                created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
                updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
                created_by UUID NULL,
                updated_by UUID NULL,
                is_deleted BOOLEAN DEFAULT FALSE,
                deleted_at TIMESTAMP WITHOUT TIME ZONE NULL
            );
            CREATE TABLE IF NOT EXISTS incident_reported_for_option (
                id UUID PRIMARY KEY,
                option_key VARCHAR(50) NOT NULL UNIQUE,
                option_label VARCHAR(100) NOT NULL,
                option_icon VARCHAR(50) NULL,
                is_active BOOLEAN NOT NULL DEFAULT TRUE,
                display_order INT NOT NULL DEFAULT 1,
                role_visibility TEXT NULL,
                created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
                updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (NOW() AT TIME ZONE 'utc'),
                created_by UUID NULL,
                updated_by UUID NULL,
                is_deleted BOOLEAN DEFAULT FALSE,
                deleted_at TIMESTAMP WITHOUT TIME ZONE NULL
            );
        """))
        db.commit()

        from app.models.incident_form_config import (
            IncidentFormField, IncidentConditionalRule,
            IncidentPriorityMatrix, IncidentReportedForOption
        )

        # One-time migration: soft-delete non-essential fields from existing DB
        extra_fields_to_remove = [
            "assignment_group", "assigned_to", "asset", "location",
            "department", "business_service", "due_date", "watch_list",
            "cc_email", "tags"
        ]
        db.execute(text(
            "UPDATE incident_form_field SET is_deleted = TRUE, is_visible = FALSE "
            "WHERE field_name = ANY(:names) AND is_deleted = FALSE"
        ), {"names": extra_fields_to_remove})
        db.commit()

        # Seed default form fields (13 core fields) if not already seeded
        if db.query(IncidentFormField).filter(IncidentFormField.is_deleted == False).count() == 0:
            default_fields = [
                # (field_name, label, field_type, section, order, visible, required, width, placeholder)
                ("reported_for",   "Reported For",   "select",   "requester", 1,  True,  True,  "full", None),
                ("requester_name", "Requester Name", "text",     "requester", 2,  True,  False, "half", "Search employee..."),
                ("customer_name",  "Customer Name",  "text",     "requester", 3,  False, False, "half", "Full customer name"),
                ("customer_email", "Customer Email", "email",    "requester", 4,  False, False, "half", "customer@example.com"),
                ("organization",   "Organization",   "text",     "requester", 5,  False, False, "half", "Organization name"),
                ("title",          "Title",          "text",     "details",   6,  True,  True,  "full", "Short summary of the issue"),
                ("description",    "Description",    "textarea", "details",   7,  True,  True,  "full", "Describe the issue in detail"),
                ("category",       "Category",       "select",   "details",   8,  True,  True,  "half", None),
                ("subcategory",    "Sub Category",   "select",   "details",   9,  True,  False, "half", None),
                ("impact",         "Impact",         "select",   "priority",  10, True,  True,  "half", None),
                ("urgency",        "Urgency",        "select",   "priority",  11, True,  True,  "half", None),
                ("priority",       "Priority",       "calculated","priority", 12, True,  False, "half", None),
                ("attachment",     "Attachment",     "file",     "details",   13, True,  False, "full", "Upload file (max 25MB)"),
            ]
            for (fn, fl, ft, sec, order, vis, req, width, ph) in default_fields:
                db.add(IncidentFormField(
                    field_name=fn, field_label=fl, field_type=ft, section=sec,
                    display_order=order, is_visible=vis, is_required=req,
                    width=width, placeholder=ph
                ))
            db.commit()
            print("Seeded 13 core incident form fields.")


        # Seed default conditional rules
        if db.query(IncidentConditionalRule).count() == 0:
            default_rules = [
                # Reporter-based rules
                ("Show Customer Name when Reported For = Customer",   "reported_for", "customer",          "customer_name",  "show"),
                ("Show Customer Email when Reported For = Customer",  "reported_for", "customer",          "customer_email", "show"),
                ("Show Requester Search when Reported For = Another", "reported_for", "another_employee",  "requester_name", "show"),
                ("Hide Customer Name when Reported For = Myself",     "reported_for", "myself",            "customer_name",  "hide"),
                ("Hide Customer Email when Reported For = Myself",    "reported_for", "myself",            "customer_email", "hide"),
                ("Hide Organization when Reported For = Myself",      "reported_for", "myself",            "organization",   "hide"),
                ("Hide Requester Search when Reported For = Myself",  "reported_for", "myself",            "requester_name", "hide"),
            ]
            for i, (name, tf, tv, tgt, act) in enumerate(default_rules):
                db.add(IncidentConditionalRule(
                    rule_name=name, trigger_field=tf, trigger_value=tv,
                    target_field=tgt, action=act, priority_order=i+1, is_active=True
                ))
            db.commit()
            print("Seeded default conditional rules.")

        # Seed priority matrix (3×3 = 9 rows)
        if db.query(IncidentPriorityMatrix).count() == 0:
            matrix = [
                ("High",   "High",   "P1 - Critical",  "P1", "red"),
                ("High",   "Medium", "P2 - High",      "P2", "orange"),
                ("High",   "Low",    "P3 - Moderate",  "P3", "yellow"),
                ("Medium", "High",   "P2 - High",      "P2", "orange"),
                ("Medium", "Medium", "P3 - Moderate",  "P3", "yellow"),
                ("Medium", "Low",    "P4 - Low",       "P4", "gray"),
                ("Low",    "High",   "P3 - Moderate",  "P3", "yellow"),
                ("Low",    "Medium", "P4 - Low",       "P4", "gray"),
                ("Low",    "Low",    "P4 - Low",       "P4", "gray"),
            ]
            for (imp, urg, pri, code, color) in matrix:
                db.add(IncidentPriorityMatrix(
                    impact=imp, urgency=urg, priority=pri, priority_code=code, color=color
                ))
            db.commit()
            print("Seeded priority matrix (9 rows).")

        # Seed Reported For options
        reported_for_opts = [
            ("myself",            "Myself",            "User",       1, True),
            ("another_employee",  "Another Employee",  "Users",      2, True),
            ("customer",          "Customer",          "Building2",  3, True),
        ]
        for (key, label, icon, order, active) in reported_for_opts:
            if not db.query(IncidentReportedForOption).filter(IncidentReportedForOption.option_key == key).first():
                db.add(IncidentReportedForOption(
                    option_key=key, option_label=label, option_icon=icon,
                    display_order=order, is_active=active
                ))
        db.commit()
        print("Seeded Reported For options.")

        # NOTE: MSP organizations are NOT seeded from environment variables.
        # MSPs are automatically provisioned from Scaloz Workspace on first SSO login.
        # The Workspace tenant JWT contains the tenant code which is used to auto-create the MSP record.
        from app.models.msp import MSP

        # Auto-backfill unassigned MSP users with their matching MSP by email domain or code
        unassigned_msp_users = db.query(User).filter(
            User.msp_id == None,
            User.customer_id == None,
            User.is_deleted == False
        ).all()
        for u in unassigned_msp_users:
            if u.email and "@" in u.email:
                domain_part = u.email.split("@")[1].strip().lower()
                prefix = domain_part.split(".")[0]
                matching_msp = db.query(MSP).filter(
                    (MSP.domain.ilike(domain_part)) | 
                    (MSP.slug.ilike(prefix)) |
                    (MSP.code.ilike(prefix)) |
                    (MSP.name.ilike(f"%{prefix}%"))
                ).first()
                if not matching_msp:
                    clean_slug = prefix.replace("_", "-")
                    clean_code = prefix.replace("-", "_").upper()
                    company_name = f"{clean_slug.replace('-', ' ').title()} MSP"
                    matching_msp = MSP(
                        name=company_name,
                        code=clean_code,
                        slug=clean_slug,
                        subdomain=clean_slug,
                        domain=domain_part,
                        license_tier="enterprise",
                        status="active"
                    )
                    db.add(matching_msp)
                    db.commit()
                    db.refresh(matching_msp)
                    print(f"Auto-created MSP '{matching_msp.name}' for user {u.email}")

                u.msp_id = matching_msp.id
                db.add(u)
                print(f"Auto-linked user {u.email} to MSP '{matching_msp.name}' ({matching_msp.id})")
        db.commit()



        # Only activate existing admin users (no hardcoded creation)
        db.execute(text("UPDATE \"user\" SET activation_status = 'Active' WHERE role IN ('admin', 'msp_admin') AND (activation_status IS NULL OR activation_status = 'Pending Activation');"))
        db.commit()

        # Seed standard dynamic integration platform templates
        try:
            from app.modules.integration.templates_seed import seed_integration_templates
            seed_integration_templates(db)
        except Exception as _e:
            print(f"Warning: Failed to seed integration templates: {_e}")

        print("Completed MSP database initialization.")

    finally:
        db.close()

if __name__ == "__main__":
    init_db()
