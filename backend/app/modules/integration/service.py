import time
import secrets
import logging
from typing import Optional, List, Tuple, Any, Dict, Union
from uuid import UUID
from datetime import datetime, timedelta
from fastapi import HTTPException, status
from sqlalchemy.orm import Session
from sqlalchemy import or_, desc

from app.models.ticket import Ticket, WorkNote, CustomerComment
from app.models.ticket_timeline import TicketTimeline
from app.modules.incident.schemas import IncidentCreate
from app.modules.incident.service import incident_service
from app.modules.integration.models import (
    Integration, IntegrationCredential, IntegrationEventLog,
    IntegrationCorrelation, WebhookSubscription
)
from app.modules.integration.schemas import (
    IntegrationCreate, IntegrationUpdate, IntegrationResponse,
    CredentialCreate, CredentialCreatedResponse, CredentialResponse,
    EventIngestResponse, OAuth2TokenResponse,
    IncidentStatusResponse, ExternalIncidentUpdateRequest, ExternalCommentCreateRequest,
    EventTrackingResponse, ConnectorHealthResponse, IntegrationCorrelationResponse,
    DynamicApiDocsResponse, ApiEndpointDocItem, OutboundWebhookDocItem
)
from app.modules.integration.repository import (
    integration_repo, credential_repo, event_log_repo, correlation_repo, webhook_sub_repo
)
from app.modules.integration.mapping_engine import (
    MappingEngine, extract_json_path, render_template
)
from app.modules.integration.security import (
    generate_api_key, verify_api_key, extract_key_prefix,
    has_scope, sanitize_headers, check_rate_limit,
    generate_oauth2_token, verify_oauth2_token, verify_inbound_hmac
)

logger = logging.getLogger("integration_service")


