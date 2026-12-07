import os
import math
import html as html_lib
import time
import logging
import smtplib
from concurrent.futures import ThreadPoolExecutor
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from typing import Optional, Dict, Any, List
from datetime import datetime, timezone, timedelta
from app.core.config import settings
from app.modules.system_settings.api import SETTINGS_STORE

logger = logging.getLogger("email_service")
logging.basicConfig(level=logging.INFO)

_SMTP_EXECUTOR = ThreadPoolExecutor(max_workers=2, thread_name_prefix="smtp-sender")

def format_ist_string(dt: Optional[datetime] = None) -> str:
    """Formats datetime to Indian Standard Time (IST / UTC+5:30) string."""
    if not dt:
        dt = datetime.now(timezone.utc)
    ist_tz = timezone(timedelta(hours=5, minutes=30))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    ist_dt = dt.astimezone(ist_tz)
    return ist_dt.strftime("%d %b %Y, %I:%M %p IST")

STATUS_COLORS: Dict[str, Dict[str, str]] = {
    "New": {"bg": "#eff6ff", "text": "#1d4ed8", "border": "#bfdbfe"},
    "Assigned": {"bg": "#e0e7ff", "text": "#3730a3", "border": "#c7d2fe"},
    "In Progress": {"bg": "#dbeafe", "text": "#1e40af", "border": "#93c5fd"},
    "On Hold": {"bg": "#f3e8ff", "text": "#6b21a8", "border": "#e9d5ff"},
    "Waiting for Customer": {"bg": "#fef3c7", "text": "#92400e", "border": "#fde68a"},
    "Resolved": {"bg": "#dcfce7", "text": "#166534", "border": "#86efac"},
    "Closed": {"bg": "#f1f5f9", "text": "#334155", "border": "#cbd5e1"},
    "Escalated": {"bg": "#ffedd5", "text": "#9a3412", "border": "#fed7aa"},
    "SLA Warning": {"bg": "#fef08a", "text": "#854d0e", "border": "#fde047"},
    "SLA Breached": {"bg": "#fee2e2", "text": "#991b1b", "border": "#fca5a5"},
}

