import logging
from typing import Optional, List, Tuple, Any, Dict
from uuid import UUID
from datetime import datetime
from sqlalchemy.orm import Session
from sqlalchemy import or_, desc, func

from app.modules.integration.models import (
    Integration, IntegrationCredential, IntegrationEventLog,
    WebhookSubscription, WebhookDeliveryLog, IntegrationTemplate,
    IntegrationCorrelation
)
from app.modules.integration.schemas import IntegrationCreate, IntegrationUpdate

logger = logging.getLogger("integration_repository")


class IntegrationRepository:

    def get_by_id(
        self,
        db: Session,
        integration_id: UUID,
        msp_id: Optional[UUID] = None,
        customer_id: Optional[UUID] = None
    ) -> Optional[Integration]:
        query = db.query(Integration).filter(
            Integration.id == integration_id,
            Integration.is_deleted == False
        )
        if msp_id:
            query = query.filter(Integration.msp_id == msp_id)
        if customer_id:
            query = query.filter(Integration.customer_id == customer_id)
        return query.first()

    def list(
        self,
        db: Session,
        msp_id: Optional[UUID] = None,
        customer_id: Optional[UUID] = None,
        integration_type: Optional[str] = None,
        status: Optional[str] = None,
        search: Optional[str] = None,
        page: int = 1,
        page_size: int = 20
    ) -> Tuple[List[Integration], int]:
        query = db.query(Integration).filter(Integration.is_deleted == False)

        if msp_id:
            query = query.filter(Integration.msp_id == msp_id)
        if customer_id:
            query = query.filter(Integration.customer_id == customer_id)
        if integration_type:
            query = query.filter(Integration.integration_type.ilike(f"%{integration_type.strip()}%"))
        if status:
            query = query.filter(Integration.status.ilike(f"%{status.strip()}%"))
        if search:
            search_clean = f"%{search.strip()}%"
            query = query.filter(
                or_(
                    Integration.name.ilike(search_clean),
                    Integration.description.ilike(search_clean),
                    Integration.owner.ilike(search_clean),
                    Integration.source_name.ilike(search_clean)
                )
            )

        total = query.count()
        offset = max(0, (page - 1) * page_size)
        items = query.order_by(desc(Integration.created_at)).offset(offset).limit(page_size).all()
        return items, total

    def create(
        self,
        db: Session,
        integration_in: IntegrationCreate,
        msp_id: Optional[UUID] = None,
        customer_id: Optional[UUID] = None,
        user_id: Optional[UUID] = None
    ) -> Integration:
        db_obj = Integration(
            name=integration_in.name,
            integration_type=integration_in.integration_type or "custom",
            status=integration_in.status or "active",
            description=integration_in.description,
            owner=integration_in.owner,
            default_assignment_group_id=integration_in.default_assignment_group_id,
            default_category=integration_in.default_category or "General IT",
            default_subcategory=integration_in.default_subcategory,
            default_ticket_type=integration_in.default_ticket_type or "incident",
            default_priority=integration_in.default_priority or "P4 - Low",
            default_impact=integration_in.default_impact or "Low",
            default_urgency=integration_in.default_urgency or "Low",
            source_name=integration_in.source_name or integration_in.name,
            scopes=integration_in.scopes or ["incidents:create", "incidents:read"],
            mapping_config=integration_in.mapping_config or {},
            dedupe_config=integration_in.dedupe_config or {},
            hmac_config=integration_in.hmac_config or {},
            msp_id=msp_id,
            customer_id=customer_id,
            created_by=user_id,
            updated_by=user_id
        )
        db.add(db_obj)
        db.commit()
        db.refresh(db_obj)
        return db_obj

    def update(
        self,
        db: Session,
        integration: Integration,
        integration_in: IntegrationUpdate,
        user_id: Optional[UUID] = None
    ) -> Integration:
        update_data = integration_in.model_dump(exclude_unset=True)
        for field, value in update_data.items():
            setattr(integration, field, value)
        integration.updated_by = user_id
        integration.updated_at = datetime.utcnow()
        db.commit()
        db.refresh(integration)
        return integration

    def delete(
        self,
        db: Session,
        integration: Integration,
        user_id: Optional[UUID] = None
    ) -> Integration:
        integration.is_deleted = True
        integration.deleted_at = datetime.utcnow()
        integration.updated_by = user_id
        db.commit()
        return integration


