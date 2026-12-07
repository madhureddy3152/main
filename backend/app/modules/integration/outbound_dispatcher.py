import hmac
import hashlib
import json
import time
import uuid
import logging
from datetime import datetime, timedelta
from typing import Optional, Dict, Any, List
from uuid import UUID
import httpx
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.db.session import SessionLocal
from app.modules.integration.models import WebhookSubscription, WebhookDeliveryLog, IntegrationCorrelation, Integration
from app.modules.integration.security import sanitize_headers

logger = logging.getLogger("outbound_dispatcher")


def _compute_hmac_signature(secret: str, body_bytes: bytes) -> str:
    """Computes HMAC-SHA256 hex digest for outbound webhook signing."""
    mac = hmac.new(secret.encode("utf-8"), msg=body_bytes, digestmod=hashlib.sha256)
    return mac.hexdigest()


def _event_matches_subscription(sub_events: Optional[List[str]], event_type: str) -> bool:
    """
    Matches canonical event_type against a subscription's configured triggers.
    Treat incident lifecycle/assignment updates as matching 'incident.updated' as well
    as their exact dot-notation event name.
    """
    if not sub_events:
        return False
    if "*" in sub_events or event_type in sub_events:
        return True
    if "incident.updated" in sub_events and event_type in {
        "incident.assigned",
        "incident.reassigned",
        "incident.group_transferred",
        "incident.manager_transferred",
        "incident.escalated",
        "incident.put_on_hold",
        "incident.information_requested",
        "incident.work_resumed",
        "incident.reopened",
    }:
        return True
    return False


def evaluate_subscription_filters(filters: Optional[Dict[str, Any]], data: Dict[str, Any]) -> bool:
    """
    Checks if an outbound event's ticket data matches the subscription's filter criteria.
    Empty or missing filters match all events.
    """
    if not filters or not isinstance(filters, dict):
        return True

    for field, expected in filters.items():
        actual = data.get(field)
        if expected is None:
            continue
        if isinstance(expected, list):
            expected_set = {str(x).strip().lower() for x in expected}
            if str(actual).strip().lower() not in expected_set:
                return False
        else:
            if str(actual).strip().lower() != str(expected).strip().lower():
                return False

    return True


