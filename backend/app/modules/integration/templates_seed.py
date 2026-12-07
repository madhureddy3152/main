import logging
from typing import List, Dict, Any
from sqlalchemy.orm import Session
from app.modules.integration.models import IntegrationTemplate

logger = logging.getLogger("integration_templates_seed")

SEED_TEMPLATES: List[Dict[str, Any]] = [
    {
        "name": "HR Employee Onboarding",
        "integration_type": "hr",
        "icon": "UserPlus",
        "description": "Automated IT provisioning for new hires from Workday, BambooHR, Darwinbox, Keka, or custom HRMS.",
        "default_category": "HR Operations",
        "default_subcategory": "Employee Onboarding",
        "default_ticket_type": "service_request",
        "default_priority": "P3 - Moderate",
        "source_name": "HRMS",
        "sample_payload": {
            "event_type": "EMPLOYEE_HIRED",
            "employee": {
                "id": "EMP-8921",
                "first_name": "Jane",
                "last_name": "Doe",
                "email": "jane.doe@example.com",
                "tier": "STANDARD"
            },
            "job": {
                "title": "Software Engineer",
                "department": "Engineering",
                "manager": "Sarah Connor",
                "joining_date": "2026-12-01"
            },
            "equipment_requests": ["Laptop", "Monitor", "Headset"]
        },
        "default_mapping_config": {
            "fields": {
                "title": {
                    "template": "New Hire Onboarding: {{employee.first_name}} {{employee.last_name}} ({{employee.id}})"
                },
                "description": {
                    "template": "Please provision IT assets for new hire.\n\nEmployee: {{employee.first_name}} {{employee.last_name}}\nDepartment: {{job.department}}\nRole: {{job.title}}\nManager: {{job.manager}}\nStart Date: {{job.joining_date}}"
                },
                "category": {"default": "HR Operations"},
                "subcategory": {"default": "Employee Onboarding"},
                "ticket_type": {"default": "service_request"},
                "priority": {
                    "source_path": "employee.tier",
                    "value_map": {
                        "EXECUTIVE": "P1 - Critical",
                        "DIRECTOR": "P2 - High",
                        "MANAGEMENT": "P2 - High",
                        "STANDARD": "P3 - Moderate"
                    },
                    "default": "P3 - Moderate"
                },
                "department": {"source_path": "job.department"},
                "on_behalf_of_name": {"template": "{{employee.first_name}} {{employee.last_name}}"},
                "on_behalf_of_email": {"source_path": "employee.email"},
                "custom_fields": {
                    "employee_id": "{{employee.id}}",
                    "department": "{{job.department}}",
                    "manager": "{{job.manager}}",
                    "joining_date": "{{job.joining_date}}"
                }
            },
            "conditional_rules": [
                {
                    "condition": {"path": "employee.tier", "operator": "equals", "value": "EXECUTIVE"},
                    "set": {"priority": "P1 - Critical", "impact": "High", "urgency": "High"}
                }
            ]
        },
        "default_dedupe_config": {
            "enabled": True,
            "key_source": "payload",
            "key_path": "employee.id",
            "on_duplicate": "ignore"
        }
    },
    {
        "name": "Infrastructure Monitoring Alert",
        "integration_type": "monitoring",
        "icon": "Activity",
        "description": "Threshold breaches and incident triggers from Datadog, Prometheus, Dynatrace, CloudWatch, or custom APM.",
        "default_category": "Infrastructure",
        "default_subcategory": "Monitoring Alert",
        "default_ticket_type": "incident",
        "default_priority": "P2 - High",
        "source_name": "Monitoring APM",
        "sample_payload": {
            "event_type": "ALERT_TRIGGERED",
            "alert": {
                "id": "ALT-90412",
                "metric": "Disk_Space_Exhaustion",
                "severity": "CRITICAL",
                "current_value": "95.4%",
                "threshold": "90.0%",
                "summary": "Root partition /dev/sda1 utilization exceeded 90% threshold"
            },
            "host": {
                "hostname": "db-primary-01.internal",
                "ip": "10.0.12.8",
                "environment": "production"
            }
        },
        "default_mapping_config": {
            "fields": {
                "title": {
                    "template": "[{{host.environment|PROD}}] {{alert.severity}}: {{alert.metric}} on {{host.hostname}}"
                },
                "description": {
                    "template": "Monitoring alert triggered by {{host.hostname}}.\n\nHost: {{host.hostname}} (IP: {{host.ip}})\nMetric: {{alert.metric}}\nValue: {{alert.current_value}} (Threshold: {{alert.threshold}})\nDetails: {{alert.summary}}"
                },
                "category": {"default": "Infrastructure"},
                "subcategory": {"default": "Monitoring Alert"},
                "ticket_type": {"default": "incident"},
                "priority": {
                    "source_path": "alert.severity",
                    "value_map": {
                        "CRITICAL": "P1 - Critical",
                        "ERROR": "P2 - High",
                        "HIGH": "P2 - High",
                        "WARNING": "P3 - Moderate",
                        "WARN": "P3 - Moderate",
                        "INFO": "P4 - Low"
                    },
                    "default": "P3 - Moderate"
                },
                "impact": {
                    "source_path": "alert.severity",
                    "value_map": {"CRITICAL": "High", "ERROR": "High", "WARNING": "Medium"},
                    "default": "Medium"
                },
                "urgency": {
                    "source_path": "alert.severity",
                    "value_map": {"CRITICAL": "High", "ERROR": "Medium", "WARNING": "Low"},
                    "default": "Low"
                },
                "custom_fields": {
                    "alert_id": "{{alert.id}}",
                    "hostname": "{{host.hostname}}",
                    "ip": "{{host.ip}}"
                }
            }
        },
        "default_dedupe_config": {
            "enabled": True,
            "key_source": "payload",
            "key_path": "alert.id",
            "on_duplicate": "comment_or_ignore",
            "comment_template": "Additional alert notification received at {{timestamp}}.\nMetric value: {{alert.current_value}}"
        }
    },
    {
        "name": "CI/CD Deployment Failure",
        "integration_type": "cicd",
        "icon": "GitBranch",
        "description": "Automated incident tracking for build, test, and release deployment failures from GitHub Actions, GitLab CI, or Jenkins.",
        "default_category": "Software",
        "default_subcategory": "DevOps & CI/CD",
        "default_ticket_type": "incident",
        "default_priority": "P2 - High",
        "source_name": "CI/CD Pipeline",
        "sample_payload": {
            "pipeline": {
                "id": "PIPE-48201",
                "repository": "company/payment-service",
                "branch": "main",
                "stage": "production_deploy",
                "status": "failed",
                "triggered_by": "deploy-bot",
                "commit_sha": "a1b2c3d4",
                "error_log": "Deployment timeout: Kubernetes pod rollout exceeded 600s."
            }
        },
        "default_mapping_config": {
            "fields": {
                "title": {
                    "template": "Deployment Failure: {{pipeline.repository}} ({{pipeline.branch}})"
                },
                "description": {
                    "template": "Pipeline failed during {{pipeline.stage}}.\n\nRepository: {{pipeline.repository}}\nBranch: {{pipeline.branch}}\nCommit: {{pipeline.commit_sha}}\nTriggered By: {{pipeline.triggered_by}}\n\nError Log:\n{{pipeline.error_log}}"
                },
                "category": {"default": "Software"},
                "subcategory": {"default": "DevOps & CI/CD"},
                "ticket_type": {"default": "incident"},
                "priority": {
                    "source_path": "pipeline.branch",
                    "value_map": {
                        "main": "P1 - Critical",
                        "master": "P1 - Critical",
                        "production": "P1 - Critical",
                        "staging": "P3 - Moderate"
                    },
                    "default": "P3 - Moderate"
                },
                "custom_fields": {
                    "pipeline_id": "{{pipeline.id}}",
                    "repository": "{{pipeline.repository}}",
                    "commit": "{{pipeline.commit_sha}}"
                }
            }
        },
        "default_dedupe_config": {
            "enabled": True,
            "key_source": "payload",
            "key_path": "pipeline.id",
            "on_duplicate": "ignore"
        }
    },
    {
        "name": "Project Task Tracker",
        "integration_type": "project_management",
        "icon": "CheckSquare",
        "description": "Synchronize defect reports and escalation issues from Jira, Linear, ClickUp, or Azure DevOps.",
        "default_category": "Software",
        "default_subcategory": "Application Defect",
        "default_ticket_type": "incident",
        "default_priority": "P3 - Moderate",
        "source_name": "Task Tracker",
        "sample_payload": {
            "issue": {
                "key": "DEV-1042",
                "summary": "SSO authentication failure on mobile Safari",
                "priority": "High",
                "reporter": "Markus Brody",
                "description": "Users reporting repeated redirects when logging in from iOS Safari 17."
            }
        },
        "default_mapping_config": {
            "fields": {
                "title": {"template": "[{{issue.key}}] {{issue.summary}}"},
                "description": {"template": "External Issue: {{issue.key}}\nReporter: {{issue.reporter}}\n\nDetails:\n{{issue.description}}"},
                "category": {"default": "Software"},
                "subcategory": {"default": "Application Defect"},
                "ticket_type": {"default": "incident"},
                "priority": {
                    "source_path": "issue.priority",
                    "value_map": {
                        "Blocker": "P1 - Critical",
                        "Highest": "P1 - Critical",
                        "High": "P2 - High",
                        "Medium": "P3 - Moderate",
                        "Low": "P4 - Low"
                    },
                    "default": "P3 - Moderate"
                },
                "on_behalf_of_name": {"source_path": "issue.reporter"},
                "custom_fields": {
                    "external_key": "{{issue.key}}"
                }
            }
        },
        "default_dedupe_config": {
            "enabled": True,
            "key_source": "payload",
            "key_path": "issue.key",
            "on_duplicate": "ignore"
        }
    },
    {
        "name": "Chat & Service Desk Bot",
        "integration_type": "chat",
        "icon": "MessageSquare",
        "description": "Capture incident and service requests directly from Slack, Microsoft Teams, or Discord bot slash commands.",
        "default_category": "General IT",
        "default_subcategory": "Service Request",
        "default_ticket_type": "service_request",
        "default_priority": "P3 - Moderate",
        "source_name": "Slack Bot",
        "sample_payload": {
            "user": {
                "id": "U0123456",
                "name": "David Miller",
                "email": "david.miller@example.com"
            },
            "channel": "help-it",
            "message": "VPN connection drops every 10 minutes when working from home.",
            "urgency": "Medium"
        },
        "default_mapping_config": {
            "fields": {
                "title": {"template": "Help Request from {{user.name}} (#{{channel}})"},
                "description": {"template": "Channel: #{{channel}}\nUser: {{user.name}} ({{user.email}})\n\nMessage:\n{{message}}"},
                "category": {"default": "General IT"},
                "ticket_type": {"default": "service_request"},
                "priority": {
                    "source_path": "urgency",
                    "value_map": {
                        "High": "P2 - High",
                        "Medium": "P3 - Moderate",
                        "Low": "P4 - Low"
                    },
                    "default": "P3 - Moderate"
                },
                "on_behalf_of_name": {"source_path": "user.name"},
                "on_behalf_of_email": {"source_path": "user.email"},
                "custom_fields": {
                    "slack_channel": "{{channel}}",
                    "slack_user_id": "{{user.id}}"
                }
            }
        },
        "default_dedupe_config": {
            "enabled": False
        }
    }
]


def seed_integration_templates(db: Session):
    """Ensures standard system integration templates exist in database."""
    try:
        for t_data in SEED_TEMPLATES:
            existing = db.query(IntegrationTemplate).filter(
                IntegrationTemplate.name == t_data["name"]
            ).first()
            if not existing:
                tmpl = IntegrationTemplate(
                    name=t_data["name"],
                    integration_type=t_data["integration_type"],
                    icon=t_data.get("icon"),
                    description=t_data.get("description"),
                    default_category=t_data.get("default_category"),
                    default_subcategory=t_data.get("default_subcategory"),
                    default_ticket_type=t_data.get("default_ticket_type", "incident"),
                    default_priority=t_data.get("default_priority"),
                    source_name=t_data.get("source_name"),
                    default_mapping_config=t_data.get("default_mapping_config", {}),
                    default_dedupe_config=t_data.get("default_dedupe_config", {}),
                    sample_payload=t_data.get("sample_payload", {}),
                    is_system=True
                )
                db.add(tmpl)
        db.commit()
        logger.info(f"Verified {len(SEED_TEMPLATES)} system integration templates.")
    except Exception as e:
        logger.warning(f"Failed to seed integration templates: {e}")
        db.rollback()
