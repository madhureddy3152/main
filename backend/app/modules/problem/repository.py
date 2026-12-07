from typing import Optional, List, Tuple, Dict, Any
from uuid import UUID
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import or_, and_, desc, func, text, case
from datetime import datetime, timedelta

from app.models.problem import Problem, ProblemIncident, ProblemTimeline, ProblemTask, ProblemWorkNote
from app.models.ticket import Ticket
from app.models.user import User
from app.models.assignment_group import AssignmentGroup, GroupMember, GroupManager

class ProblemRepository:

    @staticmethod
    def get_by_id(db: Session, problem_id: UUID) -> Optional[Problem]:
        return db.query(Problem).filter(
            Problem.id == problem_id,
            Problem.is_deleted == False
        ).first()

    @staticmethod
    def get_by_number(db: Session, msp_id: UUID, problem_number: str) -> Optional[Problem]:
        return db.query(Problem).filter(
            Problem.msp_id == msp_id,
            Problem.problem_number == problem_number,
            Problem.is_deleted == False
        ).first()

    @staticmethod
    def list_problems(
        db: Session,
        msp_id: Optional[UUID] = None,
        customer_id: Optional[UUID] = None,
        user: Optional[User] = None,
        search: Optional[str] = None,
        status: Optional[str] = None,
        status_filter: Optional[str] = None,
        priority: Optional[str] = None,
        problem_type: Optional[str] = None,
        source: Optional[str] = None,
        category: Optional[str] = None,
        assignment_group_id: Optional[UUID] = None,
        assigned_group_id: Optional[UUID] = None,
        assigned_to_id: Optional[UUID] = None,
        is_known_error: Optional[bool] = None,
        is_parent: Optional[bool] = None,
        created_from: Optional[datetime] = None,
        created_to: Optional[datetime] = None,
        page: int = 1,
        page_size: int = 10,
        size: Optional[int] = None,
        sort_by: str = "created_at",
        sort_order: str = "desc",
        **kwargs
    ) -> Tuple[List[Problem], int]:
        query = db.query(Problem).filter(Problem.is_deleted == False)

        effective_status = status_filter if status_filter is not None else status
        effective_page_size = size if size is not None else page_size
        effective_group_id = assigned_group_id if assigned_group_id is not None else assignment_group_id

        if msp_id:
            query = query.filter(Problem.msp_id == msp_id)

        if customer_id:
            query = query.filter(Problem.customer_id == customer_id)

        # Enforce group-based and assignment-based visibility (Requirements 1, 2, 3, 4)
        if user:
            role = (user.role or "").lower().strip()
            module_roles = [mr.lower().strip() for mr in (user.module_roles or [])]
            all_roles = {role, *module_roles}

            is_msp_admin = (
                getattr(user, "is_superuser", False) or
                bool(all_roles & {"admin", "msp_admin", "super_admin", "administrator"})
            )
            is_customer_admin = bool(all_roles & {"customer_admin"})
            is_problem_manager = bool(all_roles & {"problem_manager", "problemmanager"})
            is_problem_agent = bool(all_roles & {"problem_agent", "problemagent", "problem_agent_l1", "problem_agent_l2", "problem_agent_l3"})

            if is_msp_admin:
                # Requirement 4: MSP Admin can view all problems across authorized customers within their MSP tenant
                pass
            elif is_customer_admin:
                # Customer Admin sees problems within their customer tenant
                if user.customer_id:
                    query = query.filter(Problem.customer_id == user.customer_id)
            elif is_problem_manager:
                # Requirement 1: Each Problem Manager can view and manage problems belonging only to their assigned groups.
                # Requirement 3: Allow a Problem Manager to manage multiple groups if explicitly configured.
                gm_records = db.query(GroupManager.group_id).filter(
                    GroupManager.manager_id == user.id,
                    GroupManager.is_deleted == False
                ).all()
                managed_group_ids = {r[0] for r in gm_records}
                if getattr(user, "problem_assignment_group_id", None):
                    managed_group_ids.add(user.problem_assignment_group_id)
                if getattr(user, "assignment_group_id", None):
                    ag = db.query(AssignmentGroup).filter(
                        AssignmentGroup.id == user.assignment_group_id,
                        AssignmentGroup.is_deleted == False
                    ).first()
                    if ag and ag.module_type in ("problem", "both"):
                        managed_group_ids.add(user.assignment_group_id)

                if managed_group_ids:
                    query = query.filter(
                        or_(
                            Problem.assignment_group_id.in_(list(managed_group_ids)),
                            Problem.problem_manager_id == user.id
                        )
                    )
                else:
                    query = query.filter(Problem.problem_manager_id == user.id)
            elif is_problem_agent:
                # Requirement 2: Problem Agents can view problems assigned to them and tasks assigned to them.
                task_problem_ids_subq = db.query(ProblemTask.problem_id).filter(
                    ProblemTask.assigned_to_id == user.id,
                    ProblemTask.is_deleted == False
                )
                query = query.filter(
                    or_(
                        Problem.assigned_to_id == user.id,
                        Problem.primary_technical_owner_id == user.id,
                        Problem.investigation_owner_id == user.id,
                        Problem.created_by == user.id,
                        Problem.id.in_(task_problem_ids_subq),
                        Problem.is_known_error == True
                    )
                )
            else:
                task_problem_ids_subq = db.query(ProblemTask.problem_id).filter(
                    ProblemTask.assigned_to_id == user.id,
                    ProblemTask.is_deleted == False
                )
                query = query.filter(
                    or_(
                        Problem.assigned_to_id == user.id,
                        Problem.id.in_(task_problem_ids_subq),
                        Problem.is_known_error == True
                    )
                )

        if search and search.strip():
            s = f"%{search.strip().lower()}%"
            query = query.filter(
                or_(
                    func.lower(Problem.problem_number).ilike(s),
                    func.lower(Problem.title).ilike(s),
                    func.lower(Problem.description).ilike(s),
                    func.lower(Problem.root_cause).ilike(s),
                    func.lower(Problem.workaround).ilike(s),
                    func.lower(Problem.affected_service).ilike(s),
                    func.lower(Problem.configuration_item).ilike(s),
                    func.lower(Problem.category).ilike(s),
                    func.lower(Problem.subcategory).ilike(s),
                    func.lower(Problem.assigned_group).ilike(s),
                )
            )

        if effective_status:
            eff_lower = effective_status.strip().lower()
            if eff_lower == "active":
                query = query.filter(Problem.status.notin_(["Resolved", "Closed", "Cancelled"]))
            elif eff_lower in ["open", "exclude_closed", "not_closed"]:
                query = query.filter(Problem.status != "Closed")
            elif eff_lower == "investigation":
                query = query.filter(Problem.status.in_(["Assess", "Under Investigation", "Fix in Progress"]))
            elif eff_lower == "rca":
                query = query.filter(
                    or_(
                        Problem.status.in_(["RCA", "RCA Pending", "RCA Rejected", "Rework Required"]),
                        Problem.rca_status.in_(["Submitted", "Rejected", "Rework Required"])
                    )
                )
            elif eff_lower == "resolved":
                query = query.filter(Problem.status == "Resolved")
            elif eff_lower == "closed":
                query = query.filter(func.lower(Problem.status) == "closed")
            else:
                query = query.filter(func.lower(Problem.status) == eff_lower)

        if priority:
            query = query.filter(Problem.priority == priority)

        if problem_type:
            query = query.filter(func.lower(Problem.problem_type) == problem_type.strip().lower())

        if source:
            query = query.filter(func.lower(Problem.source) == source.strip().lower())

        if category:
            query = query.filter(func.lower(Problem.category) == category.strip().lower())

        if effective_group_id:
            query = query.filter(Problem.assignment_group_id == effective_group_id)

        if assigned_to_id:
            query = query.filter(Problem.assigned_to_id == assigned_to_id)

        if is_known_error is not None:
            query = query.filter(Problem.is_known_error == is_known_error)

        if is_parent is not None:
            query = query.filter(Problem.is_parent == is_parent)

        if created_from:
            query = query.filter(Problem.created_at >= created_from)

        if created_to:
            query = query.filter(Problem.created_at <= created_to)

        total = query.count()

        # Sorting
        sort_col = getattr(Problem, sort_by, Problem.created_at)
        if sort_order.lower() == "asc":
            query = query.order_by(sort_col.asc())
        else:
            query = query.order_by(sort_col.desc())

        # Pagination
        offset = (page - 1) * effective_page_size
        items = query.offset(offset).limit(effective_page_size).all()

        return items, total

    @staticmethod
    def create_problem(db: Session, problem: Problem) -> Problem:
        db.add(problem)
        db.commit()
        db.refresh(problem)
        return problem

    @staticmethod
    def update_problem(db: Session, problem: Problem) -> Problem:
        problem.updated_at = datetime.utcnow()
        db.commit()
        db.refresh(problem)
        return problem

    @staticmethod
    def link_incident(db: Session, link: ProblemIncident) -> ProblemIncident:
        existing = db.query(ProblemIncident).filter(
            ProblemIncident.problem_id == link.problem_id,
            ProblemIncident.incident_id == link.incident_id
        ).first()
        if existing:
            existing.is_deleted = False
            existing.linked_by_id = link.linked_by_id
            existing.updated_at = datetime.utcnow()
            db.commit()
            db.refresh(existing)
            return existing
        db.add(link)
        db.commit()
        db.refresh(link)
        return link

    @staticmethod
    def unlink_incident(db: Session, problem_id: UUID, incident_id: UUID) -> bool:
        link = db.query(ProblemIncident).filter(
            ProblemIncident.problem_id == problem_id,
            ProblemIncident.incident_id == incident_id,
            ProblemIncident.is_deleted == False
        ).first()
        if not link:
            return False
        link.is_deleted = True
        db.commit()
        return True

    @staticmethod
    def get_incident_link(db: Session, problem_id: UUID, incident_id: UUID) -> Optional[ProblemIncident]:
        return db.query(ProblemIncident).filter(
            ProblemIncident.problem_id == problem_id,
            ProblemIncident.incident_id == incident_id,
            ProblemIncident.is_deleted == False
        ).first()

    @staticmethod
    def get_active_incident_link(db: Session, incident_id: UUID) -> Optional[ProblemIncident]:
        """
        Return the single active (non-deleted) problem link for an incident,
        joining on non-deleted Problem records.
        """
        return db.query(ProblemIncident).join(
            Problem, Problem.id == ProblemIncident.problem_id
        ).filter(
            ProblemIncident.incident_id == incident_id,
            ProblemIncident.is_deleted == False,
            Problem.is_deleted == False
        ).first()

    @staticmethod
    def get_linked_incidents(db: Session, problem_id: UUID) -> List[ProblemIncident]:
        return db.query(ProblemIncident).filter(
            ProblemIncident.problem_id == problem_id,
            ProblemIncident.is_deleted == False
        ).order_by(ProblemIncident.created_at.desc()).all()

    @staticmethod
    def get_problems_for_incident(db: Session, incident_id: UUID) -> List[Problem]:
        links = db.query(ProblemIncident).filter(
            ProblemIncident.incident_id == incident_id,
            ProblemIncident.is_deleted == False
        ).all()
        problem_ids = [l.problem_id for l in links]
        if not problem_ids:
            return []
        return db.query(Problem).filter(
            Problem.id.in_(problem_ids),
            Problem.is_deleted == False
        ).all()

    @staticmethod
    def add_timeline_entry(
        db: Session,
        problem_id: UUID,
        actor_id: Optional[UUID],
        action_type: str,
        description: str,
        msp_id: Optional[UUID] = None,
        customer_id: Optional[UUID] = None,
        details: Optional[dict] = None
    ) -> ProblemTimeline:
        entry = ProblemTimeline(
            problem_id=problem_id,
            actor_id=actor_id,
            action_type=action_type,
            description=description,
            msp_id=msp_id,
            customer_id=customer_id,
            details=details or {}
        )
        db.add(entry)
        db.commit()
        db.refresh(entry)
        return entry

    @staticmethod
    def get_timeline(db: Session, problem_id: UUID) -> List[ProblemTimeline]:
        return db.query(ProblemTimeline).filter(
            ProblemTimeline.problem_id == problem_id,
            ProblemTimeline.is_deleted == False
        ).order_by(ProblemTimeline.created_at.desc()).all()

    @staticmethod
    def get_reports_summary(
        db: Session,
        msp_id: Optional[UUID] = None,
        customer_id: Optional[UUID] = None
    ) -> Dict[str, Any]:
        """Aggregate Problem analytics respecting tenant isolation."""
        query = db.query(Problem).filter(Problem.is_deleted == False)
        if msp_id:
            query = query.filter(Problem.msp_id == msp_id)
        if customer_id:
            query = query.filter(Problem.customer_id == customer_id)

        all_problems = query.all()
        total = len(all_problems)

        by_status: Dict[str, int] = {}
        by_priority: Dict[str, int] = {}
        by_group: Dict[str, int] = {}
        by_customer: Dict[str, int] = {}
        by_type: Dict[str, int] = {"Reactive": 0, "Proactive": 0}
        
        now = datetime.utcnow()
        aging = {"<7_days": 0, "7-30_days": 0, "30-90_days": 0, ">90_days": 0}
        known_errors_count = 0
        with_workaround_count = 0
        awaiting_changes_count = 0
        reopened_count = 0

        for p in all_problems:
            s = p.status or "New"
            by_status[s] = by_status.get(s, 0) + 1

            pr = p.priority or "P3 - Moderate"
            by_priority[pr] = by_priority.get(pr, 0) + 1

            grp = p.assigned_group or "Unassigned"
            by_group[grp] = by_group.get(grp, 0) + 1

            cname = p.customer_name or "MSP Internal"
            by_customer[cname] = by_customer.get(cname, 0) + 1

            ptype = p.problem_type or "Reactive"
            by_type[ptype] = by_type.get(ptype, 0) + 1

            if p.is_known_error or p.status == "Known Error":
                known_errors_count += 1

            if p.workaround_available or p.workaround:
                with_workaround_count += 1

            if p.related_change_number:
                awaiting_changes_count += 1

            if p.reopen_reason:
                reopened_count += 1

            # Aging for open problems
            if s not in ("Resolved", "Closed", "Cancelled"):
                age_days = (now - p.created_at).days if p.created_at else 0
                if age_days < 7:
                    aging["<7_days"] += 1
                elif age_days <= 30:
                    aging["7-30_days"] += 1
                elif age_days <= 90:
                    aging["30-90_days"] += 1
                else:
                    aging[">90_days"] += 1

        return {
            "total_problems": total,
            "open_problems": total - by_status.get("Resolved", 0) - by_status.get("Closed", 0) - by_status.get("Cancelled", 0),
            "by_status": by_status,
            "by_priority": by_priority,
            "by_group": by_group,
            "by_customer": by_customer,
            "by_type": by_type,
            "aging": aging,
            "known_errors_count": known_errors_count,
            "with_workaround_count": with_workaround_count,
            "awaiting_changes_count": awaiting_changes_count,
            "reopened_count": reopened_count,
        }

    @staticmethod
    def get_children(db: Session, parent_id: UUID, customer_id: Optional[UUID] = None) -> List[Problem]:
        query = db.query(Problem).filter(
            Problem.parent_id == parent_id,
            Problem.is_deleted == False
        )
        if customer_id:
            query = query.filter(Problem.customer_id == customer_id)
        return query.order_by(Problem.created_at.desc()).all()

    @staticmethod
    def count_children(db: Session, parent_id: UUID, customer_id: Optional[UUID] = None) -> int:
        query = db.query(func.count(Problem.id)).filter(
            Problem.parent_id == parent_id,
            Problem.is_deleted == False
        )
        if customer_id:
            query = query.filter(Problem.customer_id == customer_id)
        return query.scalar() or 0

    @staticmethod
    def get_duplicates(db: Session, survivor_id: UUID) -> List[Problem]:
        return db.query(Problem).filter(
            Problem.duplicate_of_id == survivor_id,
            Problem.is_deleted == False
        ).order_by(Problem.created_at.desc()).all()

    # ── Problem Tasks (Section 10) ─────────────────────────────────────────

    @staticmethod
    def create_task(db: Session, task: ProblemTask) -> ProblemTask:
        db.add(task)
        db.commit()
        db.refresh(task)
        return task

    @staticmethod
    def get_task_by_id(db: Session, task_id: UUID) -> Optional[ProblemTask]:
        return db.query(ProblemTask).filter(
            ProblemTask.id == task_id,
            ProblemTask.is_deleted == False
        ).first()

    @staticmethod
    def get_tasks_for_problem(db: Session, problem_id: UUID) -> List[ProblemTask]:
        return db.query(ProblemTask).filter(
            ProblemTask.problem_id == problem_id,
            ProblemTask.is_deleted == False
        ).order_by(ProblemTask.created_at.desc()).all()

    @staticmethod
    def update_task(db: Session, task: ProblemTask) -> ProblemTask:
        db.add(task)
        db.commit()
        db.refresh(task)
        return task

    @staticmethod
    def delete_task(db: Session, task_id: UUID) -> bool:
        t = db.query(ProblemTask).filter(ProblemTask.id == task_id).first()
        if not t:
            return False
        t.is_deleted = True
        t.deleted_at = datetime.utcnow()
        db.commit()
        return True

    @staticmethod
    def add_work_note(
        db: Session,
        problem_id: UUID,
        author_id: Optional[UUID],
        author_name: Optional[str],
        author_email: Optional[str],
        author_role: Optional[str],
        content: str,
        msp_id: Optional[UUID] = None,
        customer_id: Optional[UUID] = None
    ) -> ProblemWorkNote:
        note = ProblemWorkNote(
            problem_id=problem_id,
            author_id=author_id,
            author_name=author_name,
            author_email=author_email,
            author_role=author_role,
            content=content,
            msp_id=msp_id,
            customer_id=customer_id,
            created_at=datetime.utcnow()
        )
        db.add(note)
        db.commit()
        db.refresh(note)
        return note

    @staticmethod
    def get_work_notes(db: Session, problem_id: UUID) -> List[ProblemWorkNote]:
        return db.query(ProblemWorkNote).filter(
            ProblemWorkNote.problem_id == problem_id,
            ProblemWorkNote.is_deleted == False
        ).order_by(ProblemWorkNote.created_at.desc()).all()
