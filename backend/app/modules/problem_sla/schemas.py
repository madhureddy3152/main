from typing import Optional, List, Dict, Any
from uuid import UUID
from datetime import datetime
from pydantic import BaseModel, Field, field_validator, model_validator


class ProblemSLAPriorityTargets(BaseModel):
    assessment_minutes: int
    rca_minutes: int
    resolution_minutes: int


class ProblemSLAPolicyCreate(BaseModel):
    name: str = Field(..., description="Problem SLA policy name")

    @field_validator("name", mode="before")
    @classmethod
    def validate_name(cls, v: Any) -> str:
        raw = str(v) if v is not None else ""
        clean = raw.strip()
        if not clean:
            raise ValueError("Problem SLA policy name cannot be empty or whitespace.")
        if raw != clean:
            raise ValueError("Problem SLA policy name must not contain leading or trailing whitespace.")
        if len(clean) < 2 or len(clean) > 150:
            raise ValueError("Problem SLA policy name must be between 2 and 150 characters.")
        return clean
    description: Optional[str] = None
    customer_id: Optional[UUID] = None  # None indicates MSP Internal scope
    is_active: bool = True
    is_default: bool = False

    business_hours_mode: str = "24x7"  # "24x7", "8x5", "custom"
    business_hours_text: Optional[str] = None
    business_days: Optional[List[str]] = ["Mon", "Tue", "Wed", "Thu", "Fri"]
    business_hours_start: Optional[str] = "09:00"
    business_hours_end: Optional[str] = "18:00"
    timezone: Optional[str] = "IST (+5:30)"

    # Priority Targets: Assessment (in minutes)
    p1_assessment_minutes: int = 120   # 2 hours
    p2_assessment_minutes: int = 240   # 4 hours
    p3_assessment_minutes: int = 480   # 8 hours
    p4_assessment_minutes: int = 1440  # 24 hours

    # Priority Targets: RCA (in minutes)
    p1_rca_minutes: int = 480          # 8 hours
    p2_rca_minutes: int = 1440         # 24 hours / 1 day
    p3_rca_minutes: int = 4320         # 72 hours / 3 days
    p4_rca_minutes: int = 10080        # 168 hours / 7 days

    # Priority Targets: Permanent Resolution (in minutes)
    p1_resolution_minutes: int = 1440  # 24 hours / 1 day
    p2_resolution_minutes: int = 4320  # 72 hours / 3 days
    p3_resolution_minutes: int = 10080 # 168 hours / 7 days
    p4_resolution_minutes: int = 20160 # 336 hours / 14 days

    # Governance
    allow_pause: bool = True
    max_pause_days: Optional[int] = 7
    pause_reasons: Optional[List[str]] = None


class ProblemSLAPolicyUpdate(BaseModel):
    name: Optional[str] = None

    @model_validator(mode="before")
    @classmethod
    def validate_update_name(cls, data: Any) -> Any:
        if isinstance(data, dict) and "name" in data:
            raw = data.get("name")
            if raw is None or not str(raw).strip():
                raise ValueError("Problem SLA policy name cannot be empty or whitespace.")
            if str(raw) != str(raw).strip():
                raise ValueError("Problem SLA policy name must not contain leading or trailing whitespace.")
            clean = str(raw).strip()
            if len(clean) < 2 or len(clean) > 150:
                raise ValueError("Problem SLA policy name must be between 2 and 150 characters.")
        return data
    description: Optional[str] = None
    customer_id: Optional[UUID] = None
    is_active: Optional[bool] = None
    is_default: Optional[bool] = None

    business_hours_mode: Optional[str] = None
    business_hours_text: Optional[str] = None
    business_days: Optional[List[str]] = None
    business_hours_start: Optional[str] = None
    business_hours_end: Optional[str] = None
    timezone: Optional[str] = None

    p1_assessment_minutes: Optional[int] = None
    p2_assessment_minutes: Optional[int] = None
    p3_assessment_minutes: Optional[int] = None
    p4_assessment_minutes: Optional[int] = None

    p1_rca_minutes: Optional[int] = None
    p2_rca_minutes: Optional[int] = None
    p3_rca_minutes: Optional[int] = None
    p4_rca_minutes: Optional[int] = None

    p1_resolution_minutes: Optional[int] = None
    p2_resolution_minutes: Optional[int] = None
    p3_resolution_minutes: Optional[int] = None
    p4_resolution_minutes: Optional[int] = None

    allow_pause: Optional[bool] = None
    max_pause_days: Optional[int] = None
    pause_reasons: Optional[List[str]] = None


class ProblemSLAPolicyResponse(BaseModel):
    id: UUID
    msp_id: UUID
    customer_id: Optional[UUID] = None
    customer_name: Optional[str] = None
    name: str
    description: Optional[str] = None
    is_active: bool
    is_default: bool

    business_hours_mode: str
    business_hours_text: Optional[str] = None
    business_days: Optional[List[str]] = None
    business_hours_start: Optional[str] = None
    business_hours_end: Optional[str] = None
    timezone: Optional[str] = None

    p1_assessment_minutes: int
    p2_assessment_minutes: int
    p3_assessment_minutes: int
    p4_assessment_minutes: int

    p1_rca_minutes: int
    p2_rca_minutes: int
    p3_rca_minutes: int
    p4_rca_minutes: int

    p1_resolution_minutes: int
    p2_resolution_minutes: int
    p3_resolution_minutes: int
    p4_resolution_minutes: int

    allow_pause: bool
    max_pause_days: Optional[int] = None
    pause_reasons: Optional[List[str]] = None

    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None

    class Config:
        from_attributes = True