class CredentialRepository:

    def create(
        self,
        db: Session,
        integration_id: UUID,
        name: str,
        key_prefix: str,
        hashed_secret: str,
        scopes: List[str],
        rate_limit_per_minute: int = 120,
        expires_at: Optional[datetime] = None,
        msp_id: Optional[UUID] = None,
        customer_id: Optional[UUID] = None,
        user_id: Optional[UUID] = None
    ) -> IntegrationCredential:
        db_obj = IntegrationCredential(
            integration_id=integration_id,
            name=name,
            key_prefix=key_prefix,
            client_id=key_prefix,
            hashed_secret=hashed_secret,
            scopes=scopes,
            rate_limit_per_minute=rate_limit_per_minute,
            expires_at=expires_at,
            msp_id=msp_id,
            customer_id=customer_id,
            created_by=user_id,
            updated_by=user_id
        )
        db.add(db_obj)
        db.commit()
        db.refresh(db_obj)
        return db_obj

    def get_by_id(self, db: Session, credential_id: UUID) -> Optional[IntegrationCredential]:
        return db.query(IntegrationCredential).filter(
            IntegrationCredential.id == credential_id,
            IntegrationCredential.is_deleted == False
        ).first()

    def get_by_client_id(self, db: Session, client_id: str) -> Optional[IntegrationCredential]:
        """Finds active, non-revoked credential by OAuth2 client_id or key_prefix."""
        return db.query(IntegrationCredential).filter(
            or_(
                IntegrationCredential.client_id == client_id,
                IntegrationCredential.key_prefix == client_id
            ),
            IntegrationCredential.is_deleted == False,
            IntegrationCredential.is_revoked == False
        ).first()

    def get_by_prefix(self, db: Session, key_prefix: str) -> List[IntegrationCredential]:
        """Returns all non-deleted, active credentials matching this prefix."""
        return db.query(IntegrationCredential).filter(
            IntegrationCredential.key_prefix == key_prefix,
            IntegrationCredential.is_deleted == False,
            IntegrationCredential.is_revoked == False
        ).all()

    def list_by_integration(self, db: Session, integration_id: UUID) -> List[IntegrationCredential]:
        return db.query(IntegrationCredential).filter(
            IntegrationCredential.integration_id == integration_id,
            IntegrationCredential.is_deleted == False
        ).order_by(desc(IntegrationCredential.created_at)).all()

    def revoke(
        self,
        db: Session,
        credential: IntegrationCredential,
        user_id: Optional[UUID] = None
    ) -> IntegrationCredential:
        credential.is_revoked = True
        credential.revoked_at = datetime.utcnow()
        credential.updated_by = user_id
        db.commit()
        db.refresh(credential)
        return credential

    def record_usage(self, db: Session, credential_id: UUID):
        try:
            db.query(IntegrationCredential).filter(
                IntegrationCredential.id == credential_id
            ).update({"last_used_at": datetime.utcnow()})
            db.commit()
        except Exception as e:
            logger.warning(f"Failed to update credential last_used_at: {e}")
            db.rollback()