class EmailService:
    """Enterprise ServiceNow-Style Email Notification Service for Scaloz ITSM."""

    def _is_enabled(self) -> bool:
        return SETTINGS_STORE.email_notifications_enabled

    def _build_enterprise_html_template(
        self,
        event_title: str,
        recipient_name: str,
        intro_message: str,
        ticket_number: str,
        title: str,
        category: str,
        priority: str,
        status: str,
        assigned_engineer: str,
        created_at: str,
        ticket_id: str,
        description: Optional[str] = None,
        subcategory: Optional[str] = None,
        impact: Optional[str] = None,
        urgency: Optional[str] = None,
        reported_for: Optional[str] = None,
        solution_notes: Optional[str] = None,
        resolution_code: Optional[str] = None,
        root_cause: Optional[str] = None,
        time_spent: Optional[int] = None,
        sla_status: Optional[str] = "Running",
        primary_cta_text: str = "View Incident in Portal",
        primary_cta_url: Optional[str] = None,
        secondary_cta_text: Optional[str] = None,
        secondary_cta_url: Optional[str] = None,
        show_sla: bool = False,
        portal_base_url_override: Optional[str] = None,
    ) -> str:
        from app.services.url_service import UrlService
        color_scheme = STATUS_COLORS.get(status, {"bg": "#f1f5f9", "text": "#334155", "border": "#cbd5e1"})
        portal_base_url = (portal_base_url_override or UrlService.get_msp_base_url() or settings.portal_base_url).rstrip("/")
        cta_url = primary_cta_url or f"{portal_base_url}/incidents/{ticket_id}"

        solution_html = ""
        if solution_notes or root_cause or resolution_code or time_spent:
            safe_res_code = html_lib.escape(str(resolution_code), quote=True) if resolution_code else ""
            safe_sol_notes = html_lib.escape(str(solution_notes), quote=True) if solution_notes else "Issue verified and resolved by IT support."
            safe_root_cause = html_lib.escape(str(root_cause), quote=True) if root_cause else ""
            solution_html = f"""
            <!-- Resolution Box -->
            <tr>
              <td style="padding: 0 32px 24px 32px;">
                <table width="100%" cellpadding="0" cellspacing="0" style="width: 100%; table-layout: fixed; background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 20px;">
                  <tr>
                    <td style="word-break: break-word; overflow-wrap: anywhere;">
                      <p style="margin: 0 0 8px 0; font-size: 13px; font-weight: 800; color: #166534; text-transform: uppercase; letter-spacing: 0.5px;">
                        ✓ Resolution Details
                      </p>
                      {f'<p style="margin: 0 0 6px 0; font-size: 13px; color: #166534; word-break: break-word; overflow-wrap: anywhere;"><strong>Resolution Code:</strong> {safe_res_code}</p>' if resolution_code else ''}
                      <p style="margin: 0 0 8px 0; font-size: 14px; line-height: 1.6; color: #14532d; font-weight: 500; word-break: break-word; overflow-wrap: anywhere; white-space: pre-wrap;">
                        <strong>Resolution Summary / Technical Steps:</strong><br/>
                        {safe_sol_notes}
                      </p>
                      {f'<p style="margin: 6px 0 0 0; font-size: 12px; color: #166534; word-break: break-word; overflow-wrap: anywhere;"><strong>Root Cause:</strong> {safe_root_cause}</p>' if root_cause else ''}
                      {f'<p style="margin: 4px 0 0 0; font-size: 12px; color: #166534;"><strong>Time Spent (Minutes):</strong> {time_spent} mins</p>' if time_spent else ''}
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            """

        safe_event_title = html_lib.escape(str(event_title or ""), quote=True)
        safe_recipient_name = html_lib.escape(str(recipient_name or ""), quote=True)
        safe_title = html_lib.escape(str(title or ""), quote=True)
        safe_description = html_lib.escape(str(description), quote=True) if description else ""
        safe_category = html_lib.escape(str(category or ""), quote=True)
        safe_subcategory = html_lib.escape(str(subcategory), quote=True) if subcategory else ""
        safe_priority = html_lib.escape(str(priority or ""), quote=True)
        safe_status = html_lib.escape(str(status or ""), quote=True)
        safe_reported_for = html_lib.escape(str(reported_for), quote=True) if reported_for else "N/A"
        safe_assigned_engineer = html_lib.escape(str(assigned_engineer or "Unassigned"), quote=True)

        secondary_btn_html = ""
        if secondary_cta_text and secondary_cta_url:
            secondary_btn_html = f"""
            <a href="{secondary_cta_url}" style="display: inline-block; background-color: #ffffff; color: #3b82f6; font-size: 13px; font-weight: 700; text-decoration: none; padding: 12px 24px; border-radius: 8px; border: 1px solid #93c5fd; margin-left: 8px;">
              {html_lib.escape(str(secondary_cta_text), quote=True)}
            </a>
            """

        html = f"""
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>{safe_event_title}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f6f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; -webkit-font-smoothing: antialiased;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #f4f6f9; padding: 32px 16px;">
    <tr>
      <td align="center">
        <!-- Main Card Container -->
        <table width="600" cellpadding="0" cellspacing="0" style="width: 100%; max-width: 600px; table-layout: fixed; background-color: #ffffff; border-radius: 8px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
          
          <!-- Header Banner -->
          <tr>
            <td style="background-color: #0B3D91; padding: 28px 32px; text-align: left;">
              <table width="100%" cellpadding="0" cellspacing="0" style="width: 100%; table-layout: fixed;">
                <tr>
                  <td>
                    <span style="font-size: 20px; font-weight: 800; color: #ffffff; letter-spacing: -0.5px;">Scaloz</span>
                    <span style="font-size: 20px; font-weight: 700; color: #ffffff;"> Enterprise ITSM</span>
                    <p style="margin: 4px 0 0 0; font-size: 12px; color: #ffffff; opacity: 0.9; font-weight: 500;">IT Service Management Portal</p>
                  </td>
                  <td align="right">
                    <span style="display: inline-block; background-color: {color_scheme['bg']}; color: {color_scheme['text']}; border: 1px solid {color_scheme['border']}; font-size: 11px; font-weight: 800; text-transform: uppercase; padding: 6px 14px; border-radius: 8px; letter-spacing: 0.5px;">
                      {safe_status}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Event Title Bar -->
          <tr>
            <td style="background-color: #f8fafc; border-bottom: 1px solid #e2e8f0; padding: 16px 32px; word-break: break-word; overflow-wrap: anywhere;">
              <p style="margin: 0; font-size: 15px; font-weight: 700; color: #1e293b; word-break: break-word; overflow-wrap: anywhere;">
                {safe_event_title} &bull; <span style="font-family: monospace; color: #0B3D91;">{ticket_number}</span>
              </p>
            </td>
          </tr>

          <!-- Greeting & Intro -->
          <tr>
            <td style="padding: 28px 32px 16px 32px; word-break: break-word; overflow-wrap: anywhere;">
              <p style="margin: 0 0 12px 0; font-size: 15px; font-weight: 700; color: #0f172a; word-break: break-word; overflow-wrap: anywhere;">
                Hello {safe_recipient_name},
              </p>
              <p style="margin: 0; font-size: 14px; line-height: 1.6; color: #475569; word-break: break-word; overflow-wrap: anywhere;">
                {intro_message}
              </p>
            </td>
          </tr>

          <!-- Incident Summary Card -->
          <tr>
            <td style="padding: 12px 32px 24px 32px;">
              <table width="100%" cellpadding="0" cellspacing="0" style="width: 100%; table-layout: fixed; background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 20px;">
                <tr>
                  <td style="padding-bottom: 12px; word-break: break-word; overflow-wrap: anywhere;" colSpan="2">
                    <span style="font-size: 11px; font-weight: 800; color: #64748b; text-transform: uppercase; letter-spacing: 0.5px;">Incident Summary & Title</span>
                    <p style="margin: 4px 0 0 0; font-size: 16px; font-weight: 700; color: #0f172a; word-break: break-word; overflow-wrap: anywhere;">{safe_title}</p>
                    {f'<div style="margin: 8px 0 0 0; padding: 10px 14px; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; font-size: 13px; line-height: 1.5; color: #334155; word-break: break-word; overflow-wrap: anywhere; white-space: pre-wrap;"><strong>Description:</strong> {safe_description}</div>' if safe_description else ''}
                  </td>
                </tr>
                <tr>
                  <td width="50%" style="padding-top: 12px; border-top: 1px solid #e2e8f0; vertical-align: top; word-break: break-word; overflow-wrap: anywhere;">
                    <span style="font-size: 11px; font-weight: 700; color: #94a3b8; text-transform: uppercase;">Incident Number</span>
                    <p style="margin: 2px 0 0 0; font-size: 13px; font-weight: 700; font-family: monospace; color: #0B3D91;">{ticket_number}</p>
                  </td>
                  <td width="50%" style="padding-top: 12px; border-top: 1px solid #e2e8f0; vertical-align: top; word-break: break-word; overflow-wrap: anywhere;">
                    <span style="font-size: 11px; font-weight: 700; color: #94a3b8; text-transform: uppercase;">Priority</span>
                    <p style="margin: 2px 0 0 0; font-size: 13px; font-weight: 700; color: #0f172a;">{safe_priority}</p>
                  </td>
                </tr>
                <tr>
                  <td width="50%" style="padding-top: 12px; vertical-align: top; word-break: break-word; overflow-wrap: anywhere;">
                    <span style="font-size: 11px; font-weight: 700; color: #94a3b8; text-transform: uppercase;">Category / Subcategory</span>
                    <p style="margin: 2px 0 0 0; font-size: 13px; font-weight: 600; color: #334155; word-break: break-word; overflow-wrap: anywhere;">{safe_category}{f' / {safe_subcategory}' if safe_subcategory else ''}</p>
                  </td>
                  <td width="50%" style="padding-top: 12px; vertical-align: top; word-break: break-word; overflow-wrap: anywhere;">
                    <span style="font-size: 11px; font-weight: 700; color: #94a3b8; text-transform: uppercase;">Reported For</span>
                    <p style="margin: 2px 0 0 0; font-size: 13px; font-weight: 600; color: #334155; word-break: break-word; overflow-wrap: anywhere;">{safe_reported_for}</p>
                  </td>
                </tr>
                <tr>
                  <td width="50%" style="padding-top: 12px; vertical-align: top;">
                    <span style="font-size: 11px; font-weight: 700; color: #94a3b8; text-transform: uppercase;">Impact / Urgency</span>
                    <p style="margin: 2px 0 0 0; font-size: 13px; font-weight: 600; color: #334155;">{impact or 'Low'} / {urgency or 'Low'}</p>
                  </td>
                  <td width="50%" style="padding-top: 12px; vertical-align: top; word-break: break-word; overflow-wrap: anywhere;">
                    <span style="font-size: 11px; font-weight: 700; color: #94a3b8; text-transform: uppercase;">Assigned Engineer</span>
                    <p style="margin: 2px 0 0 0; font-size: 13px; font-weight: 600; color: #334155; word-break: break-word; overflow-wrap: anywhere;">{safe_assigned_engineer}</p>
                  </td>
                </tr>
                <tr>
                  <td width="50%" style="padding-top: 12px;">
                    <span style="font-size: 11px; font-weight: 700; color: #94a3b8; text-transform: uppercase;">Date Time (IST)</span>
                    <p style="margin: 2px 0 0 0; font-size: 12px; font-weight: 600; color: #475569;">{created_at}</p>
                  </td>
                  {(
                    f'<td width="50%" style="padding-top: 12px;">'
                    f'<span style="font-size: 11px; font-weight: 700; color: #94a3b8; text-transform: uppercase;">SLA Status</span>'
                    f'<p style="margin: 2px 0 0 0; font-size: 12px; font-weight: 700; color: {"#166534" if sla_status=="Met" else "#991b1b" if sla_status=="Breached" else "#92400e"};">'
                    f'{sla_status}</p></td>'
                  ) if show_sla else '<td width="50%" style="padding-top: 12px;"></td>'}
                </tr>
              </table>
            </td>
          </tr>

          {solution_html}

          <!-- CTA Buttons -->
          <tr>
            <td style="padding: 0 32px 32px 32px; text-align: left;">
              <a href="{cta_url}" style="display: inline-block; background-color: #0B3D91; color: #ffffff; font-size: 14px; font-weight: 700; text-decoration: none; padding: 12px 28px; border-radius: 8px; box-shadow: 0 2px 4px rgba(11, 61, 145, 0.2);">
                {primary_cta_text}
              </a>
              {secondary_btn_html}
            </td>
          </tr>

          <!-- Enterprise Footer -->
          <tr>
            <td style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 24px 32px; text-align: left;">
              <p style="margin: 0 0 8px 0; font-size: 12px; font-weight: 700; color: #475569;">
                {SETTINGS_STORE.organization_name} &bull; IT Global Service Desk
              </p>
              <p style="margin: 0 0 12px 0; font-size: 11px; color: #64748b; line-height: 1.5;">
                Need help? Visit the <a href="{portal_base_url}" style="color: #0B3D91; text-decoration: underline;">IT Self-Service Portal</a> or contact support.
              </p>
              <p style="margin: 0; font-size: 10px; color: #94a3b8; line-height: 1.4;">
                This is an automated system notification from Scaloz ITSM. Please do not reply directly to this automated address unless prompted. Confidentiality Notice: The contents of this email are intended solely for the addressee.
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
        """
        return html

    def _dispatch_email(
        self,
        to_email: str,
        subject: str,
        body_text: str,
        body_html: Optional[str] = None,
        html_content: Optional[str] = None,
        attachments: Optional[List[Dict[str, Any]]] = None
    ) -> bool:
        body_html = body_html or html_content
        to_email = (to_email or "").strip().replace("'", "").replace('"', '')
        if not to_email or "@" not in to_email or "." not in to_email.split("@")[-1]:
            logger.warning(f"Invalid email recipient '{to_email}'. Skipping email dispatch.")
            return False

        if not self._is_enabled():
            logger.info(f"⏩ Email notifications disabled in system settings. Skipping email to {to_email}.")
            return False

        # Check if recipient user has disabled Notification Alerts in Settings
        db = None
        try:
            from app.db.session import SessionLocal
            from app.models.user import User
            from sqlalchemy import func, or_
            db = SessionLocal()
            u = db.query(User).filter(
                func.lower(User.email) == to_email.lower(),
                or_(User.is_deleted == False, User.is_deleted.is_(None)),
            ).first()
            user_notifs_enabled = getattr(u, "notifications_enabled", True) if u else True
            if u and user_notifs_enabled is False:
                logger.info("🔕 Recipient has turned OFF Notification Alerts in profile settings. Skipping email dispatch.")
                return False
        except Exception as e:
            logger.warning(f"Could not check recipient notification preference: {e}")
        finally:
            if db is not None:
                try:
                    db.close()
                except Exception:
                    pass

        def _async_send():
            logger.info(
                f"\n========================================================\n"
                f"📧 [EMAIL DISPATCHED VIA ITSM NOTIFIER]\n"
                f"SUBJECT: {subject}\n"
                f"BODY SUMMARY:\n{body_text[:200]}...\n"
                f"========================================================\n"
            )

            effective_password = settings.effective_smtp_password
            effective_from = settings.effective_from_email
            smtp_port = int(settings.SMTP_PORT or 587)

            if settings.SMTP_HOST and settings.SMTP_USER and effective_password:
                # Send informational text/HTML email only (no binary file attachments)
                msg = MIMEMultipart("alternative")
                msg["Subject"] = subject
                msg["From"] = f"{settings.EMAILS_FROM_NAME} <{effective_from}>"
                msg["To"] = to_email
                msg.attach(MIMEText(body_text, "plain"))

                if body_html:
                    msg.attach(MIMEText(body_html, "html"))

                max_attempts = 2
                for attempt in range(1, max_attempts + 1):
                    try:
                        if smtp_port == 465:
                            with smtplib.SMTP_SSL(settings.SMTP_HOST, smtp_port, timeout=15) as server:
                                server.login(settings.SMTP_USER, effective_password)
                                server.sendmail(effective_from, [to_email], msg.as_string())
                        else:
                            with smtplib.SMTP(settings.SMTP_HOST, smtp_port, timeout=15) as server:
                                if smtp_port in [587, 25]:
                                    server.starttls()
                                server.login(settings.SMTP_USER, effective_password)
                                server.sendmail(effective_from, [to_email], msg.as_string())
                        logger.info("✅ Real SMTP Email dispatched successfully")
                        break
                    except Exception as e:
                        if attempt < max_attempts:
                            time.sleep(1.0)
                            continue
                        logger.warning(f"⚠️ SMTP email dispatch failed after {max_attempts} attempts to {to_email}: {e}")
            else:
                logger.info(f"ℹ️ SMTP credentials not set in backend/.env. Email logged above for dev testing.")

        _SMTP_EXECUTOR.submit(_async_send)
        return True

    # 1. Incident Created
    def send_ticket_created_email(
        self,
        to_email: str,
        requester_name: str,
        ticket_number: str,
        title: str,
        category: str,
        priority: str,
        ticket_id: str,
        created_at: Optional[datetime] = None
    ) -> bool:
        subject = f"Incident Created — [{ticket_number}] {title}"
        intro = f"Your incident <strong>{ticket_number}</strong> has been logged in the ITSM queue and assigned for processing."
        created_str = format_ist_string(created_at)

        body_html = self._build_enterprise_html_template(
            event_title="Incident Created",
            recipient_name=requester_name,
            intro_message=intro,
            ticket_number=ticket_number,
            title=title,
            category=category,
            priority=priority,
            status="New",
            assigned_engineer="Service Desk Queue",
            created_at=created_str,
            ticket_id=ticket_id,
            sla_status="Running",
            primary_cta_text="View Incident Details"
        )
        body_text = f"Hello {requester_name},\n\nYour incident [{ticket_number}] - {title} has been created.\nStatus: New\nPriority: {priority}\nView details: {settings.portal_base_url}/incidents/{ticket_id}"
        return self._dispatch_email(to_email, subject, body_text, body_html)

    # 2. Incident Assigned
    def send_ticket_assigned_email(
        self,
        to_email: str,
        engineer_name: str,
        ticket_number: str,
        title: str,
        category: str,
        priority: str,
        assigned_group: str,
        ticket_id: str,
        created_at: Optional[datetime] = None
    ) -> bool:
        subject = f"Incident Assigned to You — [{ticket_number}] {title}"
        intro = f"Incident <strong>{ticket_number}</strong> has been assigned to your workspace queue for investigation."
        created_str = format_ist_string(created_at)

        body_html = self._build_enterprise_html_template(
            event_title="Incident Assigned",
            recipient_name=engineer_name,
            intro_message=intro,
            ticket_number=ticket_number,
            title=title,
            category=category,
            priority=priority,
            status="Assigned",
            assigned_engineer=engineer_name,
            created_at=created_str,
            ticket_id=ticket_id,
            sla_status="Running",
            primary_cta_text="Open Workbench"
        )
        body_text = f"Hello {engineer_name},\n\nIncident [{ticket_number}] - {title} has been assigned to you.\nPriority: {priority}\nGroup: {assigned_group}\nWorkbench: {settings.portal_base_url}/incidents/{ticket_id}"
        return self._dispatch_email(to_email, subject, body_text, body_html)

    # 3. Incident Reassigned / Transferred
    def send_ticket_reassigned_email(
        self,
        to_email: str,
        assignee_name: str,
        ticket_number: str,
        title: str,
        category: str,
        priority: str,
        new_group: str,
        ticket_id: str,
        created_at: Optional[datetime] = None
    ) -> bool:
        subject = f"Incident Reassigned — [{ticket_number}] Transferred to {new_group}"
        intro = f"Incident <strong>{ticket_number}</strong> has been transferred to assignment group <strong>{new_group}</strong>."
        created_str = format_ist_string(created_at)

        body_html = self._build_enterprise_html_template(
            event_title="Incident Transferred",
            recipient_name=assignee_name,
            intro_message=intro,
            ticket_number=ticket_number,
            title=title,
            category=category,
            priority=priority,
            status="Escalated",
            assigned_engineer=f"Queue: {new_group}",
            created_at=created_str,
            ticket_id=ticket_id,
            sla_status="Running",
            primary_cta_text="View Queue Incident"
        )
        body_text = f"Hello {assignee_name},\n\nIncident [{ticket_number}] - {title} was reassigned to group {new_group}.\nView incident: {settings.portal_base_url}/incidents/{ticket_id}"
        return self._dispatch_email(to_email, subject, body_text, body_html)

    # 4. Incident In Progress
    def send_ticket_in_progress_email(
        self,
        to_email: str,
        requester_name: str,
        ticket_number: str,
        title: str,
        category: str,
        priority: str,
        assigned_engineer: str,
        ticket_id: str,
        created_at: Optional[datetime] = None,
        incident_url: Optional[str] = None,
        portal_base_url: Optional[str] = None,
    ) -> bool:
        from app.services.url_service import UrlService
        base_url = (portal_base_url or UrlService.get_msp_base_url() or settings.portal_base_url).rstrip("/")
        target_url = incident_url or f"{base_url}/incidents/{ticket_id}"
        subject = f"Work Started — [{ticket_number}] In Progress"
        intro = f"Support engineer <strong>{assigned_engineer}</strong> has commenced work on your incident <strong>{ticket_number}</strong>."
        created_str = format_ist_string(created_at)

        body_html = self._build_enterprise_html_template(
            event_title="Work In Progress",
            recipient_name=requester_name,
            intro_message=intro,
            ticket_number=ticket_number,
            title=title,
            category=category,
            priority=priority,
            status="In Progress",
            assigned_engineer=assigned_engineer,
            created_at=created_str,
            ticket_id=ticket_id,
            sla_status="Running",
            primary_cta_text="Track Progress",
            primary_cta_url=target_url,
            show_sla=False,
            portal_base_url_override=base_url,
        )
        body_text = f"Hello {requester_name},\n\nWork has started on incident [{ticket_number}]. Assigned engineer: {assigned_engineer}.\nTrack progress: {target_url}"
        return self._dispatch_email(to_email, subject, body_text, body_html)

    # 5. Incident On Hold
    def send_ticket_on_hold_email(
        self,
        to_email: str,
        requester_name: str,
        ticket_number: str,
        title: str,
        category: str,
        priority: str,
        hold_reason: str,
        assigned_engineer: str,
        ticket_id: str,
        created_at: Optional[datetime] = None
    ) -> bool:
        subject = f"Incident On Hold — [{ticket_number}] ({hold_reason})"
        intro = f"Your incident <strong>{ticket_number}</strong> has been placed <strong>On Hold</strong> due to: <em>{hold_reason}</em>. The SLA timer has been temporarily paused."
        created_str = format_ist_string(created_at)

        body_html = self._build_enterprise_html_template(
            event_title="Incident On Hold",
            recipient_name=requester_name,
            intro_message=intro,
            ticket_number=ticket_number,
            title=title,
            category=category,
            priority=priority,
            status="On Hold",
            assigned_engineer=assigned_engineer,
            created_at=created_str,
            ticket_id=ticket_id,
            sla_status="Paused",
            primary_cta_text="View Hold Details"
        )
        body_text = f"Hello {requester_name},\n\nIncident [{ticket_number}] is On Hold ({hold_reason}). SLA is paused.\nView details: {settings.portal_base_url}/incidents/{ticket_id}"
        return self._dispatch_email(to_email, subject, body_text, body_html)

    # 6. Request Information from Customer
    def send_request_info_email(
        self,
        to_email: str,
        requester_name: str,
        ticket_number: str,
        message: str,
        title: str = "Support Incident",
        category: str = "IT Support",
        priority: str = "P3 - Moderate",
        assigned_engineer: str = "IT Support",
        ticket_id: str = "",
        created_at: Optional[datetime] = None
    ) -> bool:
        subject = f"Action Required: Information Requested — [{ticket_number}]"
        intro = f"Support engineer <strong>{assigned_engineer}</strong> requires additional information to continue resolving your incident <strong>{ticket_number}</strong>.<br/><br/><strong>Engineer Request:</strong><br/><em>{message}</em>"
        created_str = format_ist_string(created_at)

        body_html = self._build_enterprise_html_template(
            event_title="Customer Action Required",
            recipient_name=requester_name,
            intro_message=intro,
            ticket_number=ticket_number,
            title=title,
            category=category,
            priority=priority,
            status="Waiting for Customer",
            assigned_engineer=assigned_engineer,
            created_at=created_str,
            ticket_id=ticket_id,
            sla_status="Paused",
            primary_cta_text="Reply to Incident",
            primary_cta_url=f"{settings.portal_base_url}/incidents/{ticket_id}"
        )
        body_text = f"Hello {requester_name},\n\nInformation requested on [{ticket_number}]:\n{message}\n\nPlease reply: {settings.portal_base_url}/incidents/{ticket_id}"
        return self._dispatch_email(to_email, subject, body_text, body_html)

    # 7. Incident Resolved
    def send_ticket_resolved_email(
        self,
        to_email: str,
        ticket_number: str,
        title: str,
        resolved_by_name: str,
        solution_notes: Optional[str] = None,
        category: str = "IT Support",
        priority: str = "P3 - Moderate",
        root_cause: Optional[str] = None,
        ticket_id: str = "",
        created_at: Optional[datetime] = None
    ) -> bool:
        subject = f"Incident Resolved — [{ticket_number}] {title}"
        intro = f"Your incident <strong>{ticket_number}</strong> has been marked as <strong>Resolved</strong> by {resolved_by_name}."
        created_str = format_ist_string(created_at)

        body_html = self._build_enterprise_html_template(
            event_title="Incident Resolved",
            recipient_name=to_email,
            intro_message=intro,
            ticket_number=ticket_number,
            title=title,
            category=category,
            priority=priority,
            status="Resolved",
            assigned_engineer=resolved_by_name,
            created_at=created_str,
            ticket_id=ticket_id,
            solution_notes=solution_notes or "Issue resolved by support specialist.",
            root_cause=root_cause,
            sla_status="Met",
            primary_cta_text="Confirm Resolution",
            secondary_cta_text="Reopen Incident",
            secondary_cta_url=f"{settings.portal_base_url}/incidents/{ticket_id}"
        )
        body_text = f"Hello {to_email},\n\nIncident [{ticket_number}] has been resolved by {resolved_by_name}.\nSummary: {solution_notes}\nConfirm: {settings.portal_base_url}/incidents/{ticket_id}"
        return self._dispatch_email(to_email, subject, body_text, body_html)

    # 8. Incident Closed
    def send_ticket_closed_email(
        self,
        to_email: str,
        ticket_number: str,
        title: str,
        closed_by_name: str,
        category: str = "IT Support",
        priority: str = "P3 - Moderate",
        ticket_id: str = "",
        created_at: Optional[datetime] = None
    ) -> bool:
        subject = f"Incident Closed — [{ticket_number}] {title}"
        intro = f"Incident <strong>{ticket_number}</strong> has been officially closed by {closed_by_name}. Thank you for contacting IT Support."
        created_str = format_ist_string(created_at)

        body_html = self._build_enterprise_html_template(
            event_title="Incident Closed",
            recipient_name=to_email,
            intro_message=intro,
            ticket_number=ticket_number,
            title=title,
            category=category,
            priority=priority,
            status="Closed",
            assigned_engineer=closed_by_name,
            created_at=created_str,
            ticket_id=ticket_id,
            sla_status="Met",
            primary_cta_text="View Archival Incident"
        )
        body_text = f"Hello {to_email},\n\nIncident [{ticket_number}] is closed.\nView: {settings.portal_base_url}/incidents/{ticket_id}"
        return self._dispatch_email(to_email, subject, body_text, body_html)

    # 8b. Ticket Update / Comment Notification
    def send_ticket_update_email(
        self,
        to_email: str,
        recipient_name: str,
        ticket_number: str,
        title: str,
        update_message: str,
        updated_by: str,
        ticket_id: str = "",
        created_at: Optional[datetime] = None
    ) -> bool:
        if not self._is_enabled():
            return False
            
        from app.services.email_templates import TEMPLATES, BASE_HTML, EMAIL_STYLES
        class SafeDict(dict):
            def __missing__(self, key):
                return ""
        context = SafeDict()
        context['recipientName'] = recipient_name
        context['commenterName'] = updated_by
        context['incidentId'] = ticket_number.replace("INC-", "")
        context['commentText'] = update_message
        context['visibility'] = "Public"
        context['addedOn'] = format_ist_string(created_at)
        context['incidentUrl'] = f"{settings.portal_base_url}/incidents/{ticket_id}"
        
        body_html = TEMPLATES["COMMENT"].format_map(context)
        html_content = BASE_HTML.format(styles=EMAIL_STYLES, body=body_html)
        
        subject = f"New Update on [{ticket_number}] — {title}"
        body_text = (
            f"Hello {recipient_name},\n\n"
            f"{updated_by} posted a new update on [{ticket_number}]:\n"
            f"{update_message}\n\n"
            f"View incident: {settings.portal_base_url}/incidents/{ticket_id}"
        )
        return self._dispatch_email(to_email, subject, body_text, html_content=html_content)


    def send_sla_warning_email(
        self,
        to_email: str,
        engineer_name: str,
        ticket_number: str,
        title: str,
        priority: str,
        time_remaining: str,
        ticket_id: str,
        created_at: Optional[datetime] = None
    ) -> bool:
        subject = f"⚠️ SLA Warning: [{ticket_number}] — {time_remaining} Remaining"
        intro = f"SLA Warning Alert: Incident <strong>{ticket_number}</strong> has <strong>{time_remaining}</strong> remaining before SLA target breach."
        created_str = format_ist_string(created_at)

        body_html = self._build_enterprise_html_template(
            event_title="SLA Warning Alert",
            recipient_name=engineer_name,
            intro_message=intro,
            ticket_number=ticket_number,
            title=title,
            category="SLA Escalation",
            priority=priority,
            status="SLA Warning",
            assigned_engineer=engineer_name,
            created_at=created_str,
            ticket_id=ticket_id,
            sla_status="Warning",
            primary_cta_text="Prioritize Incident Now"
        )
        body_text = f"SLA Warning for [{ticket_number}]: {time_remaining} remaining. Prioritize: {settings.portal_base_url}/incidents/{ticket_id}"
        return self._dispatch_email(to_email, subject, body_text, body_html)

    # 10. SLA Breached
    def send_sla_breached_email(
        self,
        to_email: str,
        engineer_name: str,
        ticket_number: str,
        title: str,
        priority: str,
        ticket_id: str,
        created_at: Optional[datetime] = None
    ) -> bool:
        subject = f"🚨 SLA BREACHED: [{ticket_number}] {title}"
        intro = f"CRITICAL ESCALATION: Incident <strong>{ticket_number}</strong> has breached its resolution SLA target limit."
        created_str = format_ist_string(created_at)

        body_html = self._build_enterprise_html_template(
            event_title="SLA Target Breached",
            recipient_name=engineer_name,
            intro_message=intro,
            ticket_number=ticket_number,
            title=title,
            category="SLA Escalation",
            priority=priority,
            status="SLA Breached",
            assigned_engineer=engineer_name,
            created_at=created_str,
            ticket_id=ticket_id,
            sla_status="Breached",
            primary_cta_text="Immediate Manager Action"
        )
        body_text = f"CRITICAL: SLA Breached for [{ticket_number}]. View: {settings.portal_base_url}/incidents/{ticket_id}"
        return self._dispatch_email(to_email, subject, body_text, body_html)

    def send_user_onboarding_email(
        self,
        to_email: str,
        full_name: str,
        role: str,
        initial_password: str,
        employee_id: Optional[str] = None,
        portal_url: Optional[str] = None
    ) -> bool:
        portal_base = portal_url or settings.get_effective_portal_url()
        subject = f"🎉 Welcome to {SETTINGS_STORE.organization_name} — Account Onboarding & Login Credentials"
        emp_id_str = employee_id or "EMP-TBD"
        
        body_text = (
            f"Hello {full_name},\n\n"
            f"Welcome to {SETTINGS_STORE.organization_name}! Your IT Service Management (ITSM) account has been created.\n\n"
            f"ACCOUNT ONBOARDING DETAILS:\n"
            f" • Employee Name: {full_name}\n"
            f" • Employee ID: {emp_id_str}\n"
            f" • Official Email: {to_email}\n"
            f" • System Role: {role.upper()}\n"
            f" • Temporary Password: {initial_password}\n"
            f" • Login Portal URL: {portal_base}/login\n\n"
            f"⚠ IMPORTANT — TEMPORARY PASSWORD NOTICE:\n"
            f"Your temporary password is valid for 24 hours. You must set a new permanent password upon your first successful login. If you do not log in and change your password before the expiry, your access will be blocked.\n\n"
            f"FIRST LOGIN INSTRUCTIONS:\n"
            f"Please log in using your temporary password above. Upon your first successful login, you will be automatically prompted to set a new permanent password. Access to the ITSM platform requires completing this mandatory password update.\n\n"
            f"Best regards,\n"
            f"IT Service Desk & Administration Team"
        )

        html_content = f"""
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"/></head>
<body style="font-family: Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b;">
  <div style="max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 8px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05);">
    <div style="background-color: #0B3D91; padding: 32px 24px; text-align: center;">
      <h1 style="color: #ffffff; margin: 0; font-size: 22px; font-weight: 800;">{SETTINGS_STORE.organization_name}</h1>
      <p style="color: #e0e7ff; margin: 6px 0 0 0; font-size: 13px; font-weight: 600;">Enterprise IT Service Management</p>
    </div>
    
    <div style="padding: 32px 28px;">
      <h2 style="font-size: 18px; font-weight: 700; color: #0f172a; margin-top: 0;">Hello {full_name},</h2>
      <p style="font-size: 14px; color: #334155; line-height: 1.6;">
        Welcome to <strong>{SETTINGS_STORE.organization_name}</strong>! Your user account has been successfully provisioned on our enterprise IT Service Desk platform.
      </p>
      
      <div style="background-color: #f1f5f9; border-radius: 8px; padding: 20px; margin: 24px 0; border: 1px solid #e2e8f0;">
        <h3 style="margin-top: 0; font-size: 12px; font-weight: 800; text-transform: uppercase; color: #475569; letter-spacing: 0.5px;">Account Credentials</h3>
        <table style="width: 100%; font-size: 13px; border-collapse: collapse;">
          <tr><td style="padding: 6px 0; font-weight: 600; color: #64748b; width: 140px;">Employee Name:</td><td style="padding: 6px 0; font-weight: 700; color: #0f172a;">{full_name}</td></tr>
          <tr><td style="padding: 6px 0; font-weight: 600; color: #64748b;">Employee ID:</td><td style="padding: 6px 0; font-weight: 700; color: #0B3D91; font-family: monospace;">{emp_id_str}</td></tr>
          <tr><td style="padding: 6px 0; font-weight: 600; color: #64748b;">Official Email:</td><td style="padding: 6px 0; font-weight: 700; color: #0f172a;">{to_email}</td></tr>
          <tr><td style="padding: 6px 0; font-weight: 600; color: #64748b;">System Role:</td><td style="padding: 6px 0; font-weight: 700; color: #166534;">{role.upper()}</td></tr>
          <tr><td style="padding: 6px 0; font-weight: 600; color: #64748b;">Temp Password:</td><td style="padding: 6px 0; font-weight: 700; color: #1e1b4b;"><span style="font-family: monospace; background: #e0e7ff; padding: 3px 8px; border-radius: 8px;">{initial_password}</span></td></tr>
        </table>
      </div>
      
      <p style="font-size: 13px; color: #475569; margin-bottom: 16px; line-height: 1.5;">
        Please log in using your temporary password. You will be prompted to set your new permanent password upon your first login.
      </p>
      <div style="background-color: #fffbeb; border: 1px solid #fcd34d; border-radius: 8px; padding: 16px; margin-bottom: 24px;">
        <p style="margin: 0 0 6px 0; font-size: 12px; font-weight: 800; color: #92400e; text-transform: uppercase; letter-spacing: 0.4px;">⚠ Temporary Password — Action Required</p>
        <p style="margin: 0; font-size: 13px; color: #78350f; line-height: 1.5;">
          Your temporary password is valid for <strong>24 hours</strong>. You will be required to set a new permanent password upon your first successful login. Please complete this step before the expiry to ensure continued access to the ITSM portal.
        </p>
      </div>
      
      <div style="text-align: center; margin: 32px 0;">
        <a href="{portal_base}/login" style="display: inline-block; background-color: #0B3D91; color: #ffffff; font-weight: 800; font-size: 14px; padding: 14px 32px; border-radius: 8px; text-decoration: none; box-shadow: 0 4px 12px rgba(11, 61, 145, 0.25);">
          Log In to ITSM Portal &rarr;
        </a>
      </div>
      
      <p style="font-size: 11px; color: #94a3b8; text-align: center; margin-top: 32px; border-top: 1px solid #f1f5f9; padding-top: 16px;">
        If you have questions, please contact the IT Service Desk Administration Team.
      </p>
    </div>
  </div>
</body>
</html>
"""
        return self._dispatch_email(to_email, subject, body_text, html_content=html_content)


    def send_password_changed_confirmation_email(
        self,
        to_email: str,
        full_name: str
    ) -> bool:
        subject = f"🔒 Security Alert: Account Password Successfully Updated — {SETTINGS_STORE.organization_name}"
        body_text = (
            f"Hello {full_name},\n\n"
            f"Your account password for {SETTINGS_STORE.organization_name} ITSM Portal was successfully updated. Your account is now fully active.\n\n"
            f"SECURITY NOTICE:\n"
            f"If you performed this password change, no further action is required.\n"
            f"If you did NOT initiate this password change, please contact the IT Service Desk immediately to secure your account.\n\n"
            f"Best regards,\n"
            f"IT Security & Service Desk Team"
        )
        return self._dispatch_email(to_email, subject, body_text)

    def send_asset_assigned_email(
        self,
        to_email: str,
        user_name: str,
        asset_tag: str,
        asset_name: str,
        asset_type: str,
        serial_number: Optional[str] = None,
        remarks: Optional[str] = None
    ) -> bool:
        subject = f"💻 IT Asset Assigned: {asset_tag} — {asset_name}"
        body_text = f"Hello {user_name},\n\nAsset {asset_tag} ({asset_name}) assigned to you.\nMy Assets: {settings.portal_base_url}/my-assets"
        return self._dispatch_email(to_email, subject, body_text)

    def send_event_notification_email(
        self,
        recipient_email: str,
        recipient_name: str,
        event_type: str,
        title: str,
        message: str,
        ticket: Any,
        extra_context: Optional[Dict[str, Any]] = None,
        recipient_role: Optional[str] = None
    ) -> bool:
        if not self._is_enabled():
            return False

        # Never send comment or work note notification email to the author who posted it
        norm_event = str(event_type).lower().replace(".", "_")
        is_comment_event = (
            norm_event in ("public_comment_added", "customer_replied", "comment_with_attachments", "incident_comment_added", "incident_attachment_added", "work_note_added", "incident_work_note_added")
            or "comment" in norm_event
            or "note" in norm_event
            or "attachment" in norm_event
        )
        if is_comment_event and extra_context:
            act_email = str(extra_context.get("author_email") or extra_context.get("actor_email") or "").strip().lower()
            recip_clean = (recipient_email or "").strip().lower()
            recip_name_clean = (recipient_name or "").strip().lower()
            act_id = str(extra_context.get("actor_id") or "").strip().lower()
            recip_id = str(extra_context.get("recipient_id") or "").strip().lower()
            act_name = str(extra_context.get("author_name") or extra_context.get("actor_name") or "").strip().lower()
            if (
                (act_email and recip_clean == act_email)
                or (act_id and recip_id and act_id == recip_id)
                or (act_name and recip_name_clean and act_name == recip_name_clean)
            ):
                logger.info("[EMAIL] Suppressing comment email to author")
                return True
            
        from app.services.email_templates import TEMPLATES, BASE_HTML, EMAIL_STYLES
        class SafeDict(dict):
            def __missing__(self, key):
                return ""

        ticket_number = getattr(ticket, "ticket_number", "INC")
        raw_num = str(ticket_number or "")
        incident_id = raw_num[4:] if raw_num.startswith("INC-") else (raw_num[3:] if raw_num.startswith("INC") else raw_num)
        ticket_title = getattr(ticket, "title", "Support Incident")
        category = getattr(ticket, "category", "General IT") or "General IT"
        priority = getattr(ticket, "priority", "P3 - Moderate") or "P3 - Moderate"
        status = getattr(ticket, "status", "New") or "New"
        assigned_to_obj = getattr(ticket, "assigned_to", None)
        preloaded_assignee = extra_context.get("assigned_agent_name") if extra_context else None
        if not preloaded_assignee and not assigned_to_obj and getattr(ticket, "assigned_to_id", None):
            db_temp = None
            try:
                from app.db.session import SessionLocal
                from app.models.user import User as UserModel
                db_temp = SessionLocal()
                assigned_to_obj = db_temp.query(UserModel).filter(UserModel.id == ticket.assigned_to_id).first()
            except Exception:
                pass
            finally:
                if db_temp is not None:
                    try:
                        db_temp.close()
                    except Exception:
                        pass

        assigned_engineer = (
            preloaded_assignee
            or getattr(assigned_to_obj, "full_name", None)
            or getattr(getattr(ticket, "assigned_to_user", None), "full_name", None)
            or getattr(ticket, "assigned_to_name", None)
            or "Unassigned"
        )
        
        # Resolve user who resolved the incident and their contact number
        preloaded_resolver = extra_context.get("resolver_name") if extra_context else None
        preloaded_resolver_phone = extra_context.get("resolver_phone") if extra_context else None
        resolver_obj = getattr(ticket, "resolver", None)
        if not preloaded_resolver and not resolver_obj and getattr(ticket, "resolved_by", None):
            db_temp = None
            try:
                from app.db.session import SessionLocal
                from app.models.user import User as UserModel
                db_temp = SessionLocal()
                resolver_obj = db_temp.query(UserModel).filter(UserModel.id == ticket.resolved_by).first()
            except Exception:
                pass
            finally:
                if db_temp is not None:
                    try:
                        db_temp.close()
                    except Exception:
                        pass

        resolver_name = (
            preloaded_resolver
            or getattr(resolver_obj, "full_name", None)
            or getattr(assigned_to_obj, "full_name", None)
            or getattr(ticket, "assigned_to_name", None)
            or assigned_engineer
            or "Support Engineer"
        )
        resolver_phone = (
            preloaded_resolver_phone
            or getattr(resolver_obj, "phone_number", None)
            or getattr(assigned_to_obj, "phone_number", None)
            or ""
        )
        resolver_contact = f"{resolver_name} (Phone: {resolver_phone})" if resolver_phone else resolver_name

        if norm_event in ("incident_closed", "closed", "incident_auto_closed", "auto_closed", "incident_resolved", "resolved"):
            assigned_engineer = resolver_contact

        created_at_dt = getattr(ticket, "created_at", None)
        created_at_str = format_ist_string(created_at_dt)
        ticket_id = str(getattr(ticket, "id", ""))

        # Resolve tenant-aware portal & incident URL dynamically
        from app.services.url_service import UrlService
        portal_base = (extra_context.get("portal_base_url") if extra_context else None) or UrlService.get_msp_base_url(
            msp_slug=getattr(getattr(ticket, "msp", None), "slug", None)
        ) or settings.portal_base_url
        incident_url = (extra_context.get("incident_url") if extra_context else None) or UrlService.get_incident_url(
            ticket,
            portal_base_url=portal_base,
            recipient_customer_id=extra_context.get("recipient_customer_id") if extra_context else None,
        )

        # Resolve role perspective & End User check
        role = recipient_role or (extra_context.get("recipient_role") if extra_context else None) or "Requester"
        staff_roles = {
            "Assigned Agent", "Group Agent", "Agent", "Group Manager", "Manager",
            "MSP Admin", "Customer Admin", "Closing Agent", "Resolving Agent",
            "Source Group Agent", "Target Group Agent", "Source Group Manager",
            "Target Group Manager", "Transfer Initiator", "Reopened By",
        }
        if extra_context and "recipient_is_end_user" in extra_context:
            is_end_user_recipient = bool(extra_context["recipient_is_end_user"])
        elif role in ("Requester", "Affected User"):
            is_end_user_recipient = True
        elif role in staff_roles:
            is_end_user_recipient = False
        else:
            raw_u_role = str((extra_context.get("recipient_user_role") if extra_context else None) or "").lower()
            is_end_user_recipient = not any(k in raw_u_role for k in ("agent", "engineer", "manager", "admin"))

        # Resolve authoritative Reported By (creator/requester, NEVER recipient_name or assigned agent)
        reported_by = (extra_context.get("reported_by_name") if extra_context else None)
        if not reported_by:
            creator_obj = getattr(ticket, "created_by_user", None)
            requester_obj = getattr(ticket, "requester", None)
            if creator_obj:
                reported_by = getattr(creator_obj, "full_name", None) or getattr(creator_obj, "email", None)
            elif requester_obj:
                reported_by = getattr(requester_obj, "full_name", None) or getattr(requester_obj, "email", None)
        if not reported_by:
            rep_uid = getattr(ticket, "created_by_user_id", None) or getattr(ticket, "created_by", None) or getattr(ticket, "requester_id", None)
            if rep_uid:
                db_rep = None
                try:
                    from app.db.session import SessionLocal
                    from app.models.user import User as UserModel
                    db_rep = SessionLocal()
                    rep_u = db_rep.query(UserModel).filter(UserModel.id == rep_uid).first()
                    if rep_u:
                        reported_by = rep_u.full_name or rep_u.email
                except Exception:
                    pass
                finally:
                    if db_rep is not None:
                        try:
                            db_rep.close()
                        except Exception:
                            pass
        if not reported_by:
            reported_by = getattr(ticket, "on_behalf_of_name", None) or getattr(ticket, "on_behalf_of_email", None) or "End User"

        # Collect template context variables safely
        context = SafeDict()
        context['customerName'] = recipient_name
        context['recipientName'] = recipient_name
        context['reportedBy'] = reported_by
        context['incidentId'] = incident_id
        context['title'] = ticket_title
        context['category'] = category
        context['priority'] = priority
        context['agentName'] = assigned_engineer
        context['resolvedBy'] = resolver_name
        context['resolvedByPhone'] = resolver_phone
        context['resolvedByContact'] = resolver_contact
        context['incidentUrl'] = incident_url
        
        # Populate all possible fields from ticket and extra_context
        context['description'] = getattr(ticket, "description", "") or ""
        context['shortDescription'] = context['description']
        context['impact'] = getattr(ticket, "impact", "Low") or "Low"
        context['urgency'] = getattr(ticket, "urgency", "Low") or "Low"
        context['submittedOn'] = created_at_str

        resp_due_dt = getattr(ticket, "response_sla_due", None)
        res_due_dt = getattr(ticket, "resolution_sla_due", None)

        # Dynamically resolve SLA target duration from SLA Management policy (prefer preloaded context)
        resp_duration_str = extra_context.get("response_sla_duration") if extra_context else None
        res_duration_str = extra_context.get("resolution_sla_duration") if extra_context else None
        def _fmt_duration(m: Optional[int]) -> Optional[str]:
            if not m or m <= 0:
                return None
            if m % 60 == 0:
                h = m // 60
                return f"{h} hr" if h == 1 else f"{h} hrs"
            elif m > 60:
                return f"{m // 60}h {m % 60}m"
            else:
                return f"{m} mins"

        if not resp_duration_str and not res_duration_str and not (extra_context and extra_context.get("sla_duration_preloaded")):
            db_sla = None
            try:
                from app.db.session import SessionLocal
                from app.models.sla import SLA as SLAModel
                from app.modules.incident.service import _get_sla_policy
                db_sla = SessionLocal()
                sla_rec = None
                if getattr(ticket, "sla_id", None):
                    sla_rec = db_sla.query(SLAModel).filter(SLAModel.id == ticket.sla_id).first()
                if not sla_rec and getattr(ticket, "priority", None):
                    sla_rec = _get_sla_policy(
                        db=db_sla,
                        priority=ticket.priority,
                        customer_id=getattr(ticket, "customer_id", None),
                        msp_id=getattr(ticket, "msp_id", None)
                    )
                if not sla_rec:
                    p_clean = str(getattr(ticket, "priority", "") or "").upper()
                    p_code = "P1" if "P1" in p_clean else ("P2" if "P2" in p_clean else ("P3" if "P3" in p_clean else ("P4" if "P4" in p_clean else p_clean)))
                    all_slas = db_sla.query(SLAModel).all()
                    for s in all_slas:
                        if p_code in (s.priority or "").upper():
                            sla_rec = s
                            break
                if sla_rec:
                    resp_duration_str = _fmt_duration(getattr(sla_rec, "response_time_minutes", None))
                    res_duration_str = _fmt_duration(getattr(sla_rec, "resolution_time_minutes", None))
            except Exception:
                pass
            finally:
                if db_sla is not None:
                    try:
                        db_sla.close()
                    except Exception:
                        pass

        if getattr(ticket, "acknowledged_at", None):
            resp_val = "Met"
        elif getattr(ticket, "response_breached", False):
            resp_val = "Breached"
        elif resp_duration_str:
            resp_val = resp_duration_str
        elif resp_due_dt:
            resp_val = format_ist_string(resp_due_dt)
        else:
            resp_val = (extra_context.get("response_sla_due") if extra_context else None) or "Per SLA Policy"

        if getattr(ticket, "resolved_at", None):
            res_val = "Met"
        elif getattr(ticket, "resolution_breached", False):
            res_val = "Breached"
        elif res_duration_str:
            res_val = res_duration_str
        elif res_due_dt:
            res_val = format_ist_string(res_due_dt)
        else:
            res_val = (extra_context.get("resolution_sla_due") if extra_context else None) or "Per SLA Policy"

        context['responseSla'] = resp_val
        context['responseSlaDue'] = resp_val
        context['resolutionSla'] = res_val
        context['resolutionSlaDue'] = res_val

        if is_end_user_recipient:
            context['slaRows'] = ""
            context['holdNoticeBlock'] = (
                '<p style="font-size: 13px; color: #6b7280;">This incident is currently marked <strong>On Hold</strong> pending the requested update or dependency.</p>'
            )
            context['infoRequestedNoticeBlock'] = (
                '<p style="font-size: 13px; color: #6b7280;">Please reply with the requested information so our support team can resume work on your incident.</p>'
            )
            context['reopenNoticeBlock'] = (
                '<p style="font-size: 13px; color: #6b7280;">This incident has been reopened for further investigation by our support team.</p>'
            )
            context['workResumedNoticeBlock'] = (
                '<p style="font-size: 13px; color: #6b7280;">Our support team has resumed active work on your incident.</p>'
            )
        else:
            context['slaRows'] = (
                f'<tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Response SLA</td>'
                f'<td class="value" style="color: #0B3D91; font-weight: 700; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{html_lib.escape(str(resp_val), quote=True)}</td></tr>'
                f'<tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Resolution SLA</td>'
                f'<td class="value" style="color: #0B3D91; font-weight: 700; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{html_lib.escape(str(res_val), quote=True)}</td></tr>'
            )
            context['holdNoticeBlock'] = (
                '<p style="font-size: 13px; color: #6b7280;">Placing this incident on hold updates its status to <strong>On Hold</strong> and pauses SLA target timers until work resumes.</p>'
            )
            context['infoRequestedNoticeBlock'] = (
                '<p style="font-size: 13px; color: #6b7280;">Submitting this request updates the status to <strong>Waiting for Customer</strong> and pauses the Resolution SLA until customer reply.</p>'
            )
            context['reopenNoticeBlock'] = (
                '<p style="font-size: 13px; color: #6b7280;">Reopening resets the incident status and restarts the applicable SLA timers.</p>'
            )
            context['workResumedNoticeBlock'] = (
                '<p style="font-size: 13px; color: #6b7280;">SLA target timers have resumed active countdown.</p>'
            )

        context['resolutionCode'] = getattr(ticket, "resolution_code", None) or "Solved"
        context['rootCause'] = getattr(ticket, "root_cause", None) or "Not specified"
        context['resolutionSummary'] = (
            getattr(ticket, "resolution_summary", None)
            or (extra_context.get("resolution_summary") if extra_context else None)
            or "Resolved by support team."
        )
        context['resolvedOn'] = format_ist_string(getattr(ticket, "resolved_at", None))
        context['closedOn'] = format_ist_string(getattr(ticket, "closed_at", None))
        context['totalDuration'] = f"{getattr(ticket, 'time_spent', None) or 0} mins"
        context['confirmUrl'] = incident_url
        context['reopenUrl'] = incident_url
        context['feedbackUrl'] = incident_url

        reported_for = (
            (extra_context.get("reported_for_name") if extra_context else None)
            or getattr(getattr(ticket, "requested_for_user", None), "full_name", None)
            or getattr(ticket, "on_behalf_of_name", None)
            or getattr(ticket, "on_behalf_of_email", None)
            or None
        )
        context['reportedFor'] = reported_for or reported_by

        context['attachmentBlock'] = ""
        context['attachmentUrl'] = incident_url
        context.setdefault('commenterName', 'Support Specialist')
        context.setdefault('commentText', message or '')
        context.setdefault('visibility', 'Public')

        if extra_context:
            context['commenterName'] = extra_context.get("author_name", "Support Specialist")
            context['commentText'] = extra_context.get("comment") or message or ""
            context['visibility'] = extra_context.get("visibility", "Public")
            context['messageToCustomer'] = extra_context.get("comment") or message
            context['timeRemaining'] = extra_context.get("time_remaining", "soon")
            context['breachedByDuration'] = extra_context.get("breached_by", "overdue")

            target_type = extra_context.get("sla_type") or (
                "Response SLA" if extra_context.get("sla_target") == "Response"
                else ("Resolution SLA" if extra_context.get("sla_target") == "Resolution" else "Resolution SLA")
            )
            context['slaType'] = target_type
            context['slaDueAt'] = extra_context.get("sla_due_at") or (
                format_ist_string(resp_due_dt) if "response" in str(target_type).lower() and resp_due_dt
                else (format_ist_string(res_due_dt) if res_due_dt else (format_ist_string(resp_due_dt) if resp_due_dt else (res_val if res_val != "Within Target" else "Within Target")))
            )
            reopen_r = (extra_context.get("reopen_reason") if extra_context else None) or getattr(ticket, "reopen_reason", None) or "User requested reinvestigation"
            reopen_c = (extra_context.get("reopen_comment") if extra_context else None) or (extra_context.get("comment") if extra_context else None) or reopen_r or "Additional work requested"
            context['reopenReason'] = reopen_r
            context['reopenComment'] = reopen_c
            reopen_by_user = (extra_context.get("reopened_by") if extra_context else None) or (extra_context.get("actor_name") if extra_context else None) or getattr(getattr(ticket, "requester", None), "full_name", None) or recipient_name
            context['reopenedBy'] = reopen_by_user
            context['assignmentGroup'] = getattr(getattr(ticket, "assignment_group", None), "name", "")

        context['responseText'] = context.get('commentText') or message
        context['commentText'] = context.get('commentText') or message or "A new update was added to this incident. Please view details in the portal."
        context['addedOn'] = format_ist_string()
        
        hold_reason = getattr(ticket, "hold_reason", "")
        context['holdReason'] = hold_reason
        context['holdReasonDetails'] = getattr(ticket, "hold_reason_details", "") or ""
        if hold_reason == "Other" and context['holdReasonDetails']:
            context['holdReasonDetailsBlock'] = (
                f'<tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Details</td>'
                f'<td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{html_lib.escape(str(context["holdReasonDetails"]), quote=True)}</td></tr>'
            )
        else:
            context['holdReasonDetailsBlock'] = ""

        context['holdStartedOn'] = format_ist_string()
        context['requestedOn'] = format_ist_string()
        context['reopenedOn'] = format_ist_string()

        # Fallback for Reopen variables
        reopen_r_def = (extra_context.get("reopen_reason") if extra_context else None) or getattr(ticket, "reopen_reason", None) or "User requested reinvestigation"
        reopen_c_def = (extra_context.get("reopen_comment") if extra_context else None) or (extra_context.get("comment") if extra_context else None) or reopen_r_def or "Additional work requested"
        context.setdefault('reopenReason', reopen_r_def)
        context.setdefault('reopenComment', reopen_c_def)
        reopen_by_def = (extra_context.get("reopened_by") if extra_context else None) or (extra_context.get("actor_name") if extra_context else None) or reported_by
        context.setdefault('reopenedBy', reopen_by_def)
        if norm_event in ("incident_reopened", "reopened"):
            context['reopenedBy'] = reopen_by_def
            context['recipientName'] = recipient_name

        # Closing Feedback / Comments
        closing_fb = (
            (extra_context.get("closing_feedback") if extra_context else None)
            or (extra_context.get("closing_notes") if extra_context else None)
            or (extra_context.get("feedback") if extra_context else None)
            or (extra_context.get("notes") if extra_context else None)
            or (extra_context.get("comment") if extra_context else None)
            or (ticket.custom_fields.get("closing_feedback") if getattr(ticket, "custom_fields", None) else None)
            or (ticket.custom_fields.get("closing_notes") if getattr(ticket, "custom_fields", None) else None)
            or "No additional closing feedback provided."
        )
        context['closingFeedback'] = closing_fb
        context['closingNotes'] = closing_fb
        context['closingComments'] = closing_fb
        
        # Context population for TRANSFER & ESCALATION
        context['sourceGroup'] = (extra_context.get("source_group_name") if extra_context else None) or getattr(getattr(ticket, "previous_assignment_group", None), "name", None) or getattr(ticket, "previous_assigned_group_name", None) or "Unassigned"
        context['targetGroup'] = (extra_context.get("target_group_name") if extra_context else None) or getattr(getattr(ticket, "assignment_group", None), "name", None) or getattr(ticket, "assigned_group", None) or "Unassigned"
        context['previousAgent'] = (extra_context.get("previous_agent_name") if extra_context else None) or "Unassigned"
        context['newAgent'] = (extra_context.get("new_agent_name") if extra_context else None) or assigned_engineer
        context['transferReason'] = (extra_context.get("transfer_reason") if extra_context else None) or "Operational transfer to target group."
        init_name = (extra_context.get("initiator_name") or extra_context.get("actor_name") if extra_context else None) or "System"
        init_role = (extra_context.get("initiator_role") or extra_context.get("actor_role") if extra_context else None) or "Staff"
        context['transferInitiator'] = f"{init_name} ({init_role})"
        context['transferTimestamp'] = format_ist_string()
        context['status'] = status

        esc_level = (extra_context.get("escalation_level") if extra_context else None) or getattr(ticket, "escalation_level", 1) or 1
        context['escalationLevel'] = f"Level {esc_level}" if str(esc_level).isdigit() else str(esc_level)
        context['escalationReason'] = (extra_context.get("escalation_reason") if extra_context else None) or getattr(ticket, "escalation_reason", None) or "SLA threshold exceeded or high priority escalation."
        context['escalationInitiator'] = f"{init_name} ({init_role})"
        context['escalatedOn'] = format_ist_string()
        context['nextAction'] = (extra_context.get("next_action") if extra_context else None) or "Immediate triage and resolution by assigned team."

        # Role-based perspective resolution
        context['recipientRole'] = role

        # Safely resolve assignment group and unassigned state
        raw_grp = (
            (extra_context.get("assignment_group_name") if extra_context else None)
            or (extra_context.get("assignmentGroup") if extra_context else None)
            or getattr(getattr(ticket, "assignment_group", None), "name", None)
            or getattr(ticket, "assigned_group", None)
            or context.get('assignmentGroup')
            or ""
        )
        clean_grp = str(raw_grp or "").strip().lower()
        is_unassigned = (
            not getattr(ticket, "assignment_group_id", None)
            or not raw_grp
            or clean_grp in ("general", "unassigned", "none", "", "general support", "default")
        )
        resolved_grp_name = "Unassigned" if is_unassigned else str(raw_grp).strip()
        context['assignmentGroup'] = resolved_grp_name

        if reported_for and reported_for != reported_by:
            context['reportedForRow'] = (
                f'<tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Reported For</td>'
                f'<td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{html_lib.escape(str(reported_for), quote=True)}</td></tr>'
            )
        else:
            context['reportedForRow'] = ""

        def _esc(val: Any) -> str:
            return html_lib.escape(str(val or ""), quote=True)

        info_actor_name = (
            (extra_context.get("actor_name") if extra_context else None)
            or assigned_engineer
            or "Support Team"
        )
        context['infoRequestedBy'] = info_actor_name
        action_actor_name = (
            (extra_context.get("actor_name") if extra_context else None)
            or (extra_context.get("initiator_name") if extra_context else None)
            or assigned_engineer
            or "Support Team"
        )
        context['actionActorName'] = action_actor_name

        safe_grp = _esc(resolved_grp_name)
        safe_resolver = _esc(resolver_name)
        safe_engineer = _esc(assigned_engineer)
        safe_info_actor = _esc(info_actor_name)
        safe_action_actor = _esc(action_actor_name)
        safe_commenter = _esc(context.get('commenterName', 'Support Specialist'))
        safe_hold_reason = _esc(hold_reason or "Pending dependency")
        safe_src_grp = _esc(context.get('sourceGroup', 'Previous Group'))
        safe_tgt_grp = _esc(context.get('targetGroup', 'Target Group'))
        safe_reopen_by = _esc(context.get('reopenedBy', 'Requester'))
        safe_esc_level = _esc(context.get('escalationLevel', 'Level 1'))
        safe_sla_type = _esc(context.get('slaType', 'Resolution SLA'))
        safe_time_rem = _esc(context.get('timeRemaining', 'soon'))
        safe_breach_dur = _esc(context.get('breachedByDuration', 'overdue'))

        # Role-specific Resolution, Info Request & Closure copy (avoid identical End-User wording for Staff/Admins)
        if is_end_user_recipient:
            context['infoRequestedHeaderTag'] = "Action Needed"
            context['infoRequestedIntro'] = (
                f'<span style="font-weight:600; color:#333333;">{safe_info_actor}</span> '
                'needs a bit more information from you to continue working on this incident.'
            )
            context['infoRequestedSectionLabel'] = "Message To Customer"
            context['infoRequestedActionButton'] = (
                '<div style="margin-top: 24px;">'
                f'<a class="btn" style="background-color: #0B3D91; color: #ffffff; padding: 12px 24px; text-decoration: none; font-size: 14px; font-weight: 600; border-radius: 8px; display: inline-block;" href="{incident_url}">Provide Information</a>'
                '</div>'
            )
            context['resolvedIntroMessage'] = "Good news &mdash; your incident has been resolved. Resolution details are provided below."
            context['resolvedClosingNotice'] = (
                '<p style="font-size: 13px; color: #6b7280; margin-bottom: 24px;">'
                'This incident will auto-close in 48 hours if no action is taken.</p>'
            )
            context['resolvedActionButtons'] = (
                '<table class="btn-table" cellpadding="0" cellspacing="0" border="0" style="margin-top: 16px;"><tr>'
                '<td style="padding-right: 12px; padding-bottom: 8px;">'
                f'<a class="btn" style="background-color: #0B3D91; color: #ffffff; padding: 12px 24px; text-decoration: none; font-size: 14px; font-weight: 600; border-radius: 8px; display: inline-block;" href="{incident_url}">Confirm Resolution</a>'
                '</td><td style="padding-bottom: 8px;">'
                f'<a class="btn-outline" style="color: #333333; background-color: #ffffff; border: 1px solid #d1d5db; padding: 12px 24px; text-decoration: none; font-size: 14px; font-weight: 600; border-radius: 8px; display: inline-block;" href="{incident_url}">Reopen Incident</a>'
                '</td></tr></table>'
            )
            context['closedIntroMessage'] = "Your incident has been closed. Here's a summary for your records."
            context['autoClosedIntroMessage'] = "Your resolved incident has been <strong>automatically closed</strong> by the system following the expiration of the resolution confirmation window."
            context['autoClosedActionLabel'] = "View Closed Incident"
            context['closedActionLabel'] = "View Closed Incident"
            context['closedFeedbackBlock'] = ""
        else:
            if role in ("Group Manager", "Manager"):
                context['resolvedIntroMessage'] = (
                    f"Incident <strong>INC-{incident_id}</strong> under group <strong>{safe_grp}</strong> "
                    f"has been resolved by <strong>{safe_resolver}</strong>."
                )
                context['closedIntroMessage'] = (
                    f"Incident <strong>INC-{incident_id}</strong> under group <strong>{safe_grp}</strong> has been officially closed."
                )
                context['autoClosedIntroMessage'] = (
                    f"Resolved incident <strong>INC-{incident_id}</strong> under group <strong>{safe_grp}</strong> "
                    "was automatically closed by the system."
                )
            elif role == "MSP Admin":
                context['resolvedIntroMessage'] = (
                    f"Confirmation: Incident <strong>INC-{incident_id}</strong> has been resolved by you (<strong>{safe_resolver}</strong>)."
                )
                context['closedIntroMessage'] = (
                    f"Incident <strong>INC-{incident_id}</strong> has been closed. Closure summary is below for audit records."
                )
                context['autoClosedIntroMessage'] = (
                    f"Incident <strong>INC-{incident_id}</strong> was automatically closed following the confirmation window."
                )
            else:
                context['resolvedIntroMessage'] = (
                    f"Incident <strong>INC-{incident_id}</strong> has been marked <strong>Resolved</strong> by <strong>{safe_resolver}</strong>."
                )
                context['closedIntroMessage'] = (
                    f"Incident <strong>INC-{incident_id}</strong> has been closed. Summary details are provided below."
                )
                context['autoClosedIntroMessage'] = (
                    f"Incident <strong>INC-{incident_id}</strong> was automatically closed by the system."
                )
            context['autoClosedActionLabel'] = "View Closed Incident"
            context['closedActionLabel'] = "View Closed Incident"
            context['resolvedClosingNotice'] = ""
            is_info_requester_self = bool(
                extra_context
                and extra_context.get("actor_id")
                and str(extra_context.get("actor_id")) == str(extra_context.get("recipient_id"))
            )
            if role in ("Group Manager", "Manager"):
                context['infoRequestedHeaderTag'] = "Customer Info Requested"
                context['infoRequestedIntro'] = (
                    f"Management Notice: Additional information was requested from the customer on incident "
                    f"<strong>INC-{incident_id}</strong> (Group: <strong>{safe_grp}</strong>) by <strong>{safe_info_actor}</strong>. "
                    f"Status is now <strong>Waiting for Customer</strong>."
                )
                context['infoRequestedSectionLabel'] = "Information Requested from Customer"
                info_cta_label = "View Info Request"
            elif is_info_requester_self or role == "Assigned Agent":
                context['infoRequestedHeaderTag'] = "Info Request Sent"
                context['infoRequestedIntro'] = (
                    f"Confirmation: You requested additional information from the requester on incident "
                    f"<strong>INC-{incident_id}</strong>. Status is now <strong>Waiting for Customer</strong>."
                )
                context['infoRequestedSectionLabel'] = "Information Requested"
                info_cta_label = "View Incident Details"
            else:
                context['infoRequestedHeaderTag'] = "Action Needed"
                context['infoRequestedIntro'] = (
                    f"Additional information was requested on incident <strong>INC-{incident_id}</strong> "
                    f"by <strong>{safe_info_actor}</strong>."
                )
                context['infoRequestedSectionLabel'] = "Information Requested"
                info_cta_label = "View Incident Details"
            context['infoRequestedActionButton'] = (
                '<div style="margin-top: 24px;">'
                f'<a class="btn" style="background-color: #0B3D91; color: #ffffff; padding: 12px 24px; text-decoration: none; font-size: 14px; font-weight: 600; border-radius: 8px; display: inline-block;" href="{incident_url}">{info_cta_label}</a>'
                '</div>'
            )
            res_cta_label = (
                "View Resolution" if role in ("Group Manager", "Manager")
                else ("Open Resolved Ticket" if role in ("Assigned Agent", "Agent", "Resolving Agent", "Closing Agent") else "View Incident Details")
            )
            context['resolvedActionButtons'] = (
                '<div style="margin-top: 24px;">'
                f'<a class="btn" style="background-color: #0B3D91; color: #ffffff; padding: 12px 24px; text-decoration: none; font-size: 14px; font-weight: 600; border-radius: 8px; display: inline-block;" href="{incident_url}">{res_cta_label}</a>'
                '</div>'
            )
            context['closedFeedbackBlock'] = ""

        # Intro messages & action CTAs tailored by recipient perspective across all lifecycle events
        is_reopen_self = bool(
            extra_context
            and extra_context.get("actor_id")
            and extra_context.get("recipient_id")
            and str(extra_context.get("actor_id")) == str(extra_context.get("recipient_id"))
        )
        if role == "Affected User":
            req_by = (extra_context.get("requester_name") if extra_context else None) or (
                getattr(getattr(ticket, "requester", None), "full_name", None)
                or getattr(getattr(ticket, "created_by_user", None), "full_name", None)
                or "IT Support"
            )
            context['createdHeaderTag'] = "Logged On Your Behalf"
            context['createdIntroMessage'] = f"An incident <strong>INC-{incident_id}</strong> has been submitted on your behalf by <strong>{_esc(req_by)}</strong>."
            context['createdActionLabel'] = "Track Your Incident"
            context['assignedIntroMessage'] = f"Incident <strong>INC-{incident_id}</strong> reported on your behalf has been assigned to <strong>{safe_engineer}</strong> for resolution."
            context['assignedActionLabel'] = "Track Assignment"
        elif role in ("Group Manager", "Manager"):
            context['createdHeaderTag'] = "Management Alert"
            if is_unassigned:
                context['createdIntroMessage'] = (
                    f"A new incident <strong>INC-{incident_id} ({_esc(priority)})</strong> has been created "
                    f"and is currently in the <strong>Unassigned</strong> stage. It is awaiting assignment "
                    f"to an appropriate support agent and requires management attention."
                )
                context['createdActionLabel'] = "Assign Incident"
            else:
                p_clean = str(priority or "").upper()
                is_p1_p2 = "P1" in p_clean or "P2" in p_clean or "CRITICAL" in p_clean or "HIGH" in p_clean
                alert_pfx = "A high-priority incident" if is_p1_p2 else "A new incident"
                context['createdIntroMessage'] = (
                    f"{alert_pfx} <strong>INC-{incident_id}</strong> ({_esc(priority)}) has been logged "
                    f"in assignment group <strong>{safe_grp}</strong> and requires management attention."
                )
                context['createdActionLabel'] = "View Group Incident"
            context['assignedIntroMessage'] = f"Management Notice: Incident <strong>INC-{incident_id}</strong> in your group <strong>{safe_grp}</strong> has been assigned to <strong>{safe_engineer}</strong>."
            context['assignedActionLabel'] = "Monitor Assignment"
        elif role in ("Group Agent", "Agent"):
            context['createdHeaderTag'] = "Incident in Queue"
            if is_unassigned:
                context['createdIntroMessage'] = (
                    f"A new incident <strong>INC-{incident_id} ({_esc(priority)})</strong> has been created "
                    f"and is currently in the <strong>Unassigned</strong> stage. It is available in the queue to claim or assign."
                )
            else:
                context['createdIntroMessage'] = f"A new incident has been routed to your assignment group <strong>{safe_grp}</strong> under <strong>Manual Claim</strong> and is available in the queue for you to claim."
            context['createdActionLabel'] = "Claim Incident"
            context['assignedIntroMessage'] = f"Incident <strong>INC-{incident_id}</strong> has been assigned to <strong>{safe_engineer}</strong>."
            context['assignedActionLabel'] = "View Incident Details"
        elif role == "Assigned Agent":
            context['createdHeaderTag'] = "Assigned to You"
            context['createdIntroMessage'] = f"A new incident <strong>INC-{incident_id}</strong> has been created and assigned to you."
            context['createdActionLabel'] = "Start Investigation"
            context['assignedIntroMessage'] = f"Incident <strong>INC-{incident_id}</strong> has been assigned to your workspace queue for investigation and resolution."
            context['assignedActionLabel'] = "Open Incident & Start Work"
        else:
            context['createdHeaderTag'] = "Incident Confirmation"
            context['createdIntroMessage'] = f"Your incident <strong>INC-{incident_id}</strong> has been logged in the ITSM portal and routed for support handling."
            context['createdActionLabel'] = "View Incident Status"
            context['assignedIntroMessage'] = f"Your incident <strong>INC-{incident_id}</strong> has been assigned to <strong>{safe_engineer}</strong> for investigation and resolution."
            context['assignedActionLabel'] = "View Incident Status"

        # Action-specific messages & CTAs differentiated across Manager vs Agent vs Requester vs Admin
        if is_end_user_recipient:
            context['onHoldIntroMessage'] = (
                f"Your incident <strong>INC-{incident_id}</strong> has been placed <strong>On Hold</strong> "
                f"(Reason: <strong>{safe_hold_reason}</strong>) while awaiting the required update or dependency."
            )
            context['onHoldActionLabel'] = "View Incident Status"
            context['workResumedIntroMessage'] = (
                f"Work has resumed on your incident <strong>INC-{incident_id}</strong>. "
                "Our support team is actively investigating and will update you on progress."
            )
            context['workResumedActionLabel'] = "Track Live Progress"
            context['reopenedIntroMessage'] = (
                f"Confirmation: You reopened incident <strong>INC-{incident_id}</strong>. Our support team has been alerted to continue investigation."
                if is_reopen_self else
                f"Your incident <strong>INC-{incident_id}</strong> has been <strong>Reopened</strong> by <strong>{safe_reopen_by}</strong> for further investigation."
            )
            context['reopenedActionLabel'] = "View Incident Status"
            context['commentIntroMessage'] = (
                f"<strong>{safe_commenter}</strong> added a new update to your incident <strong>INC-{incident_id}</strong>:"
            )
            context['commentActionLabel'] = "View & Reply"
            context['commentAttachmentIntroMessage'] = (
                f"<strong>{safe_commenter}</strong> added a new update on your incident <strong>INC-{incident_id}</strong>:"
            )
            context['commentAttachmentActionLabel'] = "View & Reply"
            context['responseIntroMessage'] = f"Your incident <strong>INC-{incident_id}</strong> received a new response from support."
            context['responseActionLabel'] = "View Full Thread"
            context['transferIntroMessage'] = (
                f"Your incident <strong>INC-{incident_id}</strong> has been transferred to <strong>{safe_tgt_grp}</strong> for specialized assistance."
            )
            context['transferGuidanceBlock'] = '<p style="font-size: 13px; color: #6b7280;">Your incident remains active and is being handled by the new support team.</p>'
            context['transferActionLabel'] = "View Incident Status"
            context['escalationIntroMessage'] = (
                f"Your incident <strong>INC-{incident_id}</strong> has been escalated (<strong>{safe_esc_level}</strong>) for priority attention."
            )
            context['escalationActionLabel'] = "View Incident Status"
        elif role in ("Group Manager", "Manager", "Source Group Manager", "Target Group Manager"):
            context['onHoldIntroMessage'] = (
                f"Management Notice: Incident <strong>INC-{incident_id}</strong> in group <strong>{safe_grp}</strong> "
                f"was placed <strong>On Hold</strong> by <strong>{safe_action_actor}</strong> (Reason: <strong>{safe_hold_reason}</strong>)."
            )
            context['onHoldActionLabel'] = "View On-Hold Incident"
            context['workResumedIntroMessage'] = (
                f"Management Notice: Work has resumed on incident <strong>INC-{incident_id}</strong> in group <strong>{safe_grp}</strong> "
                f"(Resumed by <strong>{safe_action_actor}</strong>). SLA target timers are active."
            )
            context['workResumedActionLabel'] = "Monitor Incident Progress"
            context['reopenedIntroMessage'] = (
                f"Management Alert: Incident <strong>INC-{incident_id}</strong> in group <strong>{safe_grp}</strong> has been "
                f"<strong>Reopened</strong> by <strong>{safe_reopen_by}</strong>. Please check staffing and SLA targets."
            )
            context['reopenedActionLabel'] = "View Reopened Incident"
            context['commentIntroMessage'] = (
                f"Management Visibility: <strong>{safe_commenter}</strong> posted a public comment on incident <strong>INC-{incident_id}</strong> "
                f"in group <strong>{safe_grp}</strong> (currently unassigned or awaiting oversight)."
            )
            context['commentActionLabel'] = "View Comment & Assign"
            context['commentAttachmentIntroMessage'] = (
                f"Management Visibility: <strong>{safe_commenter}</strong> posted an update on incident <strong>INC-{incident_id}</strong> "
                f"in group <strong>{safe_grp}</strong>."
            )
            context['commentAttachmentActionLabel'] = "View Comment & Assign"
            context['responseIntroMessage'] = (
                f"Management Visibility: A response was posted on incident <strong>INC-{incident_id}</strong> under group <strong>{safe_grp}</strong>."
            )
            context['responseActionLabel'] = "View Thread"
            context['transferIntroMessage'] = (
                f"Management Notice: Incident <strong>INC-{incident_id}</strong> was transferred from <strong>{safe_src_grp}</strong> to <strong>{safe_tgt_grp}</strong>."
            )
            context['transferGuidanceBlock'] = (
                '<p style="font-size: 13px; color: #6b7280;">Please verify workload handover and group SLA ownership following this transfer.</p>'
            )
            context['transferActionLabel'] = "View Group Transfer"
            context['escalationIntroMessage'] = (
                f"Urgent Management Attention: Incident <strong>INC-{incident_id}</strong> in group <strong>{safe_grp}</strong> has been escalated to <strong>{safe_esc_level}</strong>."
            )
            context['escalationActionLabel'] = "Manage Escalated Incident"
        elif role in ("MSP Admin", "Customer Admin"):
            context['onHoldIntroMessage'] = (
                f"Admin Oversight: Incident <strong>INC-{incident_id}</strong> was placed <strong>On Hold</strong> by <strong>{safe_action_actor}</strong>."
            )
            context['onHoldActionLabel'] = "View Incident"
            context['workResumedIntroMessage'] = (
                f"Admin Oversight: Work resumed on incident <strong>INC-{incident_id}</strong> (Resumed by <strong>{safe_action_actor}</strong>)."
            )
            context['workResumedActionLabel'] = "View Incident"
            context['reopenedIntroMessage'] = (
                f"Admin Notice: Incident <strong>INC-{incident_id}</strong> was <strong>Reopened</strong> by <strong>{safe_reopen_by}</strong>."
            )
            context['reopenedActionLabel'] = "View Incident"
            context['commentIntroMessage'] = (
                f"<strong>{safe_commenter}</strong> posted a comment on incident <strong>INC-{incident_id}</strong>:"
            )
            context['commentActionLabel'] = "View Incident"
            context['commentAttachmentIntroMessage'] = (
                f"<strong>{safe_commenter}</strong> added an update on incident <strong>INC-{incident_id}</strong>:"
            )
            context['commentAttachmentActionLabel'] = "View Incident"
            context['responseIntroMessage'] = f"A new response was recorded on incident <strong>INC-{incident_id}</strong>."
            context['responseActionLabel'] = "View Thread"
            context['transferIntroMessage'] = (
                f"Confirmation: Incident <strong>INC-{incident_id}</strong> transfer from <strong>{safe_src_grp}</strong> to <strong>{safe_tgt_grp}</strong> has been logged."
            )
            context['transferGuidanceBlock'] = '<p style="font-size: 13px; color: #6b7280;">Audit trail updated with transfer details.</p>'
            context['transferActionLabel'] = "View Transfer Record"
            context['escalationIntroMessage'] = (
                f"Executive Escalation Alert ({_esc(role)}): Incident <strong>INC-{incident_id}</strong> has been escalated to <strong>{safe_esc_level}</strong> ({safe_tgt_grp})."
            )
            context['escalationActionLabel'] = "View Escalation"
        else:
            # Assigned Agent / Group Agent / Working Agent / Source & Target Group Agent / Transfer Initiator / Reopened By
            context['onHoldIntroMessage'] = (
                f"Action Update: Incident <strong>INC-{incident_id}</strong> assigned to you has been placed <strong>On Hold</strong> "
                f"by <strong>{safe_action_actor}</strong> (Reason: <strong>{safe_hold_reason}</strong>)."
            )
            context['onHoldActionLabel'] = "Open Incident Workspace"
            context['workResumedIntroMessage'] = (
                f"Action Required: Work has resumed on incident <strong>INC-{incident_id}</strong> (Resumed by <strong>{safe_action_actor}</strong>). "
                "Please continue investigation toward resolution; SLA countdown is active."
            )
            context['workResumedActionLabel'] = "Continue Working Incident"
            context['reopenedIntroMessage'] = (
                f"Confirmation: You reopened incident <strong>INC-{incident_id}</strong>. Please proceed with follow-up investigation."
                if is_reopen_self else
                f"Action Required: <strong>{safe_reopen_by}</strong> has reopened incident <strong>INC-{incident_id}</strong>. Please check the reopen details and resume work."
            )
            context['reopenedActionLabel'] = "Investigate Reopened Incident"
            context['commentIntroMessage'] = (
                f"Action Needed: <strong>{safe_commenter}</strong> added a new update on incident <strong>INC-{incident_id}</strong> assigned to you:"
            )
            context['commentActionLabel'] = "Reply in Incident Workspace"
            context['commentAttachmentIntroMessage'] = (
                f"Action Needed: <strong>{safe_commenter}</strong> added a new update on incident <strong>INC-{incident_id}</strong>:"
            )
            context['commentAttachmentActionLabel'] = "Open Incident Workspace"
            context['responseIntroMessage'] = (
                f"<strong>{safe_commenter}</strong> replied on incident <strong>INC-{incident_id}</strong>. Please check the update and continue work."
            )
            context['responseActionLabel'] = "Open Incident Workspace"
            if role in ("Target Group Agent", "Group Agent", "Assigned Agent"):
                context['transferIntroMessage'] = (
                    f"Handover Notice: Incident <strong>INC-{incident_id}</strong> has been transferred from <strong>{safe_src_grp}</strong> to <strong>{safe_tgt_grp}</strong>."
                )
                context['transferGuidanceBlock'] = (
                    '<p style="font-size: 13px; color: #6b7280;">Please check the ticket history and take ownership if unassigned.</p>'
                )
            elif role == "Source Group Agent":
                context['transferIntroMessage'] = (
                    f"Handover Complete: Incident <strong>INC-{incident_id}</strong> previously assigned to you has been transferred from <strong>{safe_src_grp}</strong> to <strong>{safe_tgt_grp}</strong>."
                )
                context['transferGuidanceBlock'] = (
                    '<p style="font-size: 13px; color: #6b7280;">No further action is required from your queue unless reassigned back.</p>'
                )
            else:
                context['transferIntroMessage'] = (
                    f"Transfer Confirmed: Incident <strong>INC-{incident_id}</strong> has been moved from <strong>{safe_src_grp}</strong> to <strong>{safe_tgt_grp}</strong>."
                )
                context['transferGuidanceBlock'] = (
                    '<p style="font-size: 13px; color: #6b7280;">Assignment ownership and audit logs have been updated.</p>'
                )
            context['transferActionLabel'] = "Open Transferred Incident"
            context['escalationIntroMessage'] = (
                f"Priority Escalation Notice: Incident <strong>INC-{incident_id}</strong> has been escalated to <strong>{safe_esc_level}</strong> ({safe_tgt_grp}). Please coordinate handover or urgent troubleshooting."
            )
            context['escalationActionLabel'] = "Open Escalated Incident"

        # SLA Warning & Breach role differentiation
        if role in ("Group Manager", "Manager"):
            context['slaWarningIntroMessage'] = (
                f"Management SLA Alert: Incident <strong>INC-{incident_id}</strong> in group <strong>{safe_grp}</strong> has consumed its <strong>{safe_sla_type}</strong> threshold ({safe_time_rem} remaining). Please verify engineer capacity or reassign if needed."
            )
            context['slaWarningGuidanceMessage'] = "Monitor assignment progress or escalate within the group to prevent an SLA breach."
            context['slaWarningActionLabel'] = "View SLA Risk"
            context['slaBreachedIntroMessage'] = (
                f"Management Breach Escalation: Incident <strong>INC-{incident_id}</strong> in group <strong>{safe_grp}</strong> has breached its <strong>{safe_sla_type}</strong> target by <strong>{safe_breach_dur}</strong>."
            )
            context['slaBreachedGuidanceMessage'] = "Immediate manager intervention is required to restore service and document breach remediation."
            context['slaBreachedActionLabel'] = "Intervene / Reassign Now"
        elif role in ("MSP Admin", "Customer Admin"):
            context['slaWarningIntroMessage'] = (
                f"Admin SLA Alert: Incident <strong>INC-{incident_id}</strong> is approaching its <strong>{safe_sla_type}</strong> limit ({safe_time_rem} remaining)."
            )
            context['slaWarningGuidanceMessage'] = "SLA compliance monitoring notice."
            context['slaWarningActionLabel'] = "Inspect Incident"
            context['slaBreachedIntroMessage'] = (
                f"Executive SLA Breach Alert: Incident <strong>INC-{incident_id}</strong> has breached its <strong>{safe_sla_type}</strong> target ({safe_breach_dur})."
            )
            context['slaBreachedGuidanceMessage'] = "Logged for contractual SLA compliance reporting and escalation tracking."
            context['slaBreachedActionLabel'] = "View Breach Details"
        else:
            context['slaWarningIntroMessage'] = (
                f"Action Required: Your assigned incident <strong>INC-{incident_id}</strong> is approaching its <strong>{safe_sla_type}</strong> deadline (<strong>{safe_time_rem}</strong> remaining)."
            )
            context['slaWarningGuidanceMessage'] = "Please update the requester, resolve the incident, or escalate immediately to avoid an SLA breach."
            context['slaWarningActionLabel'] = "Work on Incident Now"
            context['slaBreachedIntroMessage'] = (
                f"Urgent Action Required: Incident <strong>INC-{incident_id}</strong> assigned to you has breached its <strong>{safe_sla_type}</strong> target ({safe_breach_dur})."
            )
            context['slaBreachedGuidanceMessage'] = "Prioritize immediate resolution or escalate to your manager right away."
            context['slaBreachedActionLabel'] = "Open & Resolve Now"

        # Map event_type to Template key
        norm_event = str(event_type or "").lower().replace(".", "_")
        template_key = None
        if norm_event in ("incident_created", "created"):
            if role in ("Group Agent", "Agent"):
                template_key = "QUEUE_CLAIM"
            else:
                template_key = "CREATED"
        elif norm_event in ("incident_assigned", "assigned", "reassignment", "incident_reassigned"):
            template_key = "ASSIGNED"
        elif norm_event in ("team_transfer", "incident_group_transferred", "transfer"):
            template_key = "TRANSFER"
        elif norm_event in ("incident_escalated", "msp_escalated", "escalated"):
            template_key = "ESCALATION"
        elif norm_event in ("incident_auto_closed", "auto_closed"):
            template_key = "AUTO_CLOSED"
        elif norm_event in ("on_hold", "incident_put_on_hold"):
            template_key = "ON_HOLD"
        elif norm_event in ("pending_customer", "incident_information_requested", "info_requested"):
            template_key = "INFO_REQUESTED"
        elif norm_event in ("sla_warning", "incident_sla_warning"):
            template_key = "SLA_WARNING"
        elif norm_event in ("sla_breached", "incident_sla_breached"):
            template_key = "SLA_BREACHED"
        elif norm_event in ("incident_resolved", "resolved"):
            template_key = "RESOLVED"
        elif norm_event in ("incident_closed", "closed"):
            template_key = "CLOSED"
        elif norm_event in ("incident_reopened", "reopened"):
            template_key = "REOPENED"
        elif norm_event in ("work_resumed", "incident_work_resumed"):
            template_key = "WORK_RESUMED"
        elif norm_event in ("public_comment_added", "customer_replied", "first_response", "comment_with_attachments", "incident_comment_added", "incident_attachment_added"):
            has_att_flag = (extra_context and (extra_context.get("has_attachment") or extra_context.get("attachment_id") or extra_context.get("attachment_ids"))) or norm_event in ("comment_with_attachments", "incident_attachment_added")
            if has_att_flag:
                template_key = "COMMENT_ATTACHMENT"
            elif norm_event in ("first_response",):
                template_key = "RESPONSE"
            else:
                template_key = "COMMENT"
                
        if resp_duration_str:
            context['responseSlaDue'] = resp_duration_str
            context['responseSla'] = resp_duration_str
        if res_duration_str:
            context['resolutionSlaDue'] = res_duration_str
            context['resolutionSla'] = res_duration_str

        if template_key and template_key in TEMPLATES:
            plain_text_keys = (
                'customerName', 'recipientName', 'reportedBy', 'reportedFor', 'title',
                'category', 'priority', 'agentName', 'resolvedBy', 'resolvedByPhone',
                'resolvedByContact', 'description', 'shortDescription', 'impact', 'urgency',
                'submittedOn', 'responseSla', 'responseSlaDue', 'resolutionSla',
                'resolutionSlaDue', 'resolutionCode', 'rootCause', 'resolutionSummary',
                'resolvedOn', 'closedOn', 'totalDuration', 'fileName', 'fileSize',
                'commenterName', 'commentText', 'visibility', 'messageToCustomer',
                'timeRemaining', 'breachedByDuration', 'slaType', 'slaDueAt',
                'reopenReason', 'reopenComment', 'reopenedBy', 'assignmentGroup',
                'responseText', 'addedOn', 'holdReason', 'holdReasonDetails',
                'holdStartedOn', 'requestedOn', 'reopenedOn', 'closedActionLabel',
                'closingNotes', 'closingComments', 'sourceGroup', 'targetGroup',
                'previousAgent', 'newAgent', 'transferReason', 'transferInitiator',
                'transferTimestamp', 'status', 'escalationLevel', 'escalationReason',
                'escalationInitiator', 'escalatedOn', 'nextAction', 'infoRequestedBy',
                'actionActorName', 'createdHeaderTag', 'createdActionLabel',
                'assignedActionLabel', 'responseActionLabel', 'commentActionLabel',
                'commentAttachmentActionLabel', 'onHoldActionLabel',
                'infoRequestedHeaderTag', 'slaWarningGuidanceMessage',
                'slaWarningActionLabel', 'slaBreachedGuidanceMessage',
                'slaBreachedActionLabel', 'reopenedActionLabel',
                'transferActionLabel', 'escalationActionLabel',
                'autoClosedActionLabel', 'workResumedActionLabel',
            )
            for _k in plain_text_keys:
                if _k in context and context[_k] is not None:
                    context[_k] = html_lib.escape(str(context[_k]), quote=True)
            body_html = TEMPLATES[template_key].format_map(context)
            html_content = BASE_HTML.format(styles=EMAIL_STYLES, body=body_html)
        else:
            # Fallback to default generic template
            html_content = self._build_enterprise_html_template(
                event_title=title,
                recipient_name=recipient_name,
                intro_message=message,
                ticket_number=ticket_number,
                title=ticket_title,
                category=category,
                priority=priority,
                status=status,
                assigned_engineer=assigned_engineer,
                created_at=created_at_str,
                ticket_id=ticket_id,
                description=getattr(ticket, "description", None),
                subcategory=getattr(ticket, "sub_category", None) or getattr(ticket, "subcategory", None),
                impact=getattr(ticket, "impact", "Low") or "Low",
                urgency=getattr(ticket, "urgency", "Low") or "Low",
                reported_for=reported_for if (reported_for and reported_for != reported_by) else reported_by,
                solution_notes=getattr(ticket, "resolution_summary", None),
                resolution_code=getattr(ticket, "resolution_code", None),
                root_cause=getattr(ticket, "root_cause", None),
                time_spent=getattr(ticket, "time_spent", None),
                primary_cta_text="View Incident Details",
                primary_cta_url=incident_url,
                show_sla=(not is_end_user_recipient),
                portal_base_url_override=portal_base,
            )

        # Standard ServiceNow-style subject rules tailored by role perspective
        if norm_event in ("incident_created", "created"):
            if role in ("Group Agent", "Agent"):
                grp_label = "Unassigned" if is_unassigned else resolved_grp_name
                subject = f"[New Incident in Queue] {incident_id} — {grp_label}"
            elif role in ("Group Manager", "Manager"):
                if is_unassigned:
                    subject = f"[Unassigned Incident Alert] {incident_id} ({priority})"
                else:
                    p_clean = str(priority or "").upper()
                    is_p1_p2 = "P1" in p_clean or "P2" in p_clean or "CRITICAL" in p_clean or "HIGH" in p_clean
                    alert_tag = "[CRITICAL Incident Alert]" if is_p1_p2 else "[Incident Alert]"
                    subject = f"{alert_tag} {incident_id} ({priority}) — {resolved_grp_name}"
            elif role == "Affected User":
                subject = f"[Incident Logged On Your Behalf] {incident_id} — {ticket_title}"
            else:
                subject = f"[Incident Created] {incident_id} — {ticket_title}"
        elif norm_event in ("incident_assigned", "assigned", "reassignment", "incident_reassigned"):
            if role == "Assigned Agent":
                subject = f"[Incident Assigned to You] {incident_id} — {ticket_title}"
            else:
                subject = f"[Incident Assigned] {incident_id} — Assigned to {assigned_engineer}"
        elif norm_event in ("incident_resolved", "resolved"):
            subject = f"[Incident Resolved] {incident_id} — {ticket_title}"
        elif norm_event in ("incident_closed", "closed", "incident_auto_closed", "auto_closed"):
            subject = f"[Incident Closed] {incident_id} — {ticket_title}"
        elif norm_event in ("incident_reopened", "reopened"):
            subject = f"[Incident Reopened] {incident_id} — {ticket_title}"
        elif norm_event in ("team_transfer", "incident_group_transferred", "transfer"):
            src_g = context.get('sourceGroup', 'Previous Group')
            tgt_g = context.get('targetGroup', 'Target Group')
            subject = f"[Incident Transferred] {incident_id} — {src_g} to {tgt_g}"
        elif norm_event in ("incident_escalated", "escalated", "msp_escalated"):
            esc_lvl = extra_context.get("escalation_level", 1) if extra_context else getattr(ticket, "escalation_level", 1) or 1
            if norm_event == "msp_escalated":
                subject = f"[MSP Escalation] {incident_id} — {ticket_title}"
            else:
                subject = f"[Level {esc_lvl} Escalation] {incident_id} — {ticket_title}"
        elif norm_event in ("sla_warning", "incident_sla_warning"):
            pct = (extra_context.get("sla_percent") if extra_context else None) or ""
            pct_str = f" ({pct})" if pct else ""
            subject = f"[SLA Warning{pct_str}] {incident_id} — {ticket_title}"
        elif norm_event in ("sla_breached", "incident_sla_breached"):
            subject = f"[SLA Breached] {incident_id} — {ticket_title}"
        elif norm_event in ("on_hold", "incident_put_on_hold"):
            reason_str = f" ({getattr(ticket, 'hold_reason', '')})" if getattr(ticket, 'hold_reason', '') else ""
            if role in ("Group Manager", "Manager"):
                subject = f"[Incident On Hold — SLA Paused{reason_str}] {incident_id} — {ticket_title}"
            else:
                subject = f"[Incident On Hold{reason_str}] {incident_id} — {ticket_title}"
        elif norm_event in ("work_resumed", "incident_work_resumed"):
            display_inc_id = f"INC-{incident_id}" if not str(incident_id).startswith("INC-") else incident_id
            if role in ("Group Manager", "Manager"):
                subject = f"[Work Resumed — SLA Active] {display_inc_id} — {ticket_title}"
            else:
                subject = f"[Work Resumed] {display_inc_id} — {ticket_title}"
        elif norm_event in ("pending_customer", "incident_information_requested", "info_requested"):
            if role in ("Group Manager", "Manager"):
                subject = f"[Customer Info Requested — SLA Paused] {incident_id} — {ticket_title}"
            elif role in ("Assigned Agent", "Agent"):
                subject = f"[Info Request Submitted] {incident_id} — {ticket_title}"
            else:
                subject = f"[Action Required] {incident_id} — Additional Information Requested"
        elif norm_event in ("comment_with_attachments", "incident_attachment_added", "public_comment_added", "customer_replied", "incident_comment_added"):
            display_inc_id = f"INC-{incident_id}" if not str(incident_id).startswith("INC-") else incident_id
            subject = f"[New Comment] {display_inc_id} — {ticket_title}"
        else:
            subject = f"[{ticket_number}] {title}"

        return self._dispatch_email(
            recipient_email, subject, message, html_content=html_content
        )

    def send_system_event_notification_email(
        self,
        recipient_email: str,
        recipient_name: str,
        event_type: str,
        title: str,
        message: str,
        extra_context: Optional[Dict[str, Any]] = None
    ) -> bool:
        """Sends HTML emails for administrative system events (Customer Onboarded, User Created, Agent Added)."""
        portal_base_url = settings.portal_base_url
        html_content = f"""
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"/></head>
<body style="font-family: Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b;">
  <div style="max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 8px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05);">
    <div style="background-color: #0B3D91; padding: 28px 24px; text-align: center;">
      <h1 style="color: #ffffff; margin: 0; font-size: 20px; font-weight: 800;">Managed IT Services</h1>
      <p style="color: #e0e7ff; margin: 4px 0 0 0; font-size: 12px; font-weight: 600;">System Administrative Notification</p>
    </div>
    <div style="padding: 28px 24px;">
      <h2 style="font-size: 16px; font-weight: 700; color: #0f172a; margin-top: 0;">Hello {recipient_name},</h2>
      <div style="background-color: #eff6ff; border-left: 4px solid #0B3D91; padding: 16px; border-radius: 8px; margin: 16px 0;">
        <h3 style="margin: 0 0 6px 0; font-size: 14px; font-weight: 800; color: #0B3D91;">{title}</h3>
        <p style="margin: 0; font-size: 13px; color: #1e40af; line-height: 1.5;">{message}</p>
      </div>
      <div style="text-align: center; margin: 24px 0 12px 0;">
        <a href="{portal_base_url}" style="display: inline-block; background-color: #0B3D91; color: #ffffff; font-weight: 700; font-size: 13px; padding: 10px 24px; border-radius: 8px; text-decoration: none;">
          Open Admin Console &rarr;
        </a>
      </div>
    </div>
  </div>
</body>
</html>
"""
        return self._dispatch_email(recipient_email, f"[Admin Alert] {title}", message, html_content=html_content)

    def send_customer_welcome_activation_email(
        self,
        to_email: str,
        contact_name: str,
        customer_name: str,
        customer_code: str,
        support_plan: str,
        business_hours: str,
        support_contact: str,
        activation_url: str,
        temp_password: Optional[str] = None,
        portal_url: Optional[str] = None
    ) -> bool:
        """Sends the Customer Onboarding Welcome & Login Credentials Email."""
        portal_url = portal_url or settings.get_effective_portal_url()
        subject = f"Welcome to Managed IT Services — Login Credentials for {customer_name}"
        
        display_password = temp_password or "Welcome123!"
        temp_pass_html = f"""
        <p style="margin: 8px 0 0 0; font-size: 13px; color: #3730a3;">
          <strong>Temporary Password:</strong> <span style="font-family: monospace; background: #e0e7ff; padding: 3px 10px; border-radius: 8px; font-weight: bold; color: #1e1b4b; font-size: 14px;">{display_password}</span>
        </p>
        """

        html_content = f"""
        <!DOCTYPE html>
        <html>
        <head><meta charset="utf-8"/></head>
        <body style="font-family: Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b;">
          <div style="max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 8px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05);">
            <div style="background-color: #0B3D91; padding: 32px 24px; text-align: center;">
              <h1 style="color: #ffffff; margin: 0; font-size: 22px; font-weight: 800; letter-spacing: -0.5px;">Managed IT Services</h1>
              <p style="color: #e0e7ff; margin: 6px 0 0 0; font-size: 13px; font-weight: 600;">Enterprise IT Governance & Service Management</p>
            </div>
            
            <div style="padding: 32px 28px;">
              <h2 style="font-size: 18px; font-weight: 700; color: #0f172a; margin-top: 0;">Hello {contact_name},</h2>
              <p style="font-size: 14px; color: #334155; line-height: 1.6;">
                Welcome to <strong>Managed IT Services</strong>. Your organization has been successfully onboarded to our enterprise service management platform.
              </p>
              
              <div style="background-color: #f1f5f9; border-radius: 8px; padding: 20px; margin: 24px 0; border: 1px solid #e2e8f0;">
                <h3 style="margin-top: 0; font-size: 13px; font-weight: 800; text-transform: uppercase; color: #475569; letter-spacing: 0.5px;">Organization Details</h3>
                <table style="width: 100%; font-size: 13px; border-collapse: collapse;">
                  <tr><td style="padding: 6px 0; font-weight: 600; color: #64748b; width: 140px;">Organization Name:</td><td style="padding: 6px 0; font-weight: 700; color: #0f172a;">{customer_name}</td></tr>
                  <tr><td style="padding: 6px 0; font-weight: 600; color: #64748b;">Customer Code:</td><td style="padding: 6px 0; font-weight: 700; color: #0B3D91; font-family: monospace;">{customer_code}</td></tr>
                  <tr><td style="padding: 6px 0; font-weight: 600; color: #64748b;">Support Plan:</td><td style="padding: 6px 0; font-weight: 700; color: #166534;">{support_plan}</td></tr>
                  <tr><td style="padding: 6px 0; font-weight: 600; color: #64748b;">Business Hours:</td><td style="padding: 6px 0; font-weight: 700; color: #0f172a;">{business_hours}</td></tr>
                  <tr><td style="padding: 6px 0; font-weight: 600; color: #64748b;">Support Contact:</td><td style="padding: 6px 0; font-weight: 700; color: #0f172a;">{support_contact}</td></tr>
                  <tr><td style="padding: 6px 0; font-weight: 600; color: #64748b;">Customer Portal:</td><td style="padding: 6px 0; font-weight: 700; color: #0B3D91;"><a href="{portal_url}" style="color: #0B3D91; text-decoration: none;">{portal_url}</a></td></tr>
                </table>
              </div>
              
              <div style="background-color: #eef2ff; border-left: 4px solid #0B3D91; padding: 18px; border-radius: 8px; margin-bottom: 24px;">
                <h3 style="margin: 0 0 8px 0; font-size: 13px; font-weight: 800; color: #0B3D91; text-transform: uppercase;">Administrator Login Credentials</h3>
                <p style="margin: 0; font-size: 13px; color: #3730a3;">
                  <strong>Username / Email:</strong> <span style="font-family: monospace; font-weight: bold;">{to_email}</span>
                </p>
                {temp_pass_html}
              </div>

              <p style="font-size: 13px; color: #475569; margin-bottom: 24px; line-height: 1.5;">
                Click the button below to log in directly to your Customer Administrator Portal using your temporary password:
              </p>
              
              <div style="text-align: center; margin: 32px 0;">
                <a href="{portal_url}" style="display: inline-block; background-color: #0B3D91; color: #ffffff; font-weight: 800; font-size: 14px; padding: 14px 32px; border-radius: 8px; text-decoration: none; box-shadow: 0 4px 12px rgba(11, 61, 145, 0.25);">
                  Log In to Customer Portal &rarr;
                </a>
              </div>
              
              <p style="font-size: 11px; color: #94a3b8; text-align: center; margin-top: 32px; border-top: 1px solid #f1f5f9; padding-top: 16px;">
                If you did not expect this email, please disregard it or contact your MSP Administrator ({support_contact}).
              </p>
            </div>
          </div>
        </body>
        </html>
        """
        body_text = f"Hello {contact_name},\n\nWelcome to Managed IT Services.\nOrganization: {customer_name}\nCode: {customer_code}\nPortal: {portal_url}\nUsername: {to_email}\nTemporary Password: {display_password}\n\nLog in at: {portal_url}"
        return self._dispatch_email(to_email, subject, body_text, html_content=html_content)

    def send_password_reset_email(
        self,
        to_email: str,
        recipient_name: str,
        reset_url: str
    ) -> bool:
        subject = "Scaloz ITSM - Password Reset"
        body_text = (
            f"Hello {recipient_name},\n\n"
            f"We received a request to reset your password for your Scaloz ITSM account.\n\n"
            f"To reset your password, click the link below or copy and paste it into your browser:\n"
            f"{reset_url}\n\n"
            f"This link will expire in 30 minutes. If you did not request a password reset, please ignore this email or contact your IT Administrator.\n\n"
            f"Best regards,\n"
            f"Scaloz ITSM Security Team"
        )
        html_content = f"""
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"/></head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; margin: 0; padding: 24px; color: #1e293b;">
  <div style="max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 8px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05);">
    <div style="background-color: #0B3D91; padding: 28px 24px; text-align: center;">
      <h1 style="color: #ffffff; margin: 0; font-size: 22px; font-weight: 800;">Scaloz ITSM</h1>
      <p style="color: #e0e7ff; margin: 4px 0 0 0; font-size: 13px; font-weight: 600;">Enterprise Account Security</p>
    </div>
    
    <div style="padding: 32px 28px;">
      <h2 style="font-size: 18px; font-weight: 700; color: #0f172a; margin-top: 0;">Hello {recipient_name},</h2>
      <p style="font-size: 14px; color: #334155; line-height: 1.6;">
        We received a request to reset your password for your <strong>Scaloz ITSM</strong> account. Click the button below to set a new password:
      </p>
      
      <div style="text-align: center; margin: 32px 0;">
        <a href="{reset_url}" style="display: inline-block; background-color: #0B3D91; color: #ffffff; font-weight: 800; font-size: 14px; padding: 14px 32px; border-radius: 8px; text-decoration: none; box-shadow: 0 4px 12px rgba(11, 61, 145, 0.25);">
          Reset Password &rarr;
        </a>
      </div>
      
      <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px 16px; margin-bottom: 24px;">
        <p style="margin: 0 0 4px 0; font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase;">Or copy and paste this link into your browser:</p>
        <p style="margin: 0; font-size: 12px; font-family: monospace; color: #0B3D91; word-break: break-all;">{reset_url}</p>
      </div>

      <p style="font-size: 12px; color: #64748b; margin-bottom: 24px; line-height: 1.5;">
        ⏱️ This password reset link is valid for <strong>30 minutes</strong>. If you did not request this reset, no further action is required and your password will remain unchanged.
      </p>
      
      <p style="font-size: 11px; color: #94a3b8; text-align: center; margin-top: 32px; border-top: 1px solid #f1f5f9; padding-top: 16px;">
        Need assistance? Contact your IT Administrator or System Administrator.
      </p>
    </div>
  </div>
</body>
</html>
        """
        logger.info(
            f"\n🔑 [DEV PASSWORD RESET LINK GENERATED]\n"
            f"RESET URL: {reset_url}\n"
        )
        return self._dispatch_email(to_email, subject, body_text, html_content=html_content)

email_service = EmailService()