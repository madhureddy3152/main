"""
Scaloz ITSM Enterprise Email Notification Templates (12 Templates).
Optimized for Outlook, Gmail, Apple Mail, and Webmail clients.
"""

EMAIL_STYLES = """
  :root {
    --color-primary: #0B3D91;
    --bg-page: #f4f5f7;
    --bg-card: #f8f9fb;
    --text-main: #333333;
    --text-muted: #6b7280;
    --text-faint: #9ca3af;
  }

  body {
    margin: 0;
    padding: 0;
    background-color: #f4f5f7;
    font-family: 'Segoe UI', Arial, sans-serif;
    color: #333333;
    -webkit-font-smoothing: antialiased;
  }

  table {
    border-collapse: collapse;
    mso-table-lspace: 0pt;
    mso-table-rspace: 0pt;
  }

  .template-block {
    max-width: 600px;
    margin: 0 auto 40px;
  }

  .email-card {
    background-color: #ffffff;
    border-radius: 8px;
    overflow: hidden;
    box-shadow: 0 1px 3px rgba(0,0,0,0.08);
    width: 100%;
    max-width: 600px;
    margin: 0 auto;
    border: 1px solid #e5e7eb;
    box-sizing: border-box;
  }

  .email-header {
    padding: 20px 32px;
    background-color: #0B3D91;
    color: #ffffff;
  }

  .email-header-table {
    width: 100%;
    table-layout: fixed;
  }

  .email-header-title {
    font-size: 18px;
    font-weight: 600;
    color: #ffffff;
    margin: 0;
  }

  .email-header-tag {
    font-size: 13px;
    color: #ffffff;
    text-align: right;
  }

  .email-body {
    padding: 32px;
    font-size: 15px;
    line-height: 1.5;
    color: #333333;
    word-break: break-word;
    overflow-wrap: anywhere;
  }

  .email-body p {
    margin: 0 0 16px;
    line-height: 1.5;
    word-break: break-word;
    overflow-wrap: anywhere;
  }

  .info-card {
    background-color: #f8f9fb;
    border-radius: 8px;
    padding: 16px 20px;
    margin-bottom: 20px;
    font-size: 14px;
    border: 1px solid #eef0f3;
    max-width: 100%;
    box-sizing: border-box;
    overflow: hidden;
  }

  .info-table {
    width: 100%;
    table-layout: fixed;
    border-collapse: collapse;
  }

  .info-table td {
    padding: 6px 0;
    font-size: 14px;
    vertical-align: top;
  }

  .info-table td.label {
    color: #6b7280;
    width: 140px;
    vertical-align: top;
  }

  .info-table td.value {
    color: #333333;
    font-weight: 600;
    word-break: break-word;
    overflow-wrap: anywhere;
    vertical-align: top;
  }

  .badge {
    color: #ffffff;
    background-color: #0B3D91;
    padding: 3px 12px;
    border-radius: 8px;
    font-size: 12px;
    font-weight: 600;
    display: inline-block;
  }

  .text-block {
    background-color: #f8f9fb;
    padding: 14px 16px;
    border-radius: 8px;
    font-size: 14px;
    line-height: 1.6;
    margin-bottom: 24px;
    border: 1px solid #eef0f3;
    color: #333333;
    max-width: 100%;
    box-sizing: border-box;
    word-break: break-word;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }

  .quote-block {
    background-color: #f8f9fb;
    padding: 12px 16px;
    font-size: 14px;
    line-height: 1.6;
    border-left: 4px solid #0B3D91;
    border-radius: 8px;
    margin-bottom: 20px;
    color: #333333;
    max-width: 100%;
    box-sizing: border-box;
    word-break: break-word;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }

  .field-label {
    font-size: 13px;
    color: #6b7280;
    font-weight: 600;
    margin-bottom: 8px;
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }

  .btn {
    display: inline-block;
    padding: 12px 24px;
    color: #ffffff !important;
    background-color: #0B3D91;
    text-decoration: none;
    font-size: 14px;
    font-weight: 600;
    border-radius: 8px;
    text-align: center;
  }

  .btn-outline {
    color: #333333 !important;
    background-color: #ffffff;
    border: 1px solid #d1d5db;
    display: inline-block;
    padding: 12px 24px;
    text-decoration: none;
    font-size: 14px;
    font-weight: 600;
    border-radius: 8px;
    text-align: center;
  }

  .meta-line {
    font-size: 13px;
    color: #6b7280;
    padding: 4px 0;
  }

  .meta-line span.val {
    color: #333333;
    font-weight: 600;
  }

  .email-footer {
    padding: 20px 32px;
    background-color: #f8f9fb;
    border-top: 1px solid #eeeeee;
    font-size: 12px;
    color: #9ca3af;
    line-height: 1.4;
  }

  @media only screen and (max-width: 640px) {
    .template-block { max-width: 92% !important; }
    .email-body { padding: 24px 20px !important; }
    .email-header { padding: 16px 20px !important; }
    .email-footer { padding: 16px 20px !important; }
    .info-table td.label { width: 110px !important; }
    .btn, .btn-outline { display: block !important; width: 100% !important; box-sizing: border-box !important; }
  }
"""

BASE_HTML = """<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Scaloz ITSM Notification</title>
<!--[if mso]>
<style type="text/css">
  body, table, td, p, a, span {{ font-family: 'Segoe UI', Arial, sans-serif !important; }}
</style>
<![endif]-->
<style>
{styles}
</style>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f5f7; font-family: 'Segoe UI', Arial, sans-serif; color: #333333;">
{body}
</body>
</html>"""