class EventLogRepository:

    def create(
        self,
        db: Session,
        integration_id: Optional[UUID],
        credential_id: Optional[UUID],
        endpoint: Optional[str],
        method: str,
        client_ip: Optional[str],
        redacted_headers: Optional[Dict[str, Any]],
        raw_payload: Optional[Any],
        mapped_result: Optional[Dict[str, Any]],
        status: str,
        error_message: Optional[str],
        incident_id: Optional[UUID] = None,
        incident_number: Optional[str] = None,
        idempotency_key: Optional[str] = None,
        duration_ms: float = 0.0,
        msp_id: Optional[UUID] = None,
        customer_id: Optional[UUID] = None,
        source_system: Optional[str] = None,
        external_id: Optional[str] = None,
        event_type: Optional[str] = "EVENT",
        external_event_id: Optional[str] = None,
        correlation_id: Optional[str] = None,
        application_name: Optional[str] = None,
        processed_at: Optional[datetime] = None
    ) -> IntegrationEventLog:
        db_obj = IntegrationEventLog(
            integration_id=integration_id,
            credential_id=credential_id,
            endpoint=endpoint,
            method=method,
            client_ip=client_ip,
            redacted_headers=redacted_headers,
            raw_payload=raw_payload,
            mapped_result=mapped_result,
            status=status,
            error_message=error_message,
            incident_id=incident_id,
            incident_number=incident_number,
            idempotency_key=idempotency_key,
            duration_ms=duration_ms,
            msp_id=msp_id,
            customer_id=customer_id,
            source_system=source_system,
            external_id=external_id or external_event_id or idempotency_key,
            external_event_id=external_event_id or external_id or idempotency_key,
            correlation_id=correlation_id,
            application_name=application_name or source_system,
            processed_at=processed_at or datetime.utcnow(),
            event_type=event_type or "EVENT"
        )
        db.add(db_obj)
        db.commit()
        db.refresh(db_obj)
        return db_obj

    def get_by_id(self, db: Session, log_id: UUID) -> Optional[IntegrationEventLog]:
        return db.query(IntegrationEventLog).filter(
            IntegrationEventLog.id == log_id,
            IntegrationEventLog.is_deleted == False
        ).first()

    def list(
        self,
        db: Session,
        integration_id: Optional[UUID] = None,
        msp_id: Optional[UUID] = None,
        customer_id: Optional[UUID] = None,
        status: Optional[str] = None,
        application_name: Optional[str] = None,
        event_type: Optional[str] = None,
        correlation_id: Optional[str] = None,
        external_event_id: Optional[str] = None,
        search: Optional[str] = None,
        date_from: Optional[datetime] = None,
        date_to: Optional[datetime] = None,
        page: int = 1,
        page_size: int = 20
    ) -> Tuple[List[IntegrationEventLog], int]:
        query = db.query(IntegrationEventLog).filter(
            IntegrationEventLog.is_deleted == False
        )
        if integration_id:
            query = query.filter(IntegrationEventLog.integration_id == integration_id)
        if msp_id:
            query = query.filter(IntegrationEventLog.msp_id == msp_id)
        if customer_id:
            query = query.filter(IntegrationEventLog.customer_id == customer_id)
        if status and status.strip():
            query = query.filter(IntegrationEventLog.status.ilike(f"%{status.strip()}%"))
        if application_name and application_name.strip():
            query = query.filter(or_(
                IntegrationEventLog.application_name.ilike(f"%{application_name.strip()}%"),
                IntegrationEventLog.source_system.ilike(f"%{application_name.strip()}%")
            ))
        if event_type and event_type.strip():
            query = query.filter(IntegrationEventLog.event_type.ilike(f"%{event_type.strip()}%"))
        if correlation_id and correlation_id.strip():
            query = query.filter(IntegrationEventLog.correlation_id == correlation_id.strip())
        if external_event_id and external_event_id.strip():
            query = query.filter(or_(
                IntegrationEventLog.external_event_id == external_event_id.strip(),
                IntegrationEventLog.external_id == external_event_id.strip(),
                IntegrationEventLog.idempotency_key == external_event_id.strip()
            ))
        if search and search.strip():
            sc = f"%{search.strip()}%"
            query = query.filter(or_(
                IntegrationEventLog.incident_number.ilike(sc),
                IntegrationEventLog.correlation_id.ilike(sc),
                IntegrationEventLog.external_event_id.ilike(sc),
                IntegrationEventLog.external_id.ilike(sc),
                IntegrationEventLog.application_name.ilike(sc),
                IntegrationEventLog.source_system.ilike(sc),
                IntegrationEventLog.error_message.ilike(sc)
            ))
        if date_from:
            query = query.filter(IntegrationEventLog.created_at >= date_from)
        if date_to:
            query = query.filter(IntegrationEventLog.created_at <= date_to)

        total = query.count()
        offset = max(0, (page - 1) * page_size)
        items = query.order_by(desc(IntegrationEventLog.created_at)).offset(offset).limit(page_size).all()
        return items, total


