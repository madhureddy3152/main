from __future__ import annotations
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from typing import List, Optional
from uuid import UUID
from pydantic import BaseModel, ConfigDict
from datetime import datetime
from app.api.deps import get_db, get_current_active_user
from app.models.user import User
from app.models.notification import InAppNotification
from app.core.schemas import StandardResponseMixin

router = APIRouter()

class NotificationResponse(StandardResponseMixin):
    id: Optional[UUID] = None
    title: Optional[str] = ""
    message: Optional[str] = ""
    ticket_id: Optional[UUID] = None
    ticket_number: Optional[str] = None
    notification_type: Optional[str] = None
    is_read: Optional[bool] = False
    created_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)

@router.get("", response_model=List[NotificationResponse])
@router.get("/", response_model=List[NotificationResponse])
def get_notifications(
    unread_only: bool = False,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Retrieve recent notifications for the logged-in user."""
    query = db.query(InAppNotification).filter(
        InAppNotification.user_id == current_user.id
    )
    if unread_only:
        query = query.filter(InAppNotification.is_read == False)
    notifications = query.order_by(InAppNotification.created_at.desc()).limit(50).all()

    # Batch-populate ticket_number if missing on legacy records (avoids N+1 queries)
    missing_ticket_ids = list({n.ticket_id for n in notifications if not n.ticket_number and n.ticket_id})
    if missing_ticket_ids:
        from app.models.ticket import Ticket
        ticket_rows = db.query(Ticket.id, Ticket.ticket_number).filter(Ticket.id.in_(missing_ticket_ids)).all()
        num_map = {tid: tnum for tid, tnum in ticket_rows}
        for n in notifications:
            if not n.ticket_number and n.ticket_id in num_map:
                n.ticket_number = num_map[n.ticket_id]

    return notifications

@router.post("/{notification_id}/read", response_model=NotificationResponse)
def mark_notification_read(
    notification_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Mark a notification as read."""
    notif = db.query(InAppNotification).filter(
        InAppNotification.id == notification_id,
        InAppNotification.user_id == current_user.id
    ).first()
    if not notif:
        raise HTTPException(status_code=404, detail="Notification not found")
    notif.is_read = True
    db.add(notif)
    db.commit()
    db.refresh(notif)
    return notif

@router.post("/read-all")
@router.post("/read-all/")
@router.post("/clear-all")
@router.post("/clear-all/")
def mark_all_notifications_read(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Mark all notifications as read / cleared for current user."""
    db.query(InAppNotification).filter(
        InAppNotification.user_id == current_user.id
    ).delete(synchronize_session=False)
    db.commit()
    return {"message": "All notifications cleared"}



class NotificationPreferenceResponse(BaseModel):
    email_notifications_enabled: bool = True
    in_app_notifications_enabled: bool = True
    notification_mode: str = "all"


class NotificationPreferenceUpdate(BaseModel):
    email_notifications_enabled: Optional[bool] = None
    in_app_notifications_enabled: Optional[bool] = None
    notification_mode: Optional[str] = None


@router.get("/preferences", response_model=NotificationPreferenceResponse)
def get_notification_preferences(
    current_user: User = Depends(get_current_active_user)
):
    """Get current user notification preferences."""
    return NotificationPreferenceResponse(
        email_notifications_enabled=getattr(current_user, "email_notifications_enabled", True),
        in_app_notifications_enabled=getattr(current_user, "in_app_notifications_enabled", True),
        notification_mode=getattr(current_user, "notification_mode", "all") or "all"
    )


@router.put("/preferences", response_model=NotificationPreferenceResponse)
def update_notification_preferences(
    pref_in: NotificationPreferenceUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    """Update user notification channel preferences."""
    if pref_in.email_notifications_enabled is not None:
        current_user.email_notifications_enabled = pref_in.email_notifications_enabled
    if pref_in.in_app_notifications_enabled is not None:
        current_user.in_app_notifications_enabled = pref_in.in_app_notifications_enabled
    if pref_in.notification_mode is not None:
        if pref_in.notification_mode not in ["all", "email_only", "in_app_only", "none"]:
            raise HTTPException(status_code=400, detail="Invalid notification_mode. Must be 'all', 'email_only', 'in_app_only', or 'none'.")
        current_user.notification_mode = pref_in.notification_mode

    db.add(current_user)
    db.commit()
    db.refresh(current_user)

    return NotificationPreferenceResponse(
        email_notifications_enabled=current_user.email_notifications_enabled,
        in_app_notifications_enabled=current_user.in_app_notifications_enabled,
        notification_mode=current_user.notification_mode
    )
