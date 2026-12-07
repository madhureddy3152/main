from pydantic import BaseModel, UUID4, ConfigDict
from typing import Optional, List, Dict
from datetime import datetime

class TeamMemberNode(BaseModel):
    id: Optional[UUID4] = None
    email: Optional[str] = ""
    full_name: Optional[str] = None
    role: Optional[str] = "Engineer"
    employee_id: Optional[str] = None
    department: Optional[str] = None
    reports_to_user_id: Optional[UUID4] = None
    reports_to_name: Optional[str] = None
    assignment_group_id: Optional[UUID4] = None
    assignment_group_name: Optional[str] = None
    active_tickets_count: Optional[int] = 0
    is_active: Optional[bool] = True

    model_config = ConfigDict(from_attributes=True)

class ManagerHierarchyGroup(BaseModel):
    manager_id: Optional[UUID4] = None
    manager_name: Optional[str] = ""
    manager_email: Optional[str] = ""
    manager_role: Optional[str] = "Manager"
    members: Optional[List[TeamMemberNode]] = []

    model_config = ConfigDict(from_attributes=True)

class GroupHierarchyResponse(BaseModel):
    assignment_group_id: Optional[UUID4] = None
    assignment_group_name: Optional[str] = ""
    managers: Optional[List[ManagerHierarchyGroup]] = []
    unassigned_members: Optional[List[TeamMemberNode]] = []

    model_config = ConfigDict(from_attributes=True)

class EngineerWorkload(BaseModel):
    engineer_id: Optional[UUID4] = None
    engineer_name: Optional[str] = ""
    team_name: Optional[str] = None
    group_id: Optional[UUID4] = None
    open_tickets: Optional[int] = 0
    resolved_today: Optional[int] = 0
    sla_breached: Optional[int] = 0
    response_sla_breached: Optional[int] = 0
    near_sla_count: Optional[int] = 0
    last_assigned: Optional[str] = None
    capacity_limit: Optional[int] = 50
    max_active_tickets: Optional[int] = 50
    utilization_percentage: Optional[float] = 0.0

    model_config = ConfigDict(from_attributes=True)

class ManagedGroupOption(BaseModel):
    id: Optional[UUID4] = None
    name: Optional[str] = ""
    support_level: Optional[str] = "L1"
    open_tickets_count: Optional[int] = 0
    engineers_count: Optional[int] = 0

    model_config = ConfigDict(from_attributes=True)

class TeamBreakdownItem(BaseModel):
    group_id: Optional[UUID4] = None
    group_name: Optional[str] = ""
    support_level: Optional[str] = "L1"
    open_tickets: Optional[int] = 0
    sla_breached: Optional[int] = 0
    response_sla_breached: Optional[int] = 0
    near_sla_count: Optional[int] = 0
    avg_mttr_minutes: Optional[float] = 0.0
    engineers_count: Optional[int] = 0
    unassigned_count: Optional[int] = 0
    max_active_tickets: Optional[int] = 50
    utilization_percentage: Optional[float] = 0.0

    model_config = ConfigDict(from_attributes=True)

class ManagerDashboardMetrics(BaseModel):
    manager_id: Optional[UUID4] = None
    manager_name: Optional[str] = ""
    total_team_members: Optional[int] = 0
    open_tickets_count: Optional[int] = 0
    unassigned_queue_count: Optional[int] = 0
    in_progress_count: Optional[int] = 0
    assigned_tickets_count: Optional[int] = 0
    pending_customer_count: Optional[int] = 0
    on_hold_count: Optional[int] = 0
    resolved_today_count: Optional[int] = 0
    closed_today_count: Optional[int] = 0
    near_sla_breach_count: Optional[int] = 0
    response_sla_breached_count: Optional[int] = 0
    sla_breached_count: Optional[int] = 0
    avg_resolution_time_minutes: Optional[float] = 0.0
    selected_group_id: Optional[str] = "all"
    managed_teams: Optional[List[ManagedGroupOption]] = []
    teams_breakdown: Optional[List[TeamBreakdownItem]] = []
    engineer_workload: Optional[List[EngineerWorkload]] = []
    team_tickets: Optional[List[dict]] = []
    avg_team_utilization: Optional[float] = 0.0
    sparklines: Optional[Dict[str, List[float]]] = None

    model_config = ConfigDict(from_attributes=True)