class IntegrationCorrelationRepository:
    """Repository for managing external application-to-ITSM incident correlation records."""

    def create_or_update(
        self,
        db: Session,
        integration_id: UUID,
        incident_id: UUID,
        external_record_id: str,
        correlation_id: str,
        msp_id: Optional[UUID] = None,
        customer_id: Optional[UUID] = None,
        external_app_id: Optional[str] = None,
        inbound_event_id: Optional[UUID] = None,
        event_type: Optional[str] = "inbound_event",
        metadata_payload: Optional[Dict[str, Any]] = None
    ) -> IntegrationCorrelation:
        clean_ext_id = str(external_record_id).strip()
        clean_corr_id = str(correlation_id).strip()

        existing = db.query(IntegrationCorrelation).filter(
            IntegrationCorrelation.integration_id == integration_id,
            IntegrationCorrelation.external_record_id == clean_ext_id,
            IntegrationCorrelation.incident_id == incident_id,
            IntegrationCorrelation.is_deleted == False
        ).first()

        if existing:
            existing.correlation_id = clean_corr_id
            existing.event_type = event_type or existing.event_type
            if external_app_id:
                existing.external_app_id = external_app_id
            if inbound_event_id:
                existing.inbound_event_id = inbound_event_id
            if metadata_payload:
                existing.metadata_payload = metadata_payload
            existing.updated_at = datetime.utcnow()
            db.commit()
            db.refresh(existing)
            return existing

        db_obj = IntegrationCorrelation(
            integration_id=integration_id,
            incident_id=incident_id,
            external_record_id=clean_ext_id,
            correlation_id=clean_corr_id,
            external_app_id=external_app_id,
            inbound_event_id=inbound_event_id,
            event_type=event_type or "inbound_event",
            metadata_payload=metadata_payload or {},
            msp_id=msp_id,
            customer_id=customer_id
        )
        db.add(db_obj)
        db.commit()
        db.refresh(db_obj)
        return db_obj

    def list_by_incident(self, db: Session, incident_id: UUID) -> List[IntegrationCorrelation]:
        return db.query(IntegrationCorrelation).filter(
            IntegrationCorrelation.incident_id == incident_id,
            IntegrationCorrelation.is_deleted == False
        ).all()

    def get_by_external_record(
        self, db: Session, integration_id: UUID, external_record_id: str
    ) -> Optional[IntegrationCorrelation]:
        return db.query(IntegrationCorrelation).filter(
            IntegrationCorrelation.integration_id == integration_id,
            IntegrationCorrelation.external_record_id == str(external_record_id).strip(),
            IntegrationCorrelation.is_deleted == False
        ).first()

    def get_by_correlation_id(
        self, db: Session, correlation_id: str
    ) -> List[IntegrationCorrelation]:
        return db.query(IntegrationCorrelation).filter(
            IntegrationCorrelation.correlation_id == str(correlation_id).strip(),
            IntegrationCorrelation.is_deleted == False
        ).all()

    def is_authorized_for_incident(
        self, db: Session, integration_id: UUID, incident_id: UUID
    ) -> bool:
        """Checks if a given integration is correlated with or owns an incident."""
        from app.models.ticket import Ticket
        ticket = db.query(Ticket).filter(Ticket.id == incident_id, Ticket.is_deleted == False).first()
        if not ticket:
            return False
        if ticket.integration_id == integration_id:
            return True
        corr = db.query(IntegrationCorrelation).filter(
            IntegrationCorrelation.integration_id == integration_id,
            IntegrationCorrelation.incident_id == incident_id,
            IntegrationCorrelation.is_deleted == False
        ).first()
        return corr is not None


correlation_repo = IntegrationCorrelationRepository()


integration_repo = IntegrationRepository()
credential_repo = CredentialRepository()
event_log_repo = EventLogRepository()