class IntegrationService:

    # --------------------------------------------------------------------------
    # INTEGRATION REGISTRY MANAGEMENT
    # --------------------------------------------------------------------------

    def create_integration(
        self,
        db: Session,
        integration_in: IntegrationCreate,
        msp_id: Optional[UUID] = None,
        customer_id: Optional[UUID] = None,
        user_id: Optional[UUID] = None
    ) -> Integration:
        if not integration_in.name or not integration_in.name.strip():
            raise HTTPException(status_code=400, detail="Integration name is required.")
        return integration_repo.create(db, integration_in, msp_id=msp_id, customer_id=customer_id, user_id=user_id)

    def get_integration(
        self,
        db: Session,
        integration_id: UUID,
        msp_id: Optional[UUID] = None,
        customer_id: Optional[UUID] = None
    ) -> Integration:
        integration = integration_repo.get_by_id(db, integration_id, msp_id=msp_id, customer_id=customer_id)
        if not integration:
            raise HTTPException(status_code=404, detail="Integration not found.")
        return integration

    def list_integrations(
        self,
        db: Session,
        msp_id: Optional[UUID] = None,
        customer_id: Optional[UUID] = None,
        integration_type: Optional[str] = None,
        status: Optional[str] = None,
        search: Optional[str] = None,
        page: int = 1,
        page_size: int = 20
    ) -> Tuple[List[IntegrationResponse], int]:
        items, total = integration_repo.list(
            db, msp_id=msp_id, customer_id=customer_id,
            integration_type=integration_type, status=status,
            search=search, page=page, page_size=page_size
        )
        responses = []
        for item in items:
            resp = IntegrationResponse.model_validate(item)
            resp.credentials_count = len([c for c in item.credentials if not c.is_revoked and not c.is_deleted])
            resp.events_count = len(item.event_logs)
            responses.append(resp)
        return responses, total

    def update_integration(
        self,
        db: Session,
        integration_id: UUID,
        integration_in: IntegrationUpdate,
        msp_id: Optional[UUID] = None,
        customer_id: Optional[UUID] = None,
        user_id: Optional[UUID] = None
    ) -> Integration:
        integration = self.get_integration(db, integration_id, msp_id=msp_id, customer_id=customer_id)
        return integration_repo.update(db, integration, integration_in, user_id=user_id)

    def delete_integration(
        self,
        db: Session,
        integration_id: UUID,
        msp_id: Optional[UUID] = None,
        customer_id: Optional[UUID] = None,
        user_id: Optional[UUID] = None
    ) -> Integration:
        integration = self.get_integration(db, integration_id, msp_id=msp_id, customer_id=customer_id)
        # Revoke all credentials
        for cred in integration.credentials:
            credential_repo.revoke(db, cred, user_id=user_id)
        return integration_repo.delete(db, integration, user_id=user_id)

    def clone_integration(
        self,
        db: Session,
        integration_id: UUID,
        clone_name: str,
        clone_description: Optional[str] = None,
        msp_id: Optional[UUID] = None,
        customer_id: Optional[UUID] = None,
        user_id: Optional[UUID] = None
    ) -> Integration:
        source = self.get_integration(db, integration_id, msp_id=msp_id, customer_id=customer_id)
        new_in = IntegrationCreate(
            name=clone_name,
            integration_type=source.integration_type,
            status="draft",
            description=clone_description or f"Cloned from {source.name}",
            owner=source.owner,
            default_assignment_group_id=source.default_assignment_group_id,
            default_category=source.default_category,
            default_subcategory=source.default_subcategory,
            default_ticket_type=source.default_ticket_type,
            default_priority=source.default_priority,
            default_impact=source.default_impact,
            default_urgency=source.default_urgency,
            source_name=source.source_name,
            scopes=list(source.scopes or []),
            mapping_config=dict(source.mapping_config or {}),
            dedupe_config=dict(source.dedupe_config or {})
        )
        return integration_repo.create(db, new_in, msp_id=source.msp_id, customer_id=source.customer_id, user_id=user_id)

    # --------------------------------------------------------------------------
    # CREDENTIAL MANAGEMENT
    # --------------------------------------------------------------------------

    def create_credential(
        self,
        db: Session,
        integration_id: UUID,
        cred_in: CredentialCreate,
        msp_id: Optional[UUID] = None,
        customer_id: Optional[UUID] = None,
        user_id: Optional[UUID] = None
    ) -> CredentialCreatedResponse:
        integration = self.get_integration(db, integration_id, msp_id=msp_id, customer_id=customer_id)
        
        # Ensure requested scopes are enabled on the integration
        int_scopes = set(integration.scopes or [])
        req_scopes = cred_in.scopes or ["incidents:create", "incidents:read"]
        if "*" not in int_scopes:
            updated_scopes = False
            for s in req_scopes:
                if not has_scope(list(int_scopes), s):
                    int_scopes.add(s)
                    updated_scopes = True
            if updated_scopes:
                integration.scopes = list(int_scopes)
                db.commit()
                db.refresh(integration)

        expires_at = cred_in.expires_at
        if not expires_at and cred_in.expires_in_days and cred_in.expires_in_days > 0:
            expires_at = datetime.utcnow() + timedelta(days=cred_in.expires_in_days)

        raw_key, prefix, hashed_secret = generate_api_key()
        db_cred = credential_repo.create(
            db,
            integration_id=integration.id,
            name=cred_in.name,
            key_prefix=prefix,
            hashed_secret=hashed_secret,
            scopes=req_scopes,
            rate_limit_per_minute=cred_in.rate_limit_per_minute or 120,
            expires_at=expires_at,
            msp_id=integration.msp_id,
            customer_id=integration.customer_id,
            user_id=user_id
        )

        return CredentialCreatedResponse(
            id=db_cred.id,
            integration_id=db_cred.integration_id,
            name=db_cred.name,
            key_prefix=db_cred.key_prefix,
            scopes=db_cred.scopes or [],
            rate_limit_per_minute=db_cred.rate_limit_per_minute,
            expires_at=db_cred.expires_at,
            is_revoked=db_cred.is_revoked,
            revoked_at=db_cred.revoked_at,
            last_used_at=db_cred.last_used_at,
            created_at=db_cred.created_at,
            raw_api_key=raw_key
        )

    def list_credentials(
        self,
        db: Session,
        integration_id: UUID,
        msp_id: Optional[UUID] = None,
        customer_id: Optional[UUID] = None
    ) -> List[CredentialResponse]:
        integration = self.get_integration(db, integration_id, msp_id=msp_id, customer_id=customer_id)
        creds = credential_repo.list_by_integration(db, integration.id)
        return [CredentialResponse.model_validate(c) for c in creds]

    def revoke_credential(
        self,
        db: Session,
        integration_id: UUID,
        credential_id: UUID,
        msp_id: Optional[UUID] = None,
        customer_id: Optional[UUID] = None,
        user_id: Optional[UUID] = None
    ) -> CredentialResponse:
        integration = self.get_integration(db, integration_id, msp_id=msp_id, customer_id=customer_id)
        cred = credential_repo.get_by_id(db, credential_id)
        if not cred or cred.integration_id != integration.id:
            raise HTTPException(status_code=404, detail="Credential not found.")
        revoked = credential_repo.revoke(db, cred, user_id=user_id)
        return CredentialResponse.model_validate(revoked)

    # --------------------------------------------------------------------------
    # AUTHENTICATION & SCOPE VERIFICATION
    # --------------------------------------------------------------------------

    def authenticate_credential(
        self,
        db: Session,
        raw_key: Optional[str],
        required_scope: str = "incidents:create"
    ) -> Tuple[IntegrationCredential, Integration]:
        """
        Authenticates an inbound machine request using an API key.
        Checks: valid key, active, not revoked, not expired, rate limit, and required scope.
        """
        if not raw_key or not str(raw_key).strip():
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Authentication required. Provide an API key via X-API-Key or Authorization: Bearer."
            )

        clean_key = str(raw_key).strip()
        if clean_key.lower().startswith("bearer "):
            clean_key = clean_key[7:].strip()

        # Check if the token is an OAuth2 machine JWT
        if clean_key.count(".") == 2:
            token_payload = verify_oauth2_token(clean_key)
            if token_payload:
                int_id_claim = token_payload.get("integration_id")
                if not int_id_claim:
                    raise HTTPException(
                        status_code=status.HTTP_401_UNAUTHORIZED,
                        detail="Invalid machine token: missing integration binding."
                    )

                token_scopes = token_payload.get("scopes", [])
                if not has_scope(token_scopes, required_scope):
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail=f"Forbidden: Machine token lacks required scope '{required_scope}'."
                    )

                integration = integration_repo.get_by_id(db, UUID(int_id_claim))
                if not integration or integration.is_deleted:
                    raise HTTPException(
                        status_code=status.HTTP_404_NOT_FOUND,
                        detail="Associated integration record not found or deleted."
                    )
                if integration.status != "active":
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail=f"Integration is currently '{integration.status}'. Only 'active' integrations process events."
                    )

                client_id = token_payload.get("sub")
                cred = credential_repo.get_by_client_id(db, client_id) if client_id else None
                if not cred:
                    raise HTTPException(
                        status_code=status.HTTP_401_UNAUTHORIZED,
                        detail="Client credential has been revoked or deleted."
                    )
                credential_repo.record_usage(db, cred.id)

                return cred, integration

        prefix = extract_key_prefix(clean_key)
        if not prefix:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid API key format."
            )

        candidates = credential_repo.get_by_prefix(db, prefix)
        matched_cred = None
        for candidate in candidates:
            if verify_api_key(clean_key, candidate.hashed_secret):
                matched_cred = candidate
                break

        if not matched_cred:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or revoked API key."
            )

        # Check revocation
        if matched_cred.is_revoked:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="API key has been revoked."
            )

        # Check expiry
        if matched_cred.expires_at and matched_cred.expires_at < datetime.utcnow():
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="API key has expired."
            )

        # Check rate limit
        if not check_rate_limit(matched_cred.id, matched_cred.rate_limit_per_minute):
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Rate limit exceeded for this API key. Try again later."
            )

        # Check required scope
        if not has_scope(matched_cred.scopes, required_scope):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Forbidden: API key lacks required scope '{required_scope}'."
            )

        # Fetch parent integration
        integration = integration_repo.get_by_id(db, matched_cred.integration_id)
        if not integration or integration.is_deleted:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Associated integration record not found or deleted."
            )

        if integration.status != "active":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Integration is currently '{integration.status}'. Only 'active' integrations process events."
            )

        # Record usage timestamp
        credential_repo.record_usage(db, matched_cred.id)

        return matched_cred, integration

    # --------------------------------------------------------------------------
    # GENERIC INBOUND EVENT INGESTION PIPELINE
    # --------------------------------------------------------------------------

    def process_inbound_event(
        self,
        db: Session,
        integration_id: UUID,
        payload: Dict[str, Any],
        raw_key: Optional[str] = None,
        headers: Optional[Dict[str, Any]] = None,
        client_ip: Optional[str] = "unknown",
        dry_run: bool = False,
        authenticated_admin_user: Optional[Any] = None,
        raw_body: Optional[bytes] = None
    ) -> EventIngestResponse:
        """
        Generic, application-agnostic event processor.
        Executes mapping, deduplication/idempotency, and ticket creation/update.
        """
        start_time = time.time()
        redacted_hdrs = sanitize_headers(headers or {})
        cred: Optional[IntegrationCredential] = None
        integration: Optional[Integration] = None

        try:
            # 1. Authentication
            if raw_key:
                cred, integration = self.authenticate_credential(
                    db, raw_key, required_scope="incidents:create"
                )
                if integration.id != integration_id:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="API key does not belong to the requested integration endpoint."
                    )
            elif authenticated_admin_user:
                # Admin user session invoking test/inbound directly
                integration = self.get_integration(db, integration_id)
            else:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Authentication required. Provide an API key via X-API-Key or Authorization header."
                )

            # 1b. Inbound HMAC-SHA256 Signature Verification
            hmac_cfg = getattr(integration, "hmac_config", {}) or {}
            if hmac_cfg.get("enabled"):
                body_bytes_to_verify = raw_body if raw_body is not None else json.dumps(payload, separators=(',', ':')).encode("utf-8")
                hmac_valid, hmac_err = verify_inbound_hmac(headers or {}, body_bytes_to_verify, hmac_cfg)
                if not hmac_valid:
                    duration = round((time.time() - start_time) * 1000, 2)
                    event_log_repo.create(
                        db, integration_id=integration.id, credential_id=cred.id if cred else None,
                        endpoint=f"/api/v1/integrations/{integration_id}/events", method="POST",
                        client_ip=client_ip, redacted_headers=redacted_hdrs, raw_payload=payload,
                        mapped_result=None, status="validation_failed",
                        error_message=f"Inbound HMAC verification failed: {hmac_err}",
                        duration_ms=duration,
                        msp_id=integration.msp_id, customer_id=integration.customer_id,
                        source_system=integration.source_name or integration.name,
                        event_type="HMAC_VERIFICATION_FAILURE"
                    )
                    raise HTTPException(
                        status_code=status.HTTP_401_UNAUTHORIZED,
                        detail=f"HMAC verification failed: {hmac_err}"
                    )

            # 2. Extract External Event ID & Idempotency / Deduplication Key
            dedupe_cfg = integration.dedupe_config or {}
            idem_key = None
            external_event_id = None

            # a. Check headers
            if headers:
                for eh_name in ("x-external-event-id", "x-event-id", "x-record-id", "x-external-id"):
                    for hk, hv in headers.items():
                        if hk.lower() == eh_name and hv:
                            external_event_id = str(hv).strip()
                            break
                    if external_event_id:
                        break

            if dedupe_cfg.get("header_name") and headers:
                hdr_key = dedupe_cfg.get("header_name")
                for hk, hv in headers.items():
                    if hk.lower() == str(hdr_key).lower():
                        idem_key = str(hv).strip()
                        break

            # b. Check standard headers if not yet resolved
            if not idem_key and headers:
                for std_hdr in ("x-dedupe-key", "x-idempotency-key", "idempotency-key"):
                    for hk, hv in headers.items():
                        if hk.lower() == std_hdr:
                            idem_key = str(hv).strip()
                            break
                    if idem_key:
                        break

            # c. Check payload for external event ID
            if not external_event_id:
                for pl_field in ("external_event_id", "external_id", "event_id", "id", "alert_id", "candidate_id", "issue_id", "record_id"):
                    if payload.get(pl_field) is not None and str(payload.get(pl_field)).strip():
                        external_event_id = str(payload.get(pl_field)).strip()
                        break

            # d. Check payload path for dedupe key
            if not idem_key and dedupe_cfg.get("key_path"):
                extracted_key = extract_json_path(payload, dedupe_cfg.get("key_path"))
                if extracted_key:
                    idem_key = str(extracted_key).strip()

            if not idem_key and external_event_id:
                idem_key = external_event_id
            if not external_event_id and idem_key:
                external_event_id = idem_key
            if not idem_key:
                idem_key = f"evt_{secrets.token_hex(8)}"
                external_event_id = idem_key

            # 2b. Extract or Generate Correlation ID
            correlation_id = None
            if headers:
                for ch_name in ("x-correlation-id", "correlation-id", "x-request-id"):
                    for hk, hv in headers.items():
                        if hk.lower() == ch_name and hv:
                            correlation_id = str(hv).strip()
                            break
                    if correlation_id:
                        break
            if not correlation_id:
                for cp_field in ("correlation_id", "correlationId", "correlation"):
                    if payload.get(cp_field):
                        correlation_id = str(payload.get(cp_field)).strip()
                        break
            if not correlation_id:
                correlation_id = f"CORR-{secrets.token_hex(4).upper()}"

            # 3. Deduplication Check
            existing_ticket = None
            if idem_key and dedupe_cfg.get("enabled", True):
                existing_ticket = db.query(Ticket).filter(
                    Ticket.integration_id == integration.id,
                    or_(
                        Ticket.idempotency_key == idem_key,
                        Ticket.external_reference_id == idem_key,
                        Ticket.external_reference_id == external_event_id
                    ),
                    Ticket.is_deleted == False
                ).first()

            # Handle Duplicate if found
            if existing_ticket:
                on_dup = dedupe_cfg.get("on_duplicate", "ignore").lower().strip()
                duration = round((time.time() - start_time) * 1000, 2)

                dup_log = None
                if not dry_run:
                    dup_log = event_log_repo.create(
                        db, integration_id=integration.id, credential_id=cred.id if cred else None,
                        endpoint=f"/api/v1/integrations/{integration_id}/events", method="POST",
                        client_ip=client_ip, redacted_headers=redacted_hdrs, raw_payload=payload,
                        mapped_result=None, status="duplicate_ignored",
                        error_message=f"Duplicate event ignored for key: {idem_key}",
                        incident_id=existing_ticket.id, incident_number=existing_ticket.ticket_number,
                        idempotency_key=idem_key, duration_ms=duration,
                        msp_id=integration.msp_id, customer_id=integration.customer_id,
                        source_system=integration.source_name or integration.name,
                        external_id=external_event_id or idem_key,
                        external_event_id=external_event_id or idem_key,
                        correlation_id=correlation_id,
                        application_name=integration.source_name or integration.name,
                        processed_at=datetime.utcnow(),
                        event_type=str(payload.get("event_type") or "EVENT")
                    )

                # Persist or update the correlation record
                correlation_repo.create_or_update(
                    db,
                    integration_id=integration.id,
                    incident_id=existing_ticket.id,
                    external_record_id=external_event_id or idem_key,
                    correlation_id=correlation_id,
                    external_app_id=str(payload.get("application_name") or integration.source_name or integration.name),
                    inbound_event_id=dup_log.id if dup_log else None,
                    msp_id=integration.msp_id,
                    customer_id=integration.customer_id,
                    event_type=str(payload.get("event_type") or "EVENT"),
                    metadata_payload={"external_event_id": external_event_id, "correlation_id": correlation_id}
                )

                if on_dup == "ignore":
                    return EventIngestResponse(
                        success=True,
                        status="duplicate_ignored",
                        action="duplicate_ignored",
                        message=f"Duplicate event ignored. Active incident {existing_ticket.ticket_number} already exists for this event.",
                        event_id=dup_log.id if dup_log else None,
                        incident_id=existing_ticket.id,
                        incident_number=existing_ticket.ticket_number,
                        ticket_number=existing_ticket.ticket_number,
                        external_reference_id=external_event_id or idem_key,
                        idempotency_key=idem_key,
                        correlation_id=correlation_id,
                        external_event_id=external_event_id or idem_key,
                        integration_id=integration.id,
                        duration_ms=duration
                    )

                elif on_dup in ("comment", "comment_or_ignore"):
                    comment_tmpl = dedupe_cfg.get("comment_template") or (
                        "Duplicate integration event received at {{timestamp}}.\nCorrelation: {{correlation_id}}\nPayload details:\n{{payload}}"
                    )
                    rendered_note = render_template(comment_tmpl, {"timestamp": datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S UTC"), "correlation_id": correlation_id, **payload})
                    if not dry_run:
                        work_note = WorkNote(
                            ticket_id=existing_ticket.id,
                            content=rendered_note,
                            is_public=False,
                            msp_id=existing_ticket.msp_id,
                            customer_id=existing_ticket.customer_id
                        )
                        db.add(work_note)
                        timeline = TicketTimeline(
                            ticket_id=existing_ticket.id,
                            action_type="INTEGRATION_EVENT_COMMENT",
                            description=f"Additional event logged by integration '{integration.name}' (Correlation: {correlation_id}).",
                            actor_id=None,
                            msp_id=existing_ticket.msp_id,
                            customer_id=existing_ticket.customer_id
                        )
                        db.add(timeline)
                        db.commit()

                        event_log_repo.create(
                            db, integration_id=integration.id, credential_id=cred.id if cred else None,
                            endpoint=f"/api/v1/integrations/{integration_id}/events", method="POST",
                            client_ip=client_ip, redacted_headers=redacted_hdrs, raw_payload=payload,
                            mapped_result=None, status="updated_existing",
                            error_message=None,
                            incident_id=existing_ticket.id, incident_number=existing_ticket.ticket_number,
                            idempotency_key=idem_key, duration_ms=duration,
                            msp_id=integration.msp_id, customer_id=integration.customer_id,
                            source_system=integration.source_name or integration.name,
                            external_id=external_event_id or idem_key,
                            external_event_id=external_event_id or idem_key,
                            correlation_id=correlation_id,
                            application_name=integration.source_name or integration.name,
                            processed_at=datetime.utcnow(),
                            event_type=str(payload.get("event_type") or "EVENT")
                        )

                    return EventIngestResponse(
                        success=True,
                        status="updated_existing",
                        action="work_note_added",
                        message=f"Duplicate event recorded as work note on existing incident {existing_ticket.ticket_number}.",
                        incident_id=existing_ticket.id,
                        incident_number=existing_ticket.ticket_number,
                        external_reference_id=external_event_id or idem_key,
                        idempotency_key=idem_key,
                        correlation_id=correlation_id,
                        external_event_id=external_event_id or idem_key,
                        integration_id=integration.id,
                        duration_ms=duration
                    )

            # 4. Transform Payload using Sandboxed Mapping Engine
            defaults = {
                "default_category": integration.default_category,
                "default_subcategory": integration.default_subcategory,
                "default_ticket_type": integration.default_ticket_type,
                "default_priority": integration.default_priority,
                "default_impact": integration.default_impact,
                "default_urgency": integration.default_urgency,
                "default_assignment_group_id": integration.default_assignment_group_id,
                "source_name": integration.source_name or integration.name
            }
            mapped_data = MappingEngine.transform(
                payload,
                integration.mapping_config,
                defaults=defaults,
                headers=headers
            )

            # 5. Handle Dry-Run Mode
            duration = round((time.time() - start_time) * 1000, 2)
            if dry_run:
                return EventIngestResponse(
                    success=True,
                    status="dry_run",
                    action="dry_run_simulated",
                    message="Dry run simulation complete. Incident payload mapped without database changes.",
                    external_reference_id=external_event_id or idem_key,
                    idempotency_key=idem_key,
                    correlation_id=correlation_id,
                    external_event_id=external_event_id or idem_key,
                    integration_id=integration.id,
                    mapped_result=mapped_data,
                    duration_ms=duration
                )

            # 6. Construct IncidentCreate and Dispatch into ITSM Core
            incident_in = IncidentCreate(
                title=mapped_data.get("title") or f"Event from {integration.name}",
                description=mapped_data.get("description") or "External integration event.",
                category=mapped_data.get("category") or integration.default_category or "General IT",
                subcategory=mapped_data.get("subcategory") or integration.default_subcategory,
                ticket_type=mapped_data.get("ticket_type") or integration.default_ticket_type or "incident",
                priority=mapped_data.get("priority") or integration.default_priority or "P4 - Low",
                impact=mapped_data.get("impact") or integration.default_impact or "Low",
                urgency=mapped_data.get("urgency") or integration.default_urgency or "Low",
                source=integration.source_name or integration.name,
                assignment_group_id=mapped_data.get("assignment_group_id") or integration.default_assignment_group_id,
                department=mapped_data.get("department"),
                on_behalf_of_name=mapped_data.get("on_behalf_of_name"),
                on_behalf_of_email=mapped_data.get("on_behalf_of_email"),
                on_behalf_of_phone=mapped_data.get("on_behalf_of_phone"),
                custom_fields=mapped_data.get("custom_fields", {}),
                customer_id=integration.customer_id,
                msp_id=integration.msp_id,
                integration_id=integration.id,
                external_reference_id=external_event_id or idem_key,
                idempotency_key=idem_key,
                correlation_id=correlation_id
            )

            created_ticket = incident_service.create_incident(db, incident_in, user_id=None)

            # 7. Bind Integration metadata directly to the created ticket
            created_ticket.integration_id = integration.id
            created_ticket.external_reference_id = external_event_id or idem_key
            created_ticket.idempotency_key = idem_key
            created_ticket.correlation_id = correlation_id
            created_ticket.source = integration.source_name or integration.name
            db.commit()

            duration = round((time.time() - start_time) * 1000, 2)

            # 8. Record Inbound Event Audit Log
            created_log = event_log_repo.create(
                db,
                integration_id=integration.id,
                credential_id=cred.id if cred else None,
                endpoint=f"/api/v1/integrations/{integration_id}/events",
                method="POST",
                client_ip=client_ip,
                redacted_headers=redacted_hdrs,
                raw_payload=payload,
                mapped_result=mapped_data,
                status="success",
                error_message=None,
                incident_id=created_ticket.id,
                incident_number=created_ticket.ticket_number,
                idempotency_key=idem_key,
                duration_ms=duration,
                msp_id=integration.msp_id,
                customer_id=integration.customer_id,
                source_system=integration.source_name or integration.name,
                external_id=external_event_id or idem_key,
                external_event_id=external_event_id or idem_key,
                correlation_id=correlation_id,
                application_name=integration.source_name or integration.name,
                processed_at=datetime.utcnow(),
                event_type=str(payload.get("event_type") or "EVENT")
            )

            # 7b. Store Correlation Record in integration_correlations
            correlation_repo.create_or_update(
                db,
                integration_id=integration.id,
                incident_id=created_ticket.id,
                external_record_id=external_event_id or idem_key,
                correlation_id=correlation_id,
                external_app_id=str(payload.get("application_name") or integration.source_name or integration.name),
                inbound_event_id=created_log.id if created_log else None,
                msp_id=integration.msp_id,
                customer_id=integration.customer_id,
                event_type=str(payload.get("event_type") or "inbound_event"),
                metadata_payload={"external_event_id": external_event_id, "correlation_id": correlation_id}
            )

            return EventIngestResponse(
                success=True,
                status="success",
                action="incident_created",
                message=f"Incident {created_ticket.ticket_number} created successfully.",
                event_id=created_log.id,
                incident_id=created_ticket.id,
                incident_number=created_ticket.ticket_number,
                ticket_number=created_ticket.ticket_number,
                external_reference_id=external_event_id or idem_key,
                idempotency_key=idem_key,
                correlation_id=correlation_id,
                external_event_id=external_event_id or idem_key,
                integration_id=integration.id,
                mapped_result=mapped_data,
                duration_ms=duration
            )

        except HTTPException as he:
            duration = round((time.time() - start_time) * 1000, 2)
            if not dry_run and integration:
                try:
                    event_log_repo.create(
                        db,
                        integration_id=integration.id if integration else None,
                        credential_id=cred.id if cred else None,
                        endpoint=f"/api/v1/integrations/{integration_id}/events",
                        method="POST",
                        client_ip=client_ip,
                        redacted_headers=redacted_hdrs,
                        raw_payload=payload,
                        mapped_result=None,
                        status="validation_failed" if he.status_code == 400 else "error",
                        error_message=str(he.detail),
                        incident_id=None,
                        incident_number=None,
                        idempotency_key=None,
                        duration_ms=duration,
                        msp_id=integration.msp_id if integration else None,
                        customer_id=integration.customer_id if integration else None
                    )
                except Exception:
                    pass
            raise he

        except Exception as e:
            duration = round((time.time() - start_time) * 1000, 2)
            logger.exception(f"Unhandled error in integration event processing: {e}")
            if not dry_run and integration:
                try:
                    event_log_repo.create(
                        db,
                        integration_id=integration.id if integration else None,
                        credential_id=cred.id if cred else None,
                        endpoint=f"/api/v1/integrations/{integration_id}/events",
                        method="POST",
                        client_ip=client_ip,
                        redacted_headers=redacted_hdrs,
                        raw_payload=payload,
                        mapped_result=None,
                        status="error",
                        error_message=str(e),
                        incident_id=None,
                        incident_number=None,
                        idempotency_key=None,
                        duration_ms=duration,
                        msp_id=integration.msp_id if integration else None,
                        customer_id=integration.customer_id if integration else None
                    )
                except Exception:
                    pass
            raise HTTPException(
                status_code=500,
                detail=f"Integration event processing failed: {str(e)}"
            )

    # --------------------------------------------------------------------------
    # OAUTH2 CLIENT CREDENTIALS TOKEN ISSUANCE
    # --------------------------------------------------------------------------

    def issue_oauth2_token(
        self,
        db: Session,
        grant_type: str,
        client_id: str,
        client_secret: str,
        requested_scope: Optional[str] = None
    ) -> OAuth2TokenResponse:
        """
        RFC 6749 OAuth2 Client Credentials Grant Flow.
        Issues a short-lived signed JWT bound to an integration.
        """
        if grant_type != "client_credentials":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Unsupported grant_type. Must be 'client_credentials'."
            )

        if not client_id or not client_secret:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Client authentication failed: missing client_id or client_secret."
            )

        # Lookup credential by client_id or key_prefix
        cred = credential_repo.get_by_client_id(db, client_id.strip())
        if not cred:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid client_id or client_secret."
            )

        # Verify client_secret against hashed_secret
        if not verify_api_key(client_secret.strip(), cred.hashed_secret):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid client_id or client_secret."
            )

        if cred.is_revoked:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Machine credential has been revoked."
            )

        if cred.expires_at and cred.expires_at < datetime.utcnow():
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Machine credential has expired."
            )

        # Verify integration is active
        integration = integration_repo.get_by_id(db, cred.integration_id)
        if not integration or integration.is_deleted or integration.status != "active":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Associated integration connector is inactive or deleted."
            )

        # Determine effective scopes
        granted_scopes = cred.scopes or []
        if requested_scope:
            req_list = [s.strip() for s in requested_scope.split() if s.strip()]
            effective = [s for s in req_list if has_scope(granted_scopes, s)]
            if not effective:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=f"Requested scopes '{requested_scope}' not granted to this machine credential."
                )
        else:
            effective = granted_scopes

        access_token, expires_in, scope_str = generate_oauth2_token(
            client_id=client_id,
            integration_id=integration.id,
            scopes=effective,
            expires_in_seconds=3600,
            msp_id=integration.msp_id,
            customer_id=integration.customer_id
        )

        credential_repo.record_usage(db, cred.id)

        return OAuth2TokenResponse(
            access_token=access_token,
            token_type="Bearer",
            expires_in=expires_in,
            scope=scope_str
        )

    # --------------------------------------------------------------------------
    # REST API MANAGEMENT & INCIDENT CORRELATION METHODS
    # --------------------------------------------------------------------------

    def resolve_ticket_by_id_or_number(self, db: Session, identifier: str) -> Optional[Ticket]:
        """Resolves a ticket by UUID, ticket_number, or external reference."""
        clean_id = str(identifier).strip()
        # 1. Try UUID
        try:
            val_uuid = UUID(clean_id)
            ticket = db.query(Ticket).filter(Ticket.id == val_uuid, Ticket.is_deleted == False).first()
            if ticket:
                return ticket
        except Exception:
            pass

        # 2. Try ticket_number
        ticket = db.query(Ticket).filter(
            Ticket.ticket_number.ilike(clean_id),
            Ticket.is_deleted == False
        ).first()
        if ticket:
            return ticket

        # 3. Try external_reference_id
        ticket = db.query(Ticket).filter(
            Ticket.external_reference_id == clean_id,
            Ticket.is_deleted == False
        ).first()
        return ticket

    def _authenticate_external_api_client(
        self,
        db: Session,
        raw_key: Optional[str] = None,
        required_scope: str = "incidents:read",
        current_user: Optional[Any] = None
    ) -> Tuple[Optional[IntegrationCredential], Optional[Integration], Optional[Any]]:
        """
        Authenticates an external caller:
        Supports machine API key or authenticated user session (Admin/Manager).
        """
        if raw_key:
            cred, integration = self.authenticate_credential(db, raw_key, required_scope=required_scope)
            return cred, integration, None
        elif current_user:
            return None, None, current_user
        else:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Authentication required. Provide an API key via X-API-Key or Authorization header."
            )

    def _verify_incident_correlation_access(
        self,
        db: Session,
        ticket: Ticket,
        integration: Optional[Integration],
        current_user: Optional[Any] = None
    ):
        """
        Enforces tenant isolation AND integration-to-incident correlation:
        Ensures external applications (e.g. Hire, Security) can ONLY access incidents
        that they created or contributed to, unless explicitly authorized.
        """
        if integration:
            # Tenant isolation
            if integration.customer_id and ticket.customer_id != integration.customer_id:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Incident not found in authorized tenant."
                )
            if integration.msp_id and ticket.msp_id != integration.msp_id:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Incident not found in authorized tenant."
                )

            # Integration correlation check
            is_owner = ticket.integration_id == integration.id
            is_correlated = correlation_repo.is_authorized_for_incident(db, integration.id, ticket.id)
            if not (is_owner or is_correlated):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Forbidden: External application is not authorized to access this incident."
                )
        elif current_user:
            # Standard user tenant check
            if current_user.customer_id and ticket.customer_id != current_user.customer_id:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Incident not found")
            if current_user.msp_id and ticket.msp_id != current_user.msp_id:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Incident not found")

    def get_external_incident(
        self,
        db: Session,
        incident_id_str: str,
        raw_key: Optional[str] = None,
        current_user: Optional[Any] = None
    ) -> Dict[str, Any]:
        """GET /api/v1/incidents/{incident_id}"""
        cred, integration, user = self._authenticate_external_api_client(
            db, raw_key=raw_key, required_scope="incidents:read", current_user=current_user
        )
        ticket = self.resolve_ticket_by_id_or_number(db, incident_id_str)
        if not ticket:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Incident not found.")

        self._verify_incident_correlation_access(db, ticket, integration, current_user=user)

        corrs = correlation_repo.list_by_incident(db, ticket.id)
        corr_list = [
            {
                "integration_id": str(c.integration_id),
                "external_record_id": c.external_record_id,
                "correlation_id": c.correlation_id
            }
            for c in corrs
        ]
        primary_corr = corr_list[0] if corr_list else {}
        return {
            "id": str(ticket.id),
            "incident_id": str(ticket.id),
            "ticket_number": ticket.ticket_number,
            "title": ticket.title,
            "description": ticket.description,
            "status": ticket.status,
            "priority": ticket.priority,
            "category": ticket.category,
            "subcategory": ticket.subcategory,
            "correlation_id": ticket.correlation_id or primary_corr.get("correlation_id"),
            "correlation": primary_corr,
            "correlations": corr_list,
            "created_at": ticket.created_at.isoformat() if ticket.created_at else None,
            "updated_at": ticket.updated_at.isoformat() if ticket.updated_at else None,
        }

    def get_external_incident_status(
        self,
        db: Session,
        incident_id_str: str,
        raw_key: Optional[str] = None,
        current_user: Optional[Any] = None
    ) -> IncidentStatusResponse:
        """GET /api/v1/incidents/{incident_id}/status"""
        cred, integration, user = self._authenticate_external_api_client(
            db, raw_key=raw_key, required_scope="incidents:read", current_user=current_user
        )
        ticket = self.resolve_ticket_by_id_or_number(db, incident_id_str)
        if not ticket:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Incident not found.")

        self._verify_incident_correlation_access(db, ticket, integration, current_user=user)
        return IncidentStatusResponse(
            id=ticket.ticket_number,
            incident_id=ticket.id,
            ticket_number=ticket.ticket_number,
            status=ticket.status,
            priority=ticket.priority,
            updated_at=ticket.updated_at
        )

    def update_external_incident(
        self,
        db: Session,
        incident_id_str: str,
        update_in: ExternalIncidentUpdateRequest,
        raw_key: Optional[str] = None,
        current_user: Optional[Any] = None
    ) -> Dict[str, Any]:
        """PATCH /api/v1/incidents/{incident_id}"""
        cred, integration, user = self._authenticate_external_api_client(
            db, raw_key=raw_key, required_scope="incidents:update", current_user=current_user
        )
        ticket = self.resolve_ticket_by_id_or_number(db, incident_id_str)
        if not ticket:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Incident not found.")

        self._verify_incident_correlation_access(db, ticket, integration, current_user=user)

        # Update permitted fields only
        updated_fields = []
        if update_in.description is not None:
            ticket.description = update_in.description
            updated_fields.append("description")
        if update_in.category is not None:
            ticket.category = update_in.category
            updated_fields.append("category")
        if update_in.subcategory is not None:
            ticket.subcategory = update_in.subcategory
            updated_fields.append("subcategory")
        if update_in.priority is not None:
            ticket.priority = update_in.priority
            updated_fields.append("priority")
        if update_in.impact is not None:
            ticket.impact = update_in.impact
            updated_fields.append("impact")
        if update_in.urgency is not None:
            ticket.urgency = update_in.urgency
            updated_fields.append("urgency")
        if update_in.custom_fields is not None:
            cf = dict(ticket.custom_fields or {})
            cf.update(update_in.custom_fields)
            ticket.custom_fields = cf
            updated_fields.append("custom_fields")

        ticket.updated_at = datetime.utcnow()

        actor_label = integration.name if integration else (user.full_name or user.email if user else "External API")
        timeline = TicketTimeline(
            ticket_id=ticket.id,
            action_type="INTEGRATION_INCIDENT_UPDATED",
            description=f"Incident updated via REST API by '{actor_label}'. Fields: {', '.join(updated_fields) if updated_fields else 'none'}.",
            actor_id=user.id if user else None,
            msp_id=ticket.msp_id,
            customer_id=ticket.customer_id
        )
        db.add(timeline)
        db.commit()
        db.refresh(ticket)

        # Trigger outbound webhook for incident.updated
        try:
            from app.services.notification_engine import notification_engine
            notification_engine.dispatch_event(db, "incident.updated", ticket)
        except Exception as e:
            logger.warning(f"Failed to dispatch outbound event on update: {e}")

        return {
            "id": str(ticket.id),
            "incident_id": str(ticket.id),
            "ticket_number": ticket.ticket_number,
            "title": ticket.title,
            "description": ticket.description,
            "status": ticket.status,
            "priority": ticket.priority,
            "category": ticket.category,
            "subcategory": ticket.subcategory,
            "impact": ticket.impact,
            "urgency": ticket.urgency,
            "custom_fields": ticket.custom_fields,
            "correlation_id": ticket.correlation_id,
            "updated_at": ticket.updated_at.isoformat() if ticket.updated_at else None,
        }

    def add_external_comment(
        self,
        db: Session,
        incident_id_str: str,
        comment_in: ExternalCommentCreateRequest,
        raw_key: Optional[str] = None,
        current_user: Optional[Any] = None
    ) -> Dict[str, Any]:
        """POST /api/v1/incidents/{incident_id}/comments"""
        cred, integration, user = self._authenticate_external_api_client(
            db, raw_key=raw_key, required_scope="incidents:comments:create", current_user=current_user
        )
        ticket = self.resolve_ticket_by_id_or_number(db, incident_id_str)
        if not ticket:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Incident not found.")

        self._verify_incident_correlation_access(db, ticket, integration, current_user=user)

        actor_label = integration.name if integration else (user.full_name or user.email if user else "External Integration")

        if not comment_in.is_public:
            # Internal Work Note
            note = WorkNote(
                ticket_id=ticket.id,
                content=f"[{actor_label}]: {comment_in.content}",
                is_public=False,
                msp_id=ticket.msp_id,
                customer_id=ticket.customer_id
            )
            db.add(note)
            timeline = TicketTimeline(
                ticket_id=ticket.id,
                action_type="WORK_NOTE_ADDED",
                description=f"Internal work note added by external application '{actor_label}'.",
                actor_id=user.id if user else None,
                msp_id=ticket.msp_id,
                customer_id=ticket.customer_id
            )
            db.add(timeline)
            db.commit()
            db.refresh(note)

            try:
                from app.services.notification_engine import notification_engine
                notification_engine.dispatch_event(db, "work_note.added", ticket)
            except Exception as e:
                logger.warning(f"Failed to dispatch work_note.added outbound: {e}")

            return {
                "id": str(note.id),
                "ticket_id": str(ticket.id),
                "ticket_number": ticket.ticket_number,
                "content": note.content,
                "is_public": False,
                "author": actor_label,
                "created_at": note.created_at
            }
        else:
            # Client-facing Customer Comment
            comment = CustomerComment(
                ticket_id=ticket.id,
                content=comment_in.content,
                msp_id=ticket.msp_id,
                customer_id=ticket.customer_id
            )
            db.add(comment)
            timeline = TicketTimeline(
                ticket_id=ticket.id,
                action_type="COMMENT_ADDED",
                description=f"Public comment posted by external application '{actor_label}'.",
                actor_id=user.id if user else None,
                msp_id=ticket.msp_id,
                customer_id=ticket.customer_id
            )
            db.add(timeline)
            db.commit()
            db.refresh(comment)

            try:
                from app.services.notification_engine import notification_engine
                notification_engine.dispatch_event(db, "incident.comment_added", ticket)
            except Exception as e:
                logger.warning(f"Failed to dispatch comment outbound: {e}")

            return {
                "id": str(comment.id),
                "ticket_id": str(ticket.id),
                "ticket_number": ticket.ticket_number,
                "content": comment.content,
                "is_public": True,
                "author": actor_label,
                "created_at": comment.created_at
            }

    def get_event_tracking(
        self,
        db: Session,
        integration_id: UUID,
        event_id: Union[UUID, str],
        raw_key: Optional[str] = None,
        current_user: Optional[Any] = None
    ) -> EventTrackingResponse:
        """GET /api/v1/integrations/{integration_id}/events/{event_id}"""
        cred, integration, user = self._authenticate_external_api_client(
            db, raw_key=raw_key, required_scope="integrations:events:read", current_user=current_user
        )
        if integration and integration.id != integration_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="API key does not belong to the requested integration endpoint."
            )

        clean_id = str(event_id).strip()
        log_entry = None
        try:
            val_uuid = UUID(clean_id)
            log_entry = db.query(IntegrationEventLog).filter(
                IntegrationEventLog.integration_id == integration_id,
                IntegrationEventLog.id == val_uuid,
                IntegrationEventLog.is_deleted == False
            ).first()
        except Exception:
            pass

        if not log_entry:
            log_entry = db.query(IntegrationEventLog).filter(
                IntegrationEventLog.integration_id == integration_id,
                or_(
                    IntegrationEventLog.correlation_id == clean_id,
                    IntegrationEventLog.external_event_id == clean_id,
                    IntegrationEventLog.external_id == clean_id,
                    IntegrationEventLog.idempotency_key == clean_id
                ),
                IntegrationEventLog.is_deleted == False
            ).order_by(desc(IntegrationEventLog.created_at)).first()

        if not log_entry:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Integration event log not found.")

        return EventTrackingResponse(
            event_id=log_entry.id,
            integration_id=log_entry.integration_id,
            correlation_id=log_entry.correlation_id,
            external_event_id=log_entry.external_event_id or log_entry.external_id,
            incident_id=log_entry.incident_id,
            incident_number=log_entry.incident_number,
            status=log_entry.status,
            duration_ms=log_entry.duration_ms,
            error_message=log_entry.error_message,
            raw_payload=log_entry.raw_payload,
            mapped_result=log_entry.mapped_result,
            created_at=log_entry.created_at,
            processed_at=log_entry.processed_at or log_entry.created_at
        )

    def get_connector_health(
        self,
        db: Session,
        integration_id: UUID,
        raw_key: Optional[str] = None,
        current_user: Optional[Any] = None
    ) -> ConnectorHealthResponse:
        """GET /api/v1/integrations/{integration_id}/health"""
        cred, integration, user = self._authenticate_external_api_client(
            db, raw_key=raw_key, required_scope="integrations:health:read", current_user=current_user
        )
        if integration and integration.id != integration_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="API key does not belong to the requested integration endpoint."
            )

        int_obj = integration or self.get_integration(db, integration_id)
        if not int_obj:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Integration not found.")

        creds_count = db.query(IntegrationCredential).filter(
            IntegrationCredential.integration_id == int_obj.id,
            IntegrationCredential.is_revoked == False,
            IntegrationCredential.is_deleted == False
        ).count()

        subs_count = db.query(WebhookSubscription).filter(
            WebhookSubscription.integration_id == int_obj.id,
            WebhookSubscription.is_active == True,
            WebhookSubscription.is_deleted == False
        ).count()

        last_event = db.query(IntegrationEventLog).filter(
            IntegrationEventLog.integration_id == int_obj.id,
            IntegrationEventLog.is_deleted == False
        ).order_by(desc(IntegrationEventLog.created_at)).first()

        health_status = "healthy" if int_obj.status == "active" else "inactive"

        return ConnectorHealthResponse(
            status=health_status,
            integration_id=int_obj.id,
            name=int_obj.name,
            is_active=int_obj.status == "active",
            credentials_count=creds_count,
            active_subscriptions_count=subs_count,
            last_event_at=last_event.created_at if last_event else None,
            timestamp=datetime.utcnow()
        )

    def get_dynamic_api_docs(
        self,
        db: Session,
        integration_id: UUID,
        base_url: str = ""
    ) -> DynamicApiDocsResponse:
        """
        Dynamically generates and returns ONLY backend-implemented, verified functional API endpoints.
        Documentation-only or unavailable endpoints are strictly excluded.
        Outbound Webhooks are explicitly documented as ITSM-initiated callbacks, not callable APIs.
        """
        integration = self.get_integration(db, integration_id)
        if not integration:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Integration connector not found.")

        clean_base = base_url.rstrip("/") if base_url else ""
        int_id_str = str(integration.id)

        # 1. Active Backend-Implemented Endpoints (Strictly live and operational)
        active_endpoints = [
            ApiEndpointDocItem(
                id="inbound-events",
                method="POST",
                path=f"{clean_base}/api/v1/integrations/{int_id_str}/events",
                relative_path=f"/api/v1/integrations/{int_id_str}/events",
                purpose="Inbound Event Ingestion & Ticket Creation",
                description="Receives external event payloads, executes visual mappings, runs deduplication, stores correlation IDs, and creates or updates ITSM incidents.",
                required_scope="incidents:create",
                category="inbound",
                is_implemented=True,
                is_active=True,
                headers={
                    "Content-Type": "application/json",
                    "X-API-Key": "scz_live_...",
                    "Authorization": "Bearer scz_live_..."
                },
                parameters=[
                    {"name": "integration_id", "in": "path", "description": "Target connector UUID", "required": True}
                ],
                sample_request={
                    "external_event_id": "EXT-9001",
                    "correlation_id": "CORR-70001",
                    "title": "Application service degradation",
                    "description": "High latency detected on primary transaction service",
                    "priority": "P2 - High",
                    "category": "Software",
                    "custom_fields": {"environment": "production"}
                },
                sample_response={
                    "success": True,
                    "status": "success",
                    "action": "created",
                    "incident_id": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
                    "incident_number": "INC001101",
                    "ticket_number": "INC001101",
                    "event_id": "4bf702cb-84e9-4ec4-9b26-1011506bfd56",
                    "correlation_id": "CORR-70001",
                    "external_reference_id": "EXT-9001"
                }
            ),
            ApiEndpointDocItem(
                id="get-incident",
                method="GET",
                path=f"{clean_base}/api/v1/incidents/{{incident_id}}",
                relative_path="/api/v1/incidents/{incident_id}",
                purpose="Retrieve Correlated Incident Details",
                description="Retrieves incident details for external applications. Supports both incident UUID and human ticket number (e.g. INC001101). Cross-application isolation enforced.",
                required_scope="incidents:read",
                category="incident_rest",
                is_implemented=True,
                is_active=True,
                headers={"X-API-Key": "scz_live_..."},
                parameters=[
                    {"name": "incident_id", "in": "path", "description": "Incident UUID or Ticket Number (e.g. INC001101)", "required": True}
                ],
                sample_response={
                    "id": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
                    "incident_id": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
                    "ticket_number": "INC001101",
                    "title": "Application service degradation",
                    "description": "High latency detected on primary transaction service",
                    "status": "In Progress",
                    "priority": "P2 - High",
                    "category": "Software",
                    "correlation": {
                        "external_record_id": "EXT-9001",
                        "correlation_id": "CORR-70001",
                        "integration_id": int_id_str
                    }
                }
            ),
            ApiEndpointDocItem(
                id="get-incident-status",
                method="GET",
                path=f"{clean_base}/api/v1/incidents/{{incident_id}}/status",
                relative_path="/api/v1/incidents/{incident_id}/status",
                purpose="Lightweight Status & Priority Check",
                description="Returns current status, priority level, and last updated timestamp for external polling or verification.",
                required_scope="incidents:read",
                category="incident_rest",
                is_implemented=True,
                is_active=True,
                headers={"X-API-Key": "scz_live_..."},
                parameters=[
                    {"name": "incident_id", "in": "path", "description": "Incident UUID or Ticket Number (e.g. INC001101)", "required": True}
                ],
                sample_response={
                    "id": "INC001101",
                    "incident_id": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
                    "ticket_number": "INC001101",
                    "status": "In Progress",
                    "priority": "P2 - High",
                    "updated_at": "2026-11-19T10:00:00Z"
                }
            ),
            ApiEndpointDocItem(
                id="patch-incident",
                method="PATCH",
                path=f"{clean_base}/api/v1/incidents/{{incident_id}}",
                relative_path="/api/v1/incidents/{incident_id}",
                purpose="Update Permitted Incident Fields",
                description="Allows authorized external applications to update permitted fields (description, category, subcategory, priority, custom_fields) with audit logging.",
                required_scope="incidents:update",
                category="incident_rest",
                is_implemented=True,
                is_active=True,
                headers={
                    "Content-Type": "application/json",
                    "X-API-Key": "scz_live_..."
                },
                parameters=[
                    {"name": "incident_id", "in": "path", "description": "Incident UUID or Ticket Number (e.g. INC001101)", "required": True}
                ],
                sample_request={
                    "description": "Updated diagnostic summary from external monitoring tool",
                    "priority": "P3 - Moderate"
                },
                sample_response={
                    "id": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
                    "ticket_number": "INC001101",
                    "status": "In Progress",
                    "priority": "P3 - Moderate"
                }
            ),
            ApiEndpointDocItem(
                id="post-comment",
                method="POST",
                path=f"{clean_base}/api/v1/incidents/{{incident_id}}/comments",
                relative_path="/api/v1/incidents/{incident_id}/comments",
                purpose="Add Customer Comment or External Discussion Note",
                description="Appends comments or notes from an external application. Enforces visibility boundaries so internal staff work notes are never exposed.",
                required_scope="incidents:comments:create",
                category="incident_rest",
                is_implemented=True,
                is_active=True,
                headers={
                    "Content-Type": "application/json",
                    "X-API-Key": "scz_live_..."
                },
                parameters=[
                    {"name": "incident_id", "in": "path", "description": "Incident UUID or Ticket Number", "required": True}
                ],
                sample_request={
                    "content": "Candidate confirmed the login error is resolved.",
                    "is_public": True
                },
                sample_response={
                    "id": "9a75d5fa-5a81-42db-923f-e8d1a1b15c92",
                    "ticket_number": "INC001101",
                    "content": "Candidate confirmed the login error is resolved.",
                    "is_public": True,
                    "author": "Hire ATS Integration"
                }
            ),
            ApiEndpointDocItem(
                id="event-tracking",
                method="GET",
                path=f"{clean_base}/api/v1/integrations/{int_id_str}/events/{{event_id}}",
                relative_path=f"/api/v1/integrations/{int_id_str}/events/{{event_id}}",
                purpose="Inbound Event Execution & Audit Tracking",
                description="Retrieves the ingestion processing status, latency, error details, and associated ticket ID for an inbound event.",
                required_scope="integrations:events:read",
                category="audit_health",
                is_implemented=True,
                is_active=True,
                headers={"X-API-Key": "scz_live_..."},
                parameters=[
                    {"name": "integration_id", "in": "path", "description": "Connector UUID", "required": True},
                    {"name": "event_id", "in": "path", "description": "Event log UUID", "required": True}
                ],
                sample_response={
                    "event_id": "4bf702cb-84e9-4ec4-9b26-1011506bfd56",
                    "status": "success",
                    "duration_ms": 32.5,
                    "correlation_id": "CORR-70001",
                    "external_event_id": "EXT-9001",
                    "incident_number": "INC001101"
                }
            ),
            ApiEndpointDocItem(
                id="connector-health",
                method="GET",
                path=f"{clean_base}/api/v1/integrations/{int_id_str}/health",
                relative_path=f"/api/v1/integrations/{int_id_str}/health",
                purpose="Connector Operational Health Check",
                description="Checks whether the connector is active, reports active credentials count, active outbound subscriptions, and timestamp of last processed event.",
                required_scope="integrations:health:read",
                category="audit_health",
                is_implemented=True,
                is_active=True,
                headers={"X-API-Key": "scz_live_..."},
                parameters=[
                    {"name": "integration_id", "in": "path", "description": "Connector UUID", "required": True}
                ],
                sample_response={
                    "status": "healthy",
                    "integration_id": int_id_str,
                    "name": integration.name,
                    "is_active": True,
                    "credentials_count": 2,
                    "active_subscriptions_count": 1,
                    "timestamp": datetime.utcnow().isoformat()
                }
            )
        ]

        # 2. Outbound Webhook Architecture Documentation (ITSM-Initiated Callbacks)
        outbound_info = OutboundWebhookDocItem(
            notice="Outbound Webhooks are ITSM-initiated HTTP requests to external applications' configured callback URLs, not APIs that external applications call.",
            architecture_description=(
                "When an ITSM incident changes lifecycle status (e.g., incident.resolved), the outbound dispatcher "
                "identifies the originating connector via correlation records and dispatches HTTP POST notifications "
                "strictly to the correlated application's active subscriptions. Requests are signed using HMAC-SHA256."
            ),
            supported_events=[
                {"id": "incident.created", "label": "Incident Created", "description": "Fired when an incident is created"},
                {"id": "incident.updated", "label": "Incident Updated", "description": "Fired when incident fields or priority are modified"},
                {"id": "incident.resolved", "label": "Incident Resolved", "description": "Fired when resolution summary is submitted"},
                {"id": "incident.closed", "label": "Incident Closed", "description": "Fired when incident is closed"},
                {"id": "incident.comment_added", "label": "Comment Added", "description": "Fired when a discussion note is appended"}
            ],
            hmac_header="X-ITSM-Signature",
            hmac_algorithm="HMAC-SHA256 (lowercase hex digest prefixed with sha256=)",
            hmac_signed_input="Exact raw UTF-8 JSON HTTP request body bytes",
            callback_headers={
                "Content-Type": "application/json",
                "User-Agent": "ITSM-Webhook-Dispatcher/2.0",
                "X-ITSM-Event": "incident.resolved",
                "X-ITSM-Event-ID": "evt_<16-hex>",
                "X-ITSM-Timestamp": "2026-11-19T10:15:00Z",
                "X-Correlation-ID": "CORR-90001",
                "X-External-Event-ID": "EXT-9001",
                "X-ITSM-Signature": "sha256=<hmac_sha256_hex_of_raw_body>",
                "Authorization": "<optional per-subscription custom header, e.g. Bearer token>"
            },
            custom_headers_supported=True,
            sample_payload={
                "event": "incident.resolved",
                "correlation_id": "CORR-90001",
                "integration_id": int_id_str,
                "incident": {
                    "id": "INC001101",
                    "ticket_number": "INC001101",
                    "status": "Resolved",
                    "priority": "P2 - High",
                    "title": "Application service degradation"
                },
                "external_reference": {
                    "id": "EXT-9001"
                },
                "timestamp": "2026-11-19T10:15:00Z"
            }
        )

        return DynamicApiDocsResponse(
            integration_id=integration.id,
            integration_name=integration.name,
            source_name=integration.source_name,
            base_url=clean_base or "https://itsm.scaloz.com",
            active_endpoints=active_endpoints,
            outbound_webhook_info=outbound_info,
            generated_at=datetime.utcnow()
        )


integration_service = IntegrationService()