TEMPLATES = {
    "CREATED": """
    <div class="email-card" style="background-color: #ffffff; border-radius: 8px; overflow: hidden; width: 100%; max-width: 600px; margin: 0 auto; border: 1px solid #e5e7eb; box-sizing: border-box;">
      <div class="email-header" style="background-color: #0B3D91; padding: 20px 32px;">
        <table class="email-header-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed;">
          <tr>
            <td align="left"><span class="email-header-title" style="font-size: 18px; font-weight: 600; color: #ffffff;">Scaloz ITSM</span></td>
            <td align="right"><span class="email-header-tag" style="font-size: 13px; color: #ffffff;">{createdHeaderTag}</span></td>
          </tr>
        </table>
      </div>
      <div class="email-body" style="padding: 32px; word-break: break-word; overflow-wrap: anywhere;">
        <p style="word-break: break-word; overflow-wrap: anywhere;">Hi <span>{recipientName}</span>,</p>
        <p style="word-break: break-word; overflow-wrap: anywhere;">{createdIntroMessage}</p>

        <div class="info-card" style="background-color: #f8f9fb; border-radius: 8px; padding: 16px 20px; margin-bottom: 20px; border: 1px solid #eef0f3; max-width: 100%; box-sizing: border-box; overflow: hidden;">
          <table class="info-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed; border-collapse: collapse;">
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Incident ID</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">INC-{incidentId}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Reported By</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{reportedBy}</td></tr>
            {reportedForRow}
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Category</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{category}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Title</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{title}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Impact</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{impact}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Urgency</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{urgency}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Priority</td><td class="value" style="padding: 6px 0; vertical-align: top;"><span class="badge" style="background-color: #0B3D91; color: #ffffff; padding: 3px 12px; border-radius: 8px; font-size: 12px; font-weight: 600;">{priority}</span></td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Submitted On</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{submittedOn}</td></tr>
            {slaRows}
          </table>
        </div>

        <div class="field-label" style="font-size: 13px; color: #6b7280; font-weight: 600; margin-bottom: 8px;">Description</div>
        <div class="text-block" style="background-color: #f8f9fb; padding: 14px 16px; border-radius: 8px; font-size: 14px; line-height: 1.6; margin-bottom: 24px; border: 1px solid #eef0f3; max-width: 100%; box-sizing: border-box; word-break: break-word; overflow-wrap: anywhere; white-space: pre-wrap;">{description}</div>

        <div style="margin-top: 24px;">
          <a class="btn" style="background-color: #0B3D91; color: #ffffff; padding: 12px 24px; text-decoration: none; font-size: 14px; font-weight: 600; border-radius: 8px; display: inline-block;" href="{incidentUrl}">{createdActionLabel}</a>
        </div>
      </div>
      <div class="email-footer" style="padding: 20px 32px; background-color: #f8f9fb; border-top: 1px solid #eeeeee; font-size: 12px; color: #9ca3af;">
        This is an automated message from Scaloz ITSM. Please do not reply directly to this email.
      </div>
    </div>
    """,

    "QUEUE_CLAIM": """
    <div class="email-card" style="background-color: #ffffff; border-radius: 8px; overflow: hidden; width: 100%; max-width: 600px; margin: 0 auto; border: 1px solid #e5e7eb; box-sizing: border-box;">
      <div class="email-header" style="background-color: #0B3D91; padding: 20px 32px;">
        <table class="email-header-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed;">
          <tr>
            <td align="left"><span class="email-header-title" style="font-size: 18px; font-weight: 600; color: #ffffff;">Scaloz ITSM</span></td>
            <td align="right"><span class="email-header-tag" style="font-size: 13px; color: #ffffff;">Incident in Queue</span></td>
          </tr>
        </table>
      </div>
      <div class="email-body" style="padding: 32px; word-break: break-word; overflow-wrap: anywhere;">
        <p style="word-break: break-word; overflow-wrap: anywhere;">Hi <span>{recipientName}</span>,</p>
        <p style="word-break: break-word; overflow-wrap: anywhere;">{createdIntroMessage}</p>

        <div class="info-card" style="background-color: #f8f9fb; border-radius: 8px; padding: 16px 20px; margin-bottom: 20px; border: 1px solid #eef0f3; max-width: 100%; box-sizing: border-box; overflow: hidden;">
          <table class="info-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed; border-collapse: collapse;">
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Incident ID</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">INC-{incidentId}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Title</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{title}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Priority</td><td class="value" style="padding: 6px 0; vertical-align: top;"><span class="badge" style="background-color: #0B3D91; color: #ffffff; padding: 3px 12px; border-radius: 8px; font-size: 12px; font-weight: 600;">{priority}</span></td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Assignment Group</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{assignmentGroup}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Category</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{category}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Reported By</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{reportedBy}</td></tr>
            {reportedForRow}
            {slaRows}
          </table>
        </div>

        <div class="field-label" style="font-size: 13px; color: #6b7280; font-weight: 600; margin-bottom: 8px;">Description</div>
        <div class="text-block" style="background-color: #f8f9fb; padding: 14px 16px; border-radius: 8px; font-size: 14px; line-height: 1.6; margin-bottom: 24px; border: 1px solid #eef0f3; max-width: 100%; box-sizing: border-box; word-break: break-word; overflow-wrap: anywhere; white-space: pre-wrap;">{description}</div>

        <div style="margin-top: 24px;">
          <a class="btn" style="background-color: #0B3D91; color: #ffffff; padding: 12px 24px; text-decoration: none; font-size: 14px; font-weight: 600; border-radius: 8px; display: inline-block;" href="{incidentUrl}">{createdActionLabel}</a>
        </div>
      </div>
      <div class="email-footer" style="padding: 20px 32px; background-color: #f8f9fb; border-top: 1px solid #eeeeee; font-size: 12px; color: #9ca3af;">
        This is an automated message from Scaloz ITSM. Please do not reply directly to this email.
      </div>
    </div>
    """,

    "ASSIGNED": """
    <div class="email-card" style="background-color: #ffffff; border-radius: 8px; overflow: hidden; width: 100%; max-width: 600px; margin: 0 auto; border: 1px solid #e5e7eb; box-sizing: border-box;">
      <div class="email-header" style="background-color: #0B3D91; padding: 20px 32px;">
        <table class="email-header-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed;">
          <tr>
            <td align="left"><span class="email-header-title" style="font-size: 18px; font-weight: 600; color: #ffffff;">Scaloz ITSM</span></td>
            <td align="right"><span class="email-header-tag" style="font-size: 13px; color: #ffffff;">Incident Assigned</span></td>
          </tr>
        </table>
      </div>
      <div class="email-body" style="padding: 32px; word-break: break-word; overflow-wrap: anywhere;">
        <p style="word-break: break-word; overflow-wrap: anywhere;">Hi <span>{recipientName}</span>,</p>
        <p style="word-break: break-word; overflow-wrap: anywhere;">{assignedIntroMessage}</p>

        <div class="info-card" style="background-color: #f8f9fb; border-radius: 8px; padding: 16px 20px; margin-bottom: 20px; border: 1px solid #eef0f3; max-width: 100%; box-sizing: border-box; overflow: hidden;">
          <table class="info-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed; border-collapse: collapse;">
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Incident ID</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">INC-{incidentId}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Title</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{title}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Priority</td><td class="value" style="padding: 6px 0; vertical-align: top;"><span class="badge" style="background-color: #0B3D91; color: #ffffff; padding: 3px 12px; border-radius: 8px; font-size: 12px; font-weight: 600;">{priority}</span></td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Category</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{category}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Assigned To</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{agentName}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Assignment Group</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{assignmentGroup}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Reported By</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{reportedBy}</td></tr>
            {reportedForRow}
            {slaRows}
          </table>
        </div>

        <div class="field-label" style="font-size: 13px; color: #6b7280; font-weight: 600; margin-bottom: 8px;">Description</div>
        <div class="text-block" style="background-color: #f8f9fb; padding: 14px 16px; border-radius: 8px; font-size: 14px; line-height: 1.6; margin-bottom: 24px; border: 1px solid #eef0f3; max-width: 100%; box-sizing: border-box; word-break: break-word; overflow-wrap: anywhere; white-space: pre-wrap;">{description}</div>

        <div style="margin-top: 24px;">
          <a class="btn" style="background-color: #0B3D91; color: #ffffff; padding: 12px 24px; text-decoration: none; font-size: 14px; font-weight: 600; border-radius: 8px; display: inline-block;" href="{incidentUrl}">{assignedActionLabel}</a>
        </div>
      </div>
      <div class="email-footer" style="padding: 20px 32px; background-color: #f8f9fb; border-top: 1px solid #eeeeee; font-size: 12px; color: #9ca3af;">
        This is an automated message from Scaloz ITSM. Please do not reply directly to this email.
      </div>
    </div>
    """,

    "RESPONSE": """
    <div class="email-card" style="background-color: #ffffff; border-radius: 8px; overflow: hidden; width: 100%; max-width: 600px; margin: 0 auto; border: 1px solid #e5e7eb; box-sizing: border-box;">
      <div class="email-header" style="background-color: #0B3D91; padding: 20px 32px;">
        <table class="email-header-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed;">
          <tr>
            <td align="left"><span class="email-header-title" style="font-size: 18px; font-weight: 600; color: #ffffff;">Scaloz ITSM</span></td>
            <td align="right"><span class="email-header-tag" style="font-size: 13px; color: #ffffff;">New Response</span></td>
          </tr>
        </table>
      </div>
      <div class="email-body" style="padding: 32px; word-break: break-word; overflow-wrap: anywhere;">
        <p style="word-break: break-word; overflow-wrap: anywhere;">Hi <span>{recipientName}</span>,</p>
        <p style="word-break: break-word; overflow-wrap: anywhere;">{responseIntroMessage}</p>

        <div class="info-card" style="background-color: #f8f9fb; border-radius: 8px; padding: 16px 20px; margin-bottom: 20px; border: 1px solid #eef0f3; max-width: 100%; box-sizing: border-box; overflow: hidden;">
          <table class="info-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed; border-collapse: collapse;">
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Incident ID</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">INC-{incidentId}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Title</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{title}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Status</td><td class="value" style="padding: 6px 0; vertical-align: top;"><span class="badge" style="background-color: #0B3D91; color: #ffffff; padding: 3px 12px; border-radius: 8px; font-size: 12px; font-weight: 600;">{status}</span></td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Agent</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{agentName}</td></tr>
          </table>
        </div>

        <div class="field-label" style="font-size: 13px; color: #6b7280; font-weight: 600; margin-bottom: 8px;">Response</div>
        <div class="quote-block" style="background-color: #f8f9fb; padding: 12px 16px; border-left: 4px solid #0B3D91; border-radius: 8px; margin-bottom: 24px; max-width: 100%; box-sizing: border-box; word-break: break-word; overflow-wrap: anywhere; white-space: pre-wrap;">{responseText}</div>

        <div style="margin-top: 24px;">
          <a class="btn" style="background-color: #0B3D91; color: #ffffff; padding: 12px 24px; text-decoration: none; font-size: 14px; font-weight: 600; border-radius: 8px; display: inline-block;" href="{incidentUrl}">{responseActionLabel}</a>
        </div>
      </div>
      <div class="email-footer" style="padding: 20px 32px; background-color: #f8f9fb; border-top: 1px solid #eeeeee; font-size: 12px; color: #9ca3af;">
        This is an automated message from Scaloz ITSM. Please do not reply directly to this email.
      </div>
    </div>
    """,

    "COMMENT": """
    <div class="email-card" style="background-color: #ffffff; border-radius: 8px; overflow: hidden; width: 100%; max-width: 600px; margin: 0 auto; border: 1px solid #e5e7eb; box-sizing: border-box;">
      <div class="email-header" style="background-color: #0B3D91; padding: 20px 32px;">
        <table class="email-header-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed;">
          <tr>
            <td align="left"><span class="email-header-title" style="font-size: 18px; font-weight: 600; color: #ffffff;">Scaloz ITSM</span></td>
            <td align="right"><span class="email-header-tag" style="font-size: 13px; color: #ffffff;">New Comment</span></td>
          </tr>
        </table>
      </div>
      <div class="email-body" style="padding: 32px; word-break: break-word; overflow-wrap: anywhere;">
        <p style="word-break: break-word; overflow-wrap: anywhere;">Hi <span>{recipientName}</span>,</p>
        <p style="word-break: break-word; overflow-wrap: anywhere;">{commentIntroMessage}</p>

        <div class="info-card" style="background-color: #f8f9fb; border-radius: 8px; padding: 14px 18px; margin-bottom: 16px; border: 1px solid #eef0f3; max-width: 100%; box-sizing: border-box; overflow: hidden;">
          <table class="info-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed; border-collapse: collapse;">
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 4px 0; vertical-align: top;">Incident ID</td><td class="value" style="font-weight: 600; color: #333333; padding: 4px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">INC-{incidentId}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 4px 0; vertical-align: top;">Title</td><td class="value" style="font-weight: 600; color: #333333; padding: 4px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{title}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 4px 0; vertical-align: top;">Status</td><td class="value" style="padding: 4px 0; vertical-align: top;"><span class="badge" style="background-color: #0B3D91; color: #ffffff; padding: 3px 12px; border-radius: 8px; font-size: 12px; font-weight: 600;">{status}</span></td></tr>
          </table>
        </div>

        <div class="quote-block" style="background-color: #f8f9fb; padding: 12px 16px; border-left: 4px solid #0B3D91; border-radius: 8px; margin-bottom: 20px; max-width: 100%; box-sizing: border-box; word-break: break-word; overflow-wrap: anywhere; white-space: pre-wrap;">{commentText}</div>

        <div class="meta-line" style="font-size: 13px; color: #6b7280; padding: 4px 0;">Visibility: <span class="val" style="color: #333333; font-weight: 600;">{visibility}</span></div>
        <div class="meta-line" style="font-size: 13px; color: #6b7280; padding: 4px 0; margin-bottom: 24px;">Added On: <span class="val" style="color: #333333; font-weight: 600;">{addedOn}</span></div>

        <div style="margin-top: 24px;">
          <a class="btn" style="background-color: #0B3D91; color: #ffffff; padding: 12px 24px; text-decoration: none; font-size: 14px; font-weight: 600; border-radius: 8px; display: inline-block;" href="{incidentUrl}">{commentActionLabel}</a>
        </div>
      </div>
      <div class="email-footer" style="padding: 20px 32px; background-color: #f8f9fb; border-top: 1px solid #eeeeee; font-size: 12px; color: #9ca3af;">
        This is an automated message from Scaloz ITSM. Please do not reply directly to this email.
      </div>
    </div>
    """,

    "COMMENT_ATTACHMENT": """
    <div class="email-card" style="background-color: #ffffff; border-radius: 8px; overflow: hidden; width: 100%; max-width: 600px; margin: 0 auto; border: 1px solid #e5e7eb; box-sizing: border-box;">
      <div class="email-header" style="background-color: #0B3D91; padding: 20px 32px;">
        <table class="email-header-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed;">
          <tr>
            <td align="left"><span class="email-header-title" style="font-size: 18px; font-weight: 600; color: #ffffff;">Scaloz ITSM</span></td>
            <td align="right"><span class="email-header-tag" style="font-size: 13px; color: #ffffff;">New Comment</span></td>
          </tr>
        </table>
      </div>
      <div class="email-body" style="padding: 32px; word-break: break-word; overflow-wrap: anywhere;">
        <p style="word-break: break-word; overflow-wrap: anywhere;">Hi <span>{recipientName}</span>,</p>
        <p style="word-break: break-word; overflow-wrap: anywhere;">{commentAttachmentIntroMessage}</p>

        <div class="info-card" style="background-color: #f8f9fb; border-radius: 8px; padding: 14px 18px; margin-bottom: 16px; border: 1px solid #eef0f3; max-width: 100%; box-sizing: border-box; overflow: hidden;">
          <table class="info-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed; border-collapse: collapse;">
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 4px 0; vertical-align: top;">Incident ID</td><td class="value" style="font-weight: 600; color: #333333; padding: 4px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">INC-{incidentId}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 4px 0; vertical-align: top;">Title</td><td class="value" style="font-weight: 600; color: #333333; padding: 4px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{title}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 4px 0; vertical-align: top;">Status</td><td class="value" style="padding: 4px 0; vertical-align: top;"><span class="badge" style="background-color: #0B3D91; color: #ffffff; padding: 3px 12px; border-radius: 8px; font-size: 12px; font-weight: 600;">{status}</span></td></tr>
          </table>
        </div>

        <div class="quote-block" style="background-color: #f8f9fb; padding: 12px 16px; border-left: 4px solid #0B3D91; border-radius: 8px; margin-bottom: 20px; max-width: 100%; box-sizing: border-box; word-break: break-word; overflow-wrap: anywhere; white-space: pre-wrap;">{commentText}</div>

        <div class="meta-line" style="font-size: 13px; color: #6b7280; padding: 4px 0;">Visibility: <span class="val" style="color: #333333; font-weight: 600;">{visibility}</span></div>
        <div class="meta-line" style="font-size: 13px; color: #6b7280; padding: 4px 0; margin-bottom: 24px;">Added On: <span class="val" style="color: #333333; font-weight: 600;">{addedOn}</span></div>

        <div style="margin-top: 24px;">
          <a class="btn" style="background-color: #0B3D91; color: #ffffff; padding: 12px 24px; text-decoration: none; font-size: 14px; font-weight: 600; border-radius: 8px; display: inline-block;" href="{incidentUrl}">{commentAttachmentActionLabel}</a>
        </div>
      </div>
      <div class="email-footer" style="padding: 20px 32px; background-color: #f8f9fb; border-top: 1px solid #eeeeee; font-size: 12px; color: #9ca3af;">
        This is an automated message from Scaloz ITSM. Please do not reply directly to this email.
      </div>
    </div>
    """,

    "ON_HOLD": """
    <div class="email-card" style="background-color: #ffffff; border-radius: 8px; overflow: hidden; width: 100%; max-width: 600px; margin: 0 auto; border: 1px solid #e5e7eb; box-sizing: border-box;">
      <div class="email-header" style="background-color: #0B3D91; padding: 20px 32px;">
        <table class="email-header-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed;">
          <tr>
            <td align="left"><span class="email-header-title" style="font-size: 18px; font-weight: 600; color: #ffffff;">Scaloz ITSM</span></td>
            <td align="right"><span class="email-header-tag" style="font-size: 13px; color: #ffffff;">Incident On Hold</span></td>
          </tr>
        </table>
      </div>
      <div class="email-body" style="padding: 32px; word-break: break-word; overflow-wrap: anywhere;">
        <p style="word-break: break-word; overflow-wrap: anywhere;">Hi <span>{recipientName}</span>,</p>
        <p style="word-break: break-word; overflow-wrap: anywhere;">{onHoldIntroMessage}</p>

        <div class="info-card" style="background-color: #f8f9fb; border-radius: 8px; padding: 16px 20px; margin-bottom: 20px; border: 1px solid #eef0f3; max-width: 100%; box-sizing: border-box; overflow: hidden;">
          <table class="info-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed; border-collapse: collapse;">
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Incident ID</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">INC-{incidentId}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Title</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{title}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Status</td><td class="value" style="padding: 6px 0; vertical-align: top;"><span class="badge" style="background-color: #0B3D91; color: #ffffff; padding: 3px 12px; border-radius: 8px; font-size: 12px; font-weight: 600;">On Hold</span></td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Hold Reason</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{holdReason}</td></tr>
            {holdReasonDetailsBlock}
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Placed On Hold By</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{actionActorName}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Assigned Engineer</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{agentName}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">On Hold Since</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{holdStartedOn}</td></tr>
            {slaRows}
          </table>
        </div>

        {holdNoticeBlock}

        <div style="margin-top: 24px;">
          <a class="btn" style="background-color: #0B3D91; color: #ffffff; padding: 12px 24px; text-decoration: none; font-size: 14px; font-weight: 600; border-radius: 8px; display: inline-block;" href="{incidentUrl}">{onHoldActionLabel}</a>
        </div>
      </div>
      <div class="email-footer" style="padding: 20px 32px; background-color: #f8f9fb; border-top: 1px solid #eeeeee; font-size: 12px; color: #9ca3af;">
        This is an automated message from Scaloz ITSM. Please do not reply directly to this email.
      </div>
    </div>
    """,

    "INFO_REQUESTED": """
    <div class="email-card" style="background-color: #ffffff; border-radius: 8px; overflow: hidden; width: 100%; max-width: 600px; margin: 0 auto; border: 1px solid #e5e7eb; box-sizing: border-box;">
      <div class="email-header" style="background-color: #0B3D91; padding: 20px 32px;">
        <table class="email-header-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed;">
          <tr>
            <td align="left"><span class="email-header-title" style="font-size: 18px; font-weight: 600; color: #ffffff;">Scaloz ITSM</span></td>
            <td align="right"><span class="email-header-tag" style="font-size: 13px; color: #ffffff;">{infoRequestedHeaderTag}</span></td>
          </tr>
        </table>
      </div>
      <div class="email-body" style="padding: 32px; word-break: break-word; overflow-wrap: anywhere;">
        <p style="word-break: break-word; overflow-wrap: anywhere;">Hi <span>{recipientName}</span>,</p>
        <p style="word-break: break-word; overflow-wrap: anywhere;">{infoRequestedIntro}</p>

        <div class="info-card" style="background-color: #f8f9fb; border-radius: 8px; padding: 16px 20px; margin-bottom: 20px; border: 1px solid #eef0f3; max-width: 100%; box-sizing: border-box; overflow: hidden;">
          <table class="info-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed; border-collapse: collapse;">
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Incident ID</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">INC-{incidentId}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Title</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{title}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Status</td><td class="value" style="padding: 6px 0; vertical-align: top;"><span class="badge" style="background-color: #0B3D91; color: #ffffff; padding: 3px 12px; border-radius: 8px; font-size: 12px; font-weight: 600;">Waiting for Customer</span></td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Requested By</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{infoRequestedBy}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Requested On</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{requestedOn}</td></tr>
          </table>
        </div>

        <div class="field-label" style="font-size: 13px; color: #6b7280; font-weight: 600; margin-bottom: 8px;">{infoRequestedSectionLabel}</div>
        <div class="quote-block" style="background-color: #f8f9fb; padding: 12px 16px; border-left: 4px solid #0B3D91; border-radius: 8px; margin-bottom: 20px; max-width: 100%; box-sizing: border-box; word-break: break-word; overflow-wrap: anywhere; white-space: pre-wrap;">{messageToCustomer}</div>

        {infoRequestedNoticeBlock}

        {infoRequestedActionButton}
      </div>
      <div class="email-footer" style="padding: 20px 32px; background-color: #f8f9fb; border-top: 1px solid #eeeeee; font-size: 12px; color: #9ca3af;">
        This is an automated message from Scaloz ITSM. Please do not reply directly to this email.
      </div>
    </div>
    """,

    "SLA_WARNING": """
    <div class="email-card" style="background-color: #ffffff; border-radius: 8px; overflow: hidden; width: 100%; max-width: 600px; margin: 0 auto; border: 1px solid #e5e7eb; box-sizing: border-box;">
      <div class="email-header" style="background-color: #0B3D91; padding: 20px 32px;">
        <table class="email-header-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed;">
          <tr>
            <td align="left"><span class="email-header-title" style="font-size: 18px; font-weight: 600; color: #ffffff;">Scaloz ITSM</span></td>
            <td align="right"><span class="email-header-tag" style="font-size: 13px; color: #ffffff;">⚠ SLA Warning</span></td>
          </tr>
        </table>
      </div>
      <div class="email-body" style="padding: 32px; word-break: break-word; overflow-wrap: anywhere;">
        <p style="word-break: break-word; overflow-wrap: anywhere;">Hi <span>{recipientName}</span>,</p>
        <p style="word-break: break-word; overflow-wrap: anywhere;">{slaWarningIntroMessage}</p>

        <div class="info-card" style="background-color: #f8f9fb; border-radius: 8px; padding: 16px 20px; margin-bottom: 20px; border: 1px solid #eef0f3; max-width: 100%; box-sizing: border-box; overflow: hidden;">
          <table class="info-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed; border-collapse: collapse;">
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Incident ID</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">INC-{incidentId}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Title</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{title}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Priority</td><td class="value" style="padding: 6px 0; vertical-align: top;"><span class="badge" style="background-color: #0B3D91; color: #ffffff; padding: 3px 12px; border-radius: 8px; font-size: 12px; font-weight: 600;">{priority}</span></td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">SLA Type</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{slaType}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Response SLA</td><td class="value" style="font-weight: 600; color: #0B3D91; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{responseSlaDue}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Resolution SLA</td><td class="value" style="font-weight: 600; color: #0B3D91; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{resolutionSlaDue}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Time Remaining</td><td class="value" style="color: #0B3D91; font-weight: 700; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{timeRemaining}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">SLA Due At</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{slaDueAt}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Assigned To</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{agentName}</td></tr>
          </table>
        </div>

        <p style="font-size: 13px; color: #6b7280;">{slaWarningGuidanceMessage}</p>

        <div style="margin-top: 24px;">
          <a class="btn" style="background-color: #0B3D91; color: #ffffff; padding: 12px 24px; text-decoration: none; font-size: 14px; font-weight: 600; border-radius: 8px; display: inline-block;" href="{incidentUrl}">{slaWarningActionLabel}</a>
        </div>
      </div>
      <div class="email-footer" style="padding: 20px 32px; background-color: #f8f9fb; border-top: 1px solid #eeeeee; font-size: 12px; color: #9ca3af;">
        This is an automated message from Scaloz ITSM. Please do not reply directly to this email.
      </div>
    </div>
    """,

    "SLA_BREACHED": """
    <div class="email-card" style="background-color: #ffffff; border-radius: 8px; overflow: hidden; width: 100%; max-width: 600px; margin: 0 auto; border: 1px solid #e5e7eb; box-sizing: border-box;">
      <div class="email-header" style="background-color: #0B3D91; padding: 20px 32px;">
        <table class="email-header-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed;">
          <tr>
            <td align="left"><span class="email-header-title" style="font-size: 18px; font-weight: 600; color: #ffffff;">Scaloz ITSM</span></td>
            <td align="right"><span class="email-header-tag" style="font-size: 13px; color: #ffffff;">🚨 SLA Breached</span></td>
          </tr>
        </table>
      </div>
      <div class="email-body" style="padding: 32px; word-break: break-word; overflow-wrap: anywhere;">
        <p style="word-break: break-word; overflow-wrap: anywhere;">Hi <span>{recipientName}</span>,</p>
        <p style="word-break: break-word; overflow-wrap: anywhere;">{slaBreachedIntroMessage}</p>

        <div class="info-card" style="background-color: #f8f9fb; border-radius: 8px; padding: 16px 20px; margin-bottom: 20px; border: 1px solid #eef0f3; max-width: 100%; box-sizing: border-box; overflow: hidden;">
          <table class="info-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed; border-collapse: collapse;">
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Incident ID</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">INC-{incidentId}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Title</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{title}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Priority</td><td class="value" style="padding: 6px 0; vertical-align: top;"><span class="badge" style="background-color: #0B3D91; color: #ffffff; padding: 3px 12px; border-radius: 8px; font-size: 12px; font-weight: 600;">{priority}</span></td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">SLA Type</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{slaType}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Response SLA</td><td class="value" style="font-weight: 600; color: #0B3D91; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{responseSlaDue}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Resolution SLA</td><td class="value" style="font-weight: 600; color: #0B3D91; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{resolutionSlaDue}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">SLA Due At</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{slaDueAt}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Breached By</td><td class="value" style="color: #0B3D91; font-weight: 700; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{breachedByDuration}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Assigned To</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{agentName}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Assignment Group</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{assignmentGroup}</td></tr>
          </table>
        </div>

        <p style="font-size: 13px; color: #6b7280;">{slaBreachedGuidanceMessage}</p>

        <div style="margin-top: 24px;">
          <a class="btn" style="background-color: #0B3D91; color: #ffffff; padding: 12px 24px; text-decoration: none; font-size: 14px; font-weight: 600; border-radius: 8px; display: inline-block;" href="{incidentUrl}">{slaBreachedActionLabel}</a>
        </div>
      </div>
      <div class="email-footer" style="padding: 20px 32px; background-color: #f8f9fb; border-top: 1px solid #eeeeee; font-size: 12px; color: #9ca3af;">
        This is an automated message from Scaloz ITSM. Please do not reply directly to this email.
      </div>
    </div>
    """,

    "RESOLVED": """
    <div class="email-card" style="background-color: #ffffff; border-radius: 8px; overflow: hidden; width: 100%; max-width: 600px; margin: 0 auto; border: 1px solid #e5e7eb; box-sizing: border-box;">
      <div class="email-header" style="background-color: #0B3D91; padding: 20px 32px;">
        <table class="email-header-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed;">
          <tr>
            <td align="left"><span class="email-header-title" style="font-size: 18px; font-weight: 600; color: #ffffff;">Scaloz ITSM</span></td>
            <td align="right"><span class="email-header-tag" style="font-size: 13px; color: #ffffff;">Incident Resolved</span></td>
          </tr>
        </table>
      </div>
      <div class="email-body" style="padding: 32px; word-break: break-word; overflow-wrap: anywhere;">
        <p style="word-break: break-word; overflow-wrap: anywhere;">Hi <span>{recipientName}</span>,</p>
        <p style="word-break: break-word; overflow-wrap: anywhere;">{resolvedIntroMessage}</p>

        <div class="info-card" style="background-color: #f8f9fb; border-radius: 8px; padding: 16px 20px; margin-bottom: 20px; border: 1px solid #eef0f3; max-width: 100%; box-sizing: border-box; overflow: hidden;">
          <table class="info-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed; border-collapse: collapse;">
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Incident ID</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">INC-{incidentId}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Title</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{title}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Priority</td><td class="value" style="padding: 6px 0; vertical-align: top;"><span class="badge" style="background-color: #0B3D91; color: #ffffff; padding: 3px 12px; border-radius: 8px; font-size: 12px; font-weight: 600;">{priority}</span></td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Status</td><td class="value" style="padding: 6px 0; vertical-align: top;"><span class="badge" style="background-color: #0B3D91; color: #ffffff; padding: 3px 12px; border-radius: 8px; font-size: 12px; font-weight: 600;">Resolved</span></td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Assignment Group</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{assignmentGroup}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Reported By</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{reportedBy}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Resolution Code</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{resolutionCode}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Root Cause</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{rootCause}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Resolved By</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{resolvedByContact}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Resolved On</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{resolvedOn}</td></tr>
          </table>
        </div>

        <div class="field-label" style="font-size: 13px; color: #6b7280; font-weight: 600; margin-bottom: 8px;">Resolution Summary</div>
        <div class="text-block" style="background-color: #f8f9fb; padding: 14px 16px; border-radius: 8px; font-size: 14px; line-height: 1.6; margin-bottom: 24px; border: 1px solid #eef0f3; max-width: 100%; box-sizing: border-box; word-break: break-word; overflow-wrap: anywhere; white-space: pre-wrap;">{resolutionSummary}</div>

        {resolvedClosingNotice}

        {resolvedActionButtons}
      </div>
      <div class="email-footer" style="padding: 20px 32px; background-color: #f8f9fb; border-top: 1px solid #eeeeee; font-size: 12px; color: #9ca3af;">
        This is an automated message from Scaloz ITSM. Please do not reply directly to this email.
      </div>
    </div>
    """,

    "CLOSED": """
    <div class="email-card" style="background-color: #ffffff; border-radius: 8px; overflow: hidden; width: 100%; max-width: 600px; margin: 0 auto; border: 1px solid #e5e7eb; box-sizing: border-box;">
      <div class="email-header" style="background-color: #0B3D91; padding: 20px 32px;">
        <table class="email-header-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed;">
          <tr>
            <td align="left"><span class="email-header-title" style="font-size: 18px; font-weight: 600; color: #ffffff;">Scaloz ITSM</span></td>
            <td align="right"><span class="email-header-tag" style="font-size: 13px; color: #ffffff;">Incident Closed</span></td>
          </tr>
        </table>
      </div>
      <div class="email-body" style="padding: 32px; word-break: break-word; overflow-wrap: anywhere;">
        <p style="word-break: break-word; overflow-wrap: anywhere;">Hi <span>{recipientName}</span>,</p>
        <p style="word-break: break-word; overflow-wrap: anywhere;">{closedIntroMessage}</p>

        <div class="info-card" style="background-color: #f8f9fb; border-radius: 8px; padding: 16px 20px; margin-bottom: 20px; border: 1px solid #eef0f3; max-width: 100%; box-sizing: border-box; overflow: hidden;">
          <table class="info-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed; border-collapse: collapse;">
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Incident ID</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">INC-{incidentId}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Title</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{title}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Status</td><td class="value" style="padding: 6px 0; vertical-align: top;"><span class="badge" style="background-color: #0B3D91; color: #ffffff; padding: 3px 12px; border-radius: 8px; font-size: 12px; font-weight: 600;">Closed</span></td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Resolved By</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{resolvedByContact}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Closed On</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{closedOn}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Total Duration</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{totalDuration}</td></tr>
          </table>
        </div>

        <div class="field-label" style="font-size: 13px; color: #6b7280; font-weight: 600; margin-bottom: 8px;">Resolution Summary</div>
        <div class="text-block" style="background-color: #f8f9fb; padding: 14px 16px; border-radius: 8px; font-size: 14px; line-height: 1.6; margin-bottom: 24px; border: 1px solid #eef0f3; max-width: 100%; box-sizing: border-box; word-break: break-word; overflow-wrap: anywhere; white-space: pre-wrap;">{resolutionSummary}</div>

        <div style="margin-top: 24px;">
          <a class="btn" style="background-color: #0B3D91; color: #ffffff; padding: 12px 24px; text-decoration: none; font-size: 14px; font-weight: 600; border-radius: 8px; display: inline-block;" href="{incidentUrl}">{closedActionLabel}</a>
        </div>
      </div>
      <div class="email-footer" style="padding: 20px 32px; background-color: #f8f9fb; border-top: 1px solid #eeeeee; font-size: 12px; color: #9ca3af;">
        This is an automated message from Scaloz ITSM. Please do not reply directly to this email.
      </div>
    </div>
    """,

    "REOPENED": """
    <div class="email-card" style="background-color: #ffffff; border-radius: 8px; overflow: hidden; width: 100%; max-width: 600px; margin: 0 auto; border: 1px solid #e5e7eb; box-sizing: border-box;">
      <div class="email-header" style="background-color: #0B3D91; padding: 20px 32px;">
        <table class="email-header-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed;">
          <tr>
            <td align="left"><span class="email-header-title" style="font-size: 18px; font-weight: 600; color: #ffffff;">Scaloz ITSM</span></td>
            <td align="right"><span class="email-header-tag" style="font-size: 13px; color: #ffffff;">Incident Reopened</span></td>
          </tr>
        </table>
      </div>
      <div class="email-body" style="padding: 32px; word-break: break-word; overflow-wrap: anywhere;">
        <p style="word-break: break-word; overflow-wrap: anywhere;">Hi <span>{recipientName}</span>,</p>
        <p style="word-break: break-word; overflow-wrap: anywhere;">{reopenedIntroMessage}</p>

        <div class="info-card" style="background-color: #f8f9fb; border-radius: 8px; padding: 16px 20px; margin-bottom: 20px; border: 1px solid #eef0f3; max-width: 100%; box-sizing: border-box; overflow: hidden;">
          <table class="info-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed; border-collapse: collapse;">
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Incident ID</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">INC-{incidentId}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Title</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{title}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Status</td><td class="value" style="padding: 6px 0; vertical-align: top;"><span class="badge" style="background-color: #0B3D91; color: #ffffff; padding: 3px 12px; border-radius: 8px; font-size: 12px; font-weight: 600;">Reopened</span></td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Reopen Reason</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{reopenReason}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Reopened By</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{reopenedBy}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Reopened On</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{reopenedOn}</td></tr>
          </table>
        </div>

        <div class="field-label" style="font-size: 13px; color: #6b7280; font-weight: 600; margin-bottom: 8px;">Additional Details / Comment</div>
        <div class="quote-block" style="background-color: #f8f9fb; padding: 12px 16px; border-left: 4px solid #0B3D91; border-radius: 8px; margin-bottom: 20px; max-width: 100%; box-sizing: border-box; word-break: break-word; overflow-wrap: anywhere; white-space: pre-wrap;">{reopenComment}</div>

        {reopenNoticeBlock}

        <div style="margin-top: 24px;">
          <a class="btn" style="background-color: #0B3D91; color: #ffffff; padding: 12px 24px; text-decoration: none; font-size: 14px; font-weight: 600; border-radius: 8px; display: inline-block;" href="{incidentUrl}">{reopenedActionLabel}</a>
        </div>
      </div>
      <div class="email-footer" style="padding: 20px 32px; background-color: #f8f9fb; border-top: 1px solid #eeeeee; font-size: 12px; color: #9ca3af;">
        This is an automated message from Scaloz ITSM. Please do not reply directly to this email.
      </div>
    </div>
    """,

    "TRANSFER": """
    <div class="email-card" style="background-color: #ffffff; border-radius: 8px; overflow: hidden; width: 100%; max-width: 600px; margin: 0 auto; border: 1px solid #e5e7eb; box-sizing: border-box;">
      <div class="email-header" style="background-color: #0B3D91; padding: 20px 32px;">
        <table class="email-header-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed;">
          <tr>
            <td align="left"><span class="email-header-title" style="font-size: 18px; font-weight: 600; color: #ffffff;">Scaloz ITSM</span></td>
            <td align="right"><span class="email-header-tag" style="font-size: 13px; color: #ffffff;">Incident Transferred</span></td>
          </tr>
        </table>
      </div>
      <div class="email-body" style="padding: 32px; word-break: break-word; overflow-wrap: anywhere;">
        <p style="word-break: break-word; overflow-wrap: anywhere;">Hi <span>{recipientName}</span>,</p>
        <p style="word-break: break-word; overflow-wrap: anywhere;">{transferIntroMessage}</p>

        <div class="info-card" style="background-color: #f8f9fb; border-radius: 8px; padding: 16px 20px; margin-bottom: 20px; border: 1px solid #eef0f3; max-width: 100%; box-sizing: border-box; overflow: hidden;">
          <table class="info-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed; border-collapse: collapse;">
            <tr><td class="label" style="color: #6b7280; width: 160px; padding: 6px 0; vertical-align: top;">Incident ID</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">INC-{incidentId}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 160px; padding: 6px 0; vertical-align: top;">Title</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{title}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 160px; padding: 6px 0; vertical-align: top;">Source Group</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{sourceGroup}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 160px; padding: 6px 0; vertical-align: top;">Target Group</td><td class="value" style="font-weight: 600; color: #0B3D91; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{targetGroup}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 160px; padding: 6px 0; vertical-align: top;">Previous Assigned Agent</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{previousAgent}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 160px; padding: 6px 0; vertical-align: top;">New Assigned Agent</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{newAgent}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 160px; padding: 6px 0; vertical-align: top;">Transfer Initiated By</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{transferInitiator}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 160px; padding: 6px 0; vertical-align: top;">Transfer Date &amp; Time</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{transferTimestamp}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 160px; padding: 6px 0; vertical-align: top;">Current Status</td><td class="value" style="padding: 6px 0; vertical-align: top;"><span class="badge" style="background-color: #0B3D91; color: #ffffff; padding: 3px 12px; border-radius: 8px; font-size: 12px; font-weight: 600;">{status}</span></td></tr>
          </table>
        </div>

        <div class="field-label" style="font-size: 13px; color: #6b7280; font-weight: 600; margin-bottom: 8px;">Transfer Reason</div>
        <div class="text-block" style="background-color: #f8f9fb; padding: 14px 16px; border-radius: 8px; font-size: 14px; line-height: 1.6; margin-bottom: 20px; border: 1px solid #eef0f3; max-width: 100%; box-sizing: border-box; word-break: break-word; overflow-wrap: anywhere; white-space: pre-wrap;">{transferReason}</div>

        {transferGuidanceBlock}

        <div style="margin-top: 24px;">
          <a class="btn" style="background-color: #0B3D91; color: #ffffff; padding: 12px 24px; text-decoration: none; font-size: 14px; font-weight: 600; border-radius: 8px; display: inline-block;" href="{incidentUrl}">{transferActionLabel}</a>
        </div>
      </div>
      <div class="email-footer" style="padding: 20px 32px; background-color: #f8f9fb; border-top: 1px solid #eeeeee; font-size: 12px; color: #9ca3af;">
        This is an automated message from Scaloz ITSM. Please do not reply directly to this email.
      </div>
    </div>
    """,

    "ESCALATION": """
    <div class="email-card" style="background-color: #ffffff; border-radius: 8px; overflow: hidden; width: 100%; max-width: 600px; margin: 0 auto; border: 1px solid #e5e7eb; box-sizing: border-box;">
      <div class="email-header" style="background-color: #0B3D91; padding: 20px 32px;">
        <table class="email-header-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed;">
          <tr>
            <td align="left"><span class="email-header-title" style="font-size: 18px; font-weight: 600; color: #ffffff;">Scaloz ITSM</span></td>
            <td align="right"><span class="email-header-tag" style="font-size: 13px; color: #ffffff;">Incident Escalated</span></td>
          </tr>
        </table>
      </div>
      <div class="email-body" style="padding: 32px; word-break: break-word; overflow-wrap: anywhere;">
        <p style="word-break: break-word; overflow-wrap: anywhere;">Hi <span>{recipientName}</span>,</p>
        <p style="word-break: break-word; overflow-wrap: anywhere;">{escalationIntroMessage}</p>

        <div class="info-card" style="background-color: #f8f9fb; border-radius: 8px; padding: 16px 20px; margin-bottom: 20px; border: 1px solid #eef0f3; max-width: 100%; box-sizing: border-box; overflow: hidden;">
          <table class="info-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed; border-collapse: collapse;">
            <tr><td class="label" style="color: #6b7280; width: 160px; padding: 6px 0; vertical-align: top;">Incident ID</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">INC-{incidentId}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 160px; padding: 6px 0; vertical-align: top;">Title</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{title}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 160px; padding: 6px 0; vertical-align: top;">Priority</td><td class="value" style="padding: 6px 0; vertical-align: top;"><span class="badge" style="background-color: #0B3D91; color: #ffffff; padding: 3px 12px; border-radius: 8px; font-size: 12px; font-weight: 600;">{priority}</span></td></tr>
            <tr><td class="label" style="color: #6b7280; width: 160px; padding: 6px 0; vertical-align: top;">Escalation Level</td><td class="value" style="font-weight: 600; color: #0B3D91; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{escalationLevel}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 160px; padding: 6px 0; vertical-align: top;">Current Group</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{assignmentGroup}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 160px; padding: 6px 0; vertical-align: top;">Assigned Agent</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{agentName}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 160px; padding: 6px 0; vertical-align: top;">Escalated By</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{escalationInitiator}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 160px; padding: 6px 0; vertical-align: top;">Escalated Date &amp; Time</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{escalatedOn}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 160px; padding: 6px 0; vertical-align: top;">Required Next Action</td><td class="value" style="font-weight: 600; color: #0B3D91; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{nextAction}</td></tr>
          </table>
        </div>

        <div class="field-label" style="font-size: 13px; color: #6b7280; font-weight: 600; margin-bottom: 8px;">Escalation Reason</div>
        <div class="text-block" style="background-color: #f8f9fb; padding: 14px 16px; border-radius: 8px; font-size: 14px; line-height: 1.6; margin-bottom: 24px; border: 1px solid #eef0f3; max-width: 100%; box-sizing: border-box; word-break: break-word; overflow-wrap: anywhere; white-space: pre-wrap;">{escalationReason}</div>

        <div style="margin-top: 24px;">
          <a class="btn" style="background-color: #0B3D91; color: #ffffff; padding: 12px 24px; text-decoration: none; font-size: 14px; font-weight: 600; border-radius: 8px; display: inline-block;" href="{incidentUrl}">{escalationActionLabel}</a>
        </div>
      </div>
      <div class="email-footer" style="padding: 20px 32px; background-color: #f8f9fb; border-top: 1px solid #eeeeee; font-size: 12px; color: #9ca3af;">
        This is an automated message from Scaloz ITSM. Please do not reply directly to this email.
      </div>
    </div>
    """,

    "AUTO_CLOSED": """
    <div class="email-card" style="background-color: #ffffff; border-radius: 8px; overflow: hidden; width: 100%; max-width: 600px; margin: 0 auto; border: 1px solid #e5e7eb; box-sizing: border-box;">
      <div class="email-header" style="background-color: #0B3D91; padding: 20px 32px;">
        <table class="email-header-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed;">
          <tr>
            <td align="left"><span class="email-header-title" style="font-size: 18px; font-weight: 600; color: #ffffff;">Scaloz ITSM</span></td>
            <td align="right"><span class="email-header-tag" style="font-size: 13px; color: #ffffff;">Incident Automatically Closed</span></td>
          </tr>
        </table>
      </div>
      <div class="email-body" style="padding: 32px; word-break: break-word; overflow-wrap: anywhere;">
        <p style="word-break: break-word; overflow-wrap: anywhere;">Hi <span>{recipientName}</span>,</p>
        <p style="word-break: break-word; overflow-wrap: anywhere;">{autoClosedIntroMessage}</p>

        <div class="info-card" style="background-color: #f8f9fb; border-radius: 8px; padding: 16px 20px; margin-bottom: 20px; border: 1px solid #eef0f3; max-width: 100%; box-sizing: border-box; overflow: hidden;">
          <table class="info-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed; border-collapse: collapse;">
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Incident ID</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">INC-{incidentId}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Title</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{title}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Status</td><td class="value" style="padding: 6px 0; vertical-align: top;"><span class="badge" style="background-color: #0B3D91; color: #ffffff; padding: 3px 12px; border-radius: 8px; font-size: 12px; font-weight: 600;">Closed</span></td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Closed By</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">System (Automatic System Action)</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Resolved By</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{resolvedByContact}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Closed On</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{closedOn}</td></tr>
          </table>
        </div>

        <div class="field-label" style="font-size: 13px; color: #6b7280; font-weight: 600; margin-bottom: 8px;">Resolution Summary</div>
        <div class="text-block" style="background-color: #f8f9fb; padding: 14px 16px; border-radius: 8px; font-size: 14px; line-height: 1.6; margin-bottom: 24px; border: 1px solid #eef0f3; max-width: 100%; box-sizing: border-box; word-break: break-word; overflow-wrap: anywhere; white-space: pre-wrap;">{resolutionSummary}</div>

        <div style="margin-top: 24px;">
          <a class="btn" style="background-color: #0B3D91; color: #ffffff; padding: 12px 24px; text-decoration: none; font-size: 14px; font-weight: 600; border-radius: 8px; display: inline-block;" href="{incidentUrl}">{autoClosedActionLabel}</a>
        </div>
      </div>
      <div class="email-footer" style="padding: 20px 32px; background-color: #f8f9fb; border-top: 1px solid #eeeeee; font-size: 12px; color: #9ca3af;">
        This is an automated message from Scaloz ITSM. Please do not reply directly to this email.
      </div>
    </div>
    """,

    "WORK_RESUMED": """
    <div class="email-card" style="background-color: #ffffff; border-radius: 8px; overflow: hidden; width: 100%; max-width: 600px; margin: 0 auto; border: 1px solid #e5e7eb; box-sizing: border-box;">
      <div class="email-header" style="background-color: #0B3D91; padding: 20px 32px;">
        <table class="email-header-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed;">
          <tr>
            <td align="left"><span class="email-header-title" style="font-size: 18px; font-weight: 600; color: #ffffff;">Scaloz ITSM</span></td>
            <td align="right"><span class="email-header-tag" style="font-size: 13px; color: #ffffff;">Work Resumed</span></td>
          </tr>
        </table>
      </div>
      <div class="email-body" style="padding: 32px; word-break: break-word; overflow-wrap: anywhere;">
        <p style="word-break: break-word; overflow-wrap: anywhere;">Hi <span>{recipientName}</span>,</p>
        <p style="word-break: break-word; overflow-wrap: anywhere;">{workResumedIntroMessage}</p>

        <div class="info-card" style="background-color: #f8f9fb; border-radius: 8px; padding: 16px 20px; margin-bottom: 20px; border: 1px solid #eef0f3; max-width: 100%; box-sizing: border-box; overflow: hidden;">
          <table class="info-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="width: 100%; table-layout: fixed; border-collapse: collapse;">
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Incident ID</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">INC-{incidentId}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Title</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{title}</td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Status</td><td class="value" style="padding: 6px 0; vertical-align: top;"><span class="badge" style="background-color: #0B3D91; color: #ffffff; padding: 3px 12px; border-radius: 8px; font-size: 12px; font-weight: 600;">In Progress</span></td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Priority</td><td class="value" style="padding: 6px 0; vertical-align: top;"><span class="badge" style="background-color: #0B3D91; color: #ffffff; padding: 3px 12px; border-radius: 8px; font-size: 12px; font-weight: 600;">{priority}</span></td></tr>
            <tr><td class="label" style="color: #6b7280; width: 140px; padding: 6px 0; vertical-align: top;">Assigned Engineer</td><td class="value" style="font-weight: 600; color: #333333; padding: 6px 0; word-break: break-word; overflow-wrap: anywhere; vertical-align: top;">{agentName}</td></tr>
            {slaRows}
          </table>
        </div>

        {workResumedNoticeBlock}

        <div style="margin-top: 24px;">
          <a class="btn" style="background-color: #0B3D91; color: #ffffff; padding: 12px 24px; text-decoration: none; font-size: 14px; font-weight: 600; border-radius: 8px; display: inline-block;" href="{incidentUrl}">{workResumedActionLabel}</a>
        </div>
      </div>
      <div class="email-footer" style="padding: 20px 32px; background-color: #f8f9fb; border-top: 1px solid #eeeeee; font-size: 12px; color: #9ca3af;">
        This is an automated message from Scaloz ITSM. Please do not reply directly to this email.
      </div>
    </div>
    """,
}