class IntegrationTemplateRepository:

    def list(self, db: Session, integration_type: Optional[str] = None) -> List[IntegrationTemplate]:
        query = db.query(IntegrationTemplate).filter(IntegrationTemplate.is_deleted == False)
        if integration_type:
            query = query.filter(IntegrationTemplate.integration_type.ilike(f"%{integration_type.strip()}%"))
        return query.order_by(IntegrationTemplate.name).all()

    def get_by_id(self, db: Session, template_id: UUID) -> Optional[IntegrationTemplate]:
        return db.query(IntegrationTemplate).filter(
            IntegrationTemplate.id == template_id,
            IntegrationTemplate.is_deleted == False
        ).first()

    def create(
        self,
        db: Session,
        name: str,
        integration_type: str,
        description: Optional[str],
        icon: Optional[str],
        default_mapping_config: Dict[str, Any],
        default_dedupe_config: Dict[str, Any],
        sample_payload: Dict[str, Any],
        default_category: Optional[str],
        default_subcategory: Optional[str],
        default_ticket_type: str = "incident",
        default_priority: Optional[str] = "P3 - Moderate",
        source_name: Optional[str] = None,
        msp_id: Optional[UUID] = None,
        customer_id: Optional[UUID] = None,
        user_id: Optional[UUID] = None
    ) -> IntegrationTemplate:
        db_obj = IntegrationTemplate(
            name=name,
            integration_type=integration_type,
            description=description,
            icon=icon or "Layers",
            default_mapping_config=default_mapping_config or {},
            default_dedupe_config=default_dedupe_config or {},
            sample_payload=sample_payload or {},
            default_category=default_category,
            default_subcategory=default_subcategory,
            default_ticket_type=default_ticket_type,
            default_priority=default_priority,
            source_name=source_name,
            is_system=False,
            msp_id=msp_id,
            customer_id=customer_id,
            created_by=user_id,
            updated_by=user_id
        )
        db.add(db_obj)
        db.commit()
        db.refresh(db_obj)
        return db_obj


class WebhookSubscriptionRepository:

    def get_by_id(
        self,
        db: Session,
        subscription_id: UUID,
        msp_id: Optional[UUID] = None,
        customer_id: Optional[UUID] = None
    ) -> Optional[WebhookSubscription]:
        query = db.query(WebhookSubscription).filter(
            WebhookSubscription.id == subscription_id,
            WebhookSubscription.is_deleted == False
        )
        if msp_id:
            query = query.filter((WebhookSubscription.msp_id == msp_id) | (WebhookSubscription.msp_id == None))
        if customer_id:
            query = query.filter((WebhookSubscription.customer_id == customer_id) | (WebhookSubscription.customer_id == None))
        return query.first()

    def list(
        self,
        db: Session,
        msp_id: Optional[UUID] = None,
        customer_id: Optional[UUID] = None,
        is_active: Optional[bool] = None,
        integration_id: Optional[UUID] = None,
        page: int = 1,
        page_size: int = 20
    ) -> Tuple[List[WebhookSubscription], int]:
        query = db.query(WebhookSubscription).filter(WebhookSubscription.is_deleted == False)

        if msp_id:
            query = query.filter((WebhookSubscription.msp_id == msp_id) | (WebhookSubscription.msp_id == None))
        if customer_id:
            query = query.filter((WebhookSubscription.customer_id == customer_id) | (WebhookSubscription.customer_id == None))
        if is_active is not None:
            query = query.filter(WebhookSubscription.is_active == is_active)
        if integration_id:
            query = query.filter(WebhookSubscription.integration_id == integration_id)

        total = query.count()
        offset = max(0, (page - 1) * page_size)
        items = query.order_by(desc(WebhookSubscription.created_at)).offset(offset).limit(page_size).all()
        return items, total

    def create(
        self,
        db: Session,
        name: str,
        url: str,
        secret: Optional[str],
        events: List[str],
        filters: Dict[str, Any],
        headers: Optional[Dict[str, str]],
        is_active: bool = True,
        retry_max_attempts: int = 5,
        integration_id: Optional[UUID] = None,
        msp_id: Optional[UUID] = None,
        customer_id: Optional[UUID] = None,
        user_id: Optional[UUID] = None
    ) -> WebhookSubscription:
        db_obj = WebhookSubscription(
            name=name,
            url=url,
            secret=secret,
            events=events or ["incident.created", "incident.updated", "incident.resolved"],
            filters=filters or {},
            headers=headers or {},
            is_active=is_active,
            retry_max_attempts=retry_max_attempts or 5,
            integration_id=integration_id,
            msp_id=msp_id,
            customer_id=customer_id,
            created_by=user_id,
            updated_by=user_id
        )
        db.add(db_obj)
        db.commit()
        db.refresh(db_obj)
        return db_obj

    def update(
        self,
        db: Session,
        subscription: WebhookSubscription,
        update_data: Dict[str, Any],
        user_id: Optional[UUID] = None
    ) -> WebhookSubscription:
        for field, value in update_data.items():
            if hasattr(subscription, field) and value is not None:
                setattr(subscription, field, value)
        subscription.updated_by = user_id
        subscription.updated_at = datetime.utcnow()
        db.commit()
        db.refresh(subscription)
        return subscription

    def delete(
        self,
        db: Session,
        subscription: WebhookSubscription,
        user_id: Optional[UUID] = None
    ) -> WebhookSubscription:
        subscription.is_deleted = True
        subscription.deleted_at = datetime.utcnow()
        subscription.updated_by = user_id
        db.commit()
        return subscription