class OutboundWebhookDispatcher:

    def dispatch_event(
        self,
        db: Session,
        event_type: str,
        ticket_data: Dict[str, Any],
        msp_id: Optional[UUID] = None,
        customer_id: Optional[UUID] = None,
        integration_id: Optional[UUID] = None,
        sync: bool = False
    ):
        """
        Broadcasting hub for outbound webhook notifications.
        Correlation-aware: routes incident updates specifically to the external application(s)
        that created or contributed to the incident (e.g. Hire, Security).
        """
        parsed_ticket_uuid = None
        if hasattr(ticket_data, "__table__") or hasattr(ticket_data, "ticket_number"):
            # Ticket ORM model passed directly
            parsed_ticket_uuid = getattr(ticket_data, "id", None)
            msp_id = msp_id or getattr(ticket_data, "msp_id", None)
            customer_id = customer_id or getattr(ticket_data, "customer_id", None)
            integration_id = integration_id or getattr(ticket_data, "integration_id", None)
            ticket_data = {
                "id": str(getattr(ticket_data, "id", "")),
                "ticket_number": getattr(ticket_data, "ticket_number", ""),
                "title": getattr(ticket_data, "title", ""),
                "status": getattr(ticket_data, "status", ""),
                "priority": getattr(ticket_data, "priority", ""),
                "category": getattr(ticket_data, "category", ""),
                "subcategory": getattr(ticket_data, "subcategory", ""),
                "resolution_summary": getattr(ticket_data, "resolution_summary", ""),
                "updated_at": getattr(ticket_data, "updated_at", None).isoformat() if getattr(ticket_data, "updated_at", None) else None
            }
        else:
            ticket_id = ticket_data.get("id") if isinstance(ticket_data, dict) else None
            if ticket_id:
                try:
                    parsed_ticket_uuid = UUID(str(ticket_id))
                except Exception:
                    pass

        # 1. Retrieve correlation records for this incident
        correlations: List[IntegrationCorrelation] = []
        if parsed_ticket_uuid:
            correlations = db.query(IntegrationCorrelation).filter(
                IntegrationCorrelation.incident_id == parsed_ticket_uuid,
                IntegrationCorrelation.is_deleted == False
            ).all()

        target_correlations = list(correlations)
        if not target_correlations and integration_id:
            # Fallback for ticket created directly with integration_id
            target_correlations = [
                IntegrationCorrelation(
                    integration_id=integration_id,
                    incident_id=parsed_ticket_uuid or uuid.uuid4(),
                    external_record_id=ticket_data.get("external_reference_id") or ticket_data.get("idempotency_key") or str(ticket_data.get("ticket_number") or ""),
                    correlation_id=ticket_data.get("correlation_id") or f"CORR-{uuid.uuid4().hex[:8].upper()}"
                )
            ]

        dispatched_targets = []

        if target_correlations:
            # Dispatch to subscriptions belonging to the correlated integrations
            for corr in target_correlations:
                int_obj = db.query(Integration).filter(Integration.id == corr.integration_id).first()
                app_name = int_obj.source_name or int_obj.name if int_obj else None

                # Strict Originating Destination Matching:
                # Query active subscriptions specifically bound to this correlated integration connector
                sub_query = db.query(WebhookSubscription).filter(
                    WebhookSubscription.is_active == True,
                    WebhookSubscription.is_deleted == False,
                    WebhookSubscription.integration_id == corr.integration_id
                )
                if msp_id:
                    sub_query = sub_query.filter((WebhookSubscription.msp_id == msp_id) | (WebhookSubscription.msp_id == None))
                if customer_id:
                    sub_query = sub_query.filter((WebhookSubscription.customer_id == customer_id) | (WebhookSubscription.customer_id == None))

                matched_subs = sub_query.all()
                if not matched_subs:
                    # Fallback to tenant-wide default subscriptions only if no integration-specific subscription exists
                    fallback_query = db.query(WebhookSubscription).filter(
                        WebhookSubscription.is_active == True,
                        WebhookSubscription.is_deleted == False,
                        WebhookSubscription.integration_id == None
                    )
                    if msp_id:
                        fallback_query = fallback_query.filter((WebhookSubscription.msp_id == msp_id) | (WebhookSubscription.msp_id == None))
                    if customer_id:
                        fallback_query = fallback_query.filter((WebhookSubscription.customer_id == customer_id) | (WebhookSubscription.customer_id == None))
                    matched_subs = fallback_query.all()

                for sub in matched_subs:
                    if not _event_matches_subscription(sub.events, event_type):
                        continue
                    if not evaluate_subscription_filters(sub.filters, ticket_data):
                        continue

                    # Construct external application-correlated payload
                    corr_payload = {
                        "event": event_type,
                        "correlation_id": corr.correlation_id,
                        "integration_id": str(corr.integration_id),
                        "incident": {
                            "id": ticket_data.get("ticket_number") or str(ticket_data.get("id")),
                            "ticket_number": ticket_data.get("ticket_number"),
                            "status": ticket_data.get("status"),
                            "title": ticket_data.get("title"),
                            "priority": ticket_data.get("priority")
                        },
                        "external_reference": {
                            "id": corr.external_record_id
                        },
                        "timestamp": datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"),
                        "data": ticket_data
                    }
                    dispatched_targets.append((
                        sub.id, corr_payload, corr.correlation_id, corr.external_record_id,
                        corr.integration_id, parsed_ticket_uuid, app_name
                    ))
        else:
            # Internal ticket without correlation records: dispatch only to global un-scoped subscriptions
            query = db.query(WebhookSubscription).filter(
                WebhookSubscription.is_active == True,
                WebhookSubscription.is_deleted == False,
                WebhookSubscription.integration_id == None
            )
            if msp_id:
                query = query.filter((WebhookSubscription.msp_id == msp_id) | (WebhookSubscription.msp_id == None))
            if customer_id:
                query = query.filter((WebhookSubscription.customer_id == customer_id) | (WebhookSubscription.customer_id == None))

            for sub in query.all():
                if not _event_matches_subscription(sub.events, event_type):
                    continue
                if not evaluate_subscription_filters(sub.filters, ticket_data):
                    continue

                event_id = f"evt_{uuid.uuid4().hex[:16]}"
                envelope = {
                    "id": event_id,
                    "event": event_type,
                    "timestamp": datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "data": ticket_data
                }
                dispatched_targets.append((
                    sub.id, envelope, None, None, None, parsed_ticket_uuid, None
                ))

        if not dispatched_targets:
            return

        for (sub_id, payload, c_id, ext_id, int_id, t_id, a_name) in dispatched_targets:
            if sync:
                self._execute_delivery(
                    db,
                    subscription_id=sub_id,
                    event_type=event_type,
                    ticket_data=ticket_data,
                    correlation_id=c_id,
                    external_record_id=ext_id,
                    integration_id=int_id,
                    incident_id=t_id,
                    application_name=a_name,
                    custom_payload=payload
                )
            else:
                import threading
                t = threading.Thread(
                    target=self._background_delivery_worker,
                    args=(sub_id, event_type, ticket_data, c_id, ext_id, int_id, t_id, a_name, payload),
                    daemon=True
                )
                t.start()

    def _background_delivery_worker(
        self,
        sub_id: UUID,
        event_type: str,
        ticket_data: Dict[str, Any],
        correlation_id: Optional[str] = None,
        external_record_id: Optional[str] = None,
        integration_id: Optional[UUID] = None,
        incident_id: Optional[UUID] = None,
        application_name: Optional[str] = None,
        custom_payload: Optional[Dict[str, Any]] = None
    ):
        db = SessionLocal()
        try:
            self._execute_delivery(
                db,
                sub_id,
                event_type,
                ticket_data,
                correlation_id=correlation_id,
                external_record_id=external_record_id,
                integration_id=integration_id,
                incident_id=incident_id,
                application_name=application_name,
                custom_payload=custom_payload
            )
        except Exception as e:
            logger.error(f"Background webhook delivery error for subscription {sub_id}: {e}")
        finally:
            db.close()

    def _execute_delivery(
        self,
        db: Session,
        subscription_id: UUID,
        event_type: str,
        ticket_data: Dict[str, Any],
        attempt: int = 1,
        existing_log_id: Optional[UUID] = None,
        correlation_id: Optional[str] = None,
        external_record_id: Optional[str] = None,
        integration_id: Optional[UUID] = None,
        incident_id: Optional[UUID] = None,
        application_name: Optional[str] = None,
        custom_payload: Optional[Dict[str, Any]] = None
    ) -> WebhookDeliveryLog:
        sub = db.query(WebhookSubscription).filter(WebhookSubscription.id == subscription_id).first()
        if not sub:
            raise ValueError(f"Webhook subscription {subscription_id} not found.")

        event_id = f"evt_{uuid.uuid4().hex[:16]}"
        now_iso = datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ")

        if custom_payload is not None:
            envelope = custom_payload
        else:
            envelope = {
                "id": event_id,
                "event": event_type,
                "timestamp": now_iso,
                "data": ticket_data
            }
        body_bytes = json.dumps(envelope).encode("utf-8")

        # Construct Headers
        outbound_headers = {
            "Content-Type": "application/json",
            "User-Agent": "ITSM-Webhook-Dispatcher/2.0",
            "X-ITSM-Event": event_type,
            "X-ITSM-Event-ID": event_id,
            "X-ITSM-Timestamp": now_iso
        }
        if correlation_id:
            outbound_headers["X-Correlation-ID"] = correlation_id
        if external_record_id:
            outbound_headers["X-External-Event-ID"] = external_record_id

        # Add custom headers configured by admin
        if sub.headers and isinstance(sub.headers, dict):
            for hk, hv in sub.headers.items():
                outbound_headers[str(hk)] = str(hv)

        # HMAC-SHA256 signature
        if sub.secret:
            sig = _compute_hmac_signature(sub.secret, body_bytes)
            outbound_headers["X-ITSM-Signature"] = f"sha256={sig}"

        start_time = time.time()
        res_status = None
        res_body = None
        err_msg = None
        deliv_status = "failed"

        try:
            with httpx.Client(timeout=6.0, verify=False) as client:
                resp = client.post(sub.url, content=body_bytes, headers=outbound_headers)
                res_status = resp.status_code
                res_body = resp.text[:2000] if resp.text else ""
                duration = round((time.time() - start_time) * 1000, 2)

                if 200 <= res_status < 300:
                    deliv_status = "success"
                else:
                    err_msg = f"HTTP {res_status}: {res_body[:200]}"
                    deliv_status = "failed"

        except Exception as exc:
            duration = round((time.time() - start_time) * 1000, 2)
            err_msg = str(exc)
            deliv_status = "failed"

        # Determine Retry / Dead-Letter State
        max_att = sub.retry_max_attempts or 5
        next_retry = None
        if deliv_status != "success":
            if attempt < max_att:
                deliv_status = "retrying"
                delay_sec = min(3600, (2 ** (attempt - 1)) * 30)
                next_retry = datetime.utcnow() + timedelta(seconds=delay_sec)
            else:
                deliv_status = "dead_letter"

        sanitized_req_headers = sanitize_headers(outbound_headers)

        if existing_log_id:
            log_entry = db.query(WebhookDeliveryLog).filter(WebhookDeliveryLog.id == existing_log_id).first()
            if log_entry:
                log_entry.request_headers = sanitized_req_headers
                log_entry.response_status_code = res_status
                log_entry.response_body = res_body
                log_entry.error_message = err_msg
                log_entry.duration_ms = duration
                log_entry.status = deliv_status
                log_entry.attempt = attempt
                log_entry.next_retry_at = next_retry
                if deliv_status == "success":
                    log_entry.delivered_at = datetime.utcnow()
                db.commit()
                return log_entry

        effective_integration_id = integration_id or sub.integration_id
        log_entry = WebhookDeliveryLog(
            subscription_id=sub.id,
            incident_id=incident_id,
            integration_id=effective_integration_id,
            correlation_id=correlation_id,
            external_event_id=external_record_id,
            application_name=application_name,
            event_type=event_type,
            event_id=event_id,
            target_url=sub.url,
            payload=envelope,
            request_headers=sanitized_req_headers,
            response_status_code=res_status,
            response_body=res_body,
            error_message=err_msg,
            duration_ms=duration,
            status=deliv_status,
            attempt=attempt,
            max_attempts=max_att,
            next_retry_at=next_retry,
            delivered_at=datetime.utcnow() if deliv_status == "success" else None,
            msp_id=sub.msp_id,
            customer_id=sub.customer_id
        )
        db.add(log_entry)
        db.commit()
        db.refresh(log_entry)
        return log_entry

    def redeliver(self, db: Session, delivery_id: UUID) -> WebhookDeliveryLog:
        """Manually redeliver a webhook from dead-letter or failed state without creating a new incident."""
        log_entry = db.query(WebhookDeliveryLog).filter(WebhookDeliveryLog.id == delivery_id).first()
        if not log_entry:
            raise ValueError("Webhook delivery log not found.")

        # Re-send the exact stored payload with incremented attempt
        return self._execute_delivery(
            db,
            subscription_id=log_entry.subscription_id,
            event_type=log_entry.event_type,
            ticket_data=log_entry.payload.get("data", {}) if isinstance(log_entry.payload, dict) else {},
            attempt=log_entry.attempt + 1,
            existing_log_id=log_entry.id,
            correlation_id=log_entry.correlation_id,
            external_record_id=log_entry.external_event_id,
            integration_id=log_entry.integration_id,
            incident_id=log_entry.incident_id,
            application_name=log_entry.application_name,
            custom_payload=log_entry.payload
        )

    def process_pending_retries(self, db: Session, batch_size: int = 25) -> int:
        """
        Polls due webhook deliveries in 'retrying' state and executes their next attempt
        using the stored payload, advancing either to 'success', next backoff, or 'dead_letter'.
        """
        now = datetime.utcnow()
        due_logs = (
            db.query(WebhookDeliveryLog)
            .filter(
                WebhookDeliveryLog.is_deleted == False,
                WebhookDeliveryLog.status == "retrying",
                WebhookDeliveryLog.next_retry_at != None,
                WebhookDeliveryLog.next_retry_at <= now,
            )
            .order_by(WebhookDeliveryLog.next_retry_at.asc())
            .limit(batch_size)
            .all()
        )
        processed = 0
        for log_entry in due_logs:
            sub = (
                db.query(WebhookSubscription)
                .filter(
                    WebhookSubscription.id == log_entry.subscription_id,
                    WebhookSubscription.is_deleted == False,
                    WebhookSubscription.is_active == True,
                )
                .first()
            )
            if not sub:
                log_entry.status = "dead_letter"
                log_entry.next_retry_at = None
                log_entry.error_message = "Webhook subscription disabled or deleted before scheduled retry."
                db.commit()
                processed += 1
                continue

            max_att = log_entry.max_attempts or sub.retry_max_attempts or 5
            if log_entry.attempt >= max_att:
                log_entry.status = "dead_letter"
                log_entry.next_retry_at = None
                db.commit()
                processed += 1
                continue

            try:
                self._execute_delivery(
                    db,
                    subscription_id=log_entry.subscription_id,
                    event_type=log_entry.event_type,
                    ticket_data=log_entry.payload.get("data", {}) if isinstance(log_entry.payload, dict) else {},
                    attempt=log_entry.attempt + 1,
                    existing_log_id=log_entry.id,
                    correlation_id=log_entry.correlation_id,
                    external_record_id=log_entry.external_event_id,
                    integration_id=log_entry.integration_id,
                    incident_id=log_entry.incident_id,
                    application_name=log_entry.application_name,
                    custom_payload=log_entry.payload,
                )
            except Exception as retry_err:
                logger.error(f"Webhook retry failed for delivery {log_entry.id}: {retry_err}")
            processed += 1

        return processed


outbound_dispatcher = OutboundWebhookDispatcher()