class WebhookDeliveryLogRepository:

    def list_by_subscription(
        self,
        db: Session,
        subscription_id: UUID,
        status: Optional[str] = None,
        page: int = 1,
        page_size: int = 20
    ) -> Tuple[List[WebhookDeliveryLog], int]:
        return self.list(db, subscription_id=subscription_id, status=status, page=page, page_size=page_size)

    def list(
        self,
        db: Session,
        subscription_id: Optional[UUID] = None,
        incident_id: Optional[UUID] = None,
        integration_id: Optional[UUID] = None,
        correlation_id: Optional[str] = None,
        status: Optional[str] = None,
        search: Optional[str] = None,
        page: int = 1,
        page_size: int = 20
    ) -> Tuple[List[WebhookDeliveryLog], int]:
        query = db.query(WebhookDeliveryLog).filter(
            WebhookDeliveryLog.is_deleted == False
        )
        if subscription_id:
            query = query.filter(WebhookDeliveryLog.subscription_id == subscription_id)
        if incident_id:
            query = query.filter(WebhookDeliveryLog.incident_id == incident_id)
        if integration_id:
            query = query.filter(WebhookDeliveryLog.integration_id == integration_id)
        if correlation_id and correlation_id.strip():
            query = query.filter(WebhookDeliveryLog.correlation_id == correlation_id.strip())
        if status and status.strip():
            query = query.filter(WebhookDeliveryLog.status.ilike(f"%{status.strip()}%"))
        if search and search.strip():
            sc = f"%{search.strip()}%"
            query = query.filter(or_(
                WebhookDeliveryLog.event_type.ilike(sc),
                WebhookDeliveryLog.correlation_id.ilike(sc),
                WebhookDeliveryLog.external_event_id.ilike(sc),
                WebhookDeliveryLog.application_name.ilike(sc),
                WebhookDeliveryLog.target_url.ilike(sc)
            ))

        total = query.count()
        offset = max(0, (page - 1) * page_size)
        items = query.order_by(desc(WebhookDeliveryLog.created_at)).offset(offset).limit(page_size).all()
        return items, total

    def get_by_id(self, db: Session, delivery_id: UUID) -> Optional[WebhookDeliveryLog]:
        return db.query(WebhookDeliveryLog).filter(
            WebhookDeliveryLog.id == delivery_id,
            WebhookDeliveryLog.is_deleted == False
        ).first()


template_repo = IntegrationTemplateRepository()
webhook_sub_repo = WebhookSubscriptionRepository()
webhook_delivery_repo = WebhookDeliveryLogRepository()
