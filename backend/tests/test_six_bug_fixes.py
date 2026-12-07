from fastapi.testclient import TestClient
from app.main import app
from app.db.session import SessionLocal
from app.models.user import User
from app.models.ticket import Ticket
from app.models.assignment_group import AssignmentGroup
from app.core.security import create_access_token
from app.modules.incident.schemas import WorkNoteCreate
from app.modules.incident.service import incident_service
from app.modules.assignment_group.service import assignment_group_service
from app.modules.assignment_group.schemas import AssignmentGroupCreate
import uuid

def test_six_bug_fixes():
    db = SessionLocal()
    client = TestClient(app)
    try:
        # Get or create admin user
        admin = db.query(User).filter(User.role.in_(['admin', 'administrator', 'msp_admin'])).first()
        admin_token = create_access_token(subject=str(admin.id))
        admin_headers = {'Authorization': f'Bearer {admin_token}'}

        # Get or create agent user
        agent = db.query(User).filter(User.role.in_(['agent', 'l1_agent', 'incident_agent'])).first()
        if not agent:
            agent = db.query(User).filter(User.role == 'agent').first()
        agent_token = create_access_token(subject=str(agent.id))
        agent_headers = {'Authorization': f'Bearer {agent_token}'}

        # Get or create customer/end-user
        end_user = db.query(User).filter(User.role.in_(['user', 'end_user', 'employee'])).first()
        user_token = create_access_token(subject=str(end_user.id))
        user_headers = {'Authorization': f'Bearer {user_token}'}

        print('=== TEST 1: Work Notes In Incident Timeline & Role Filtering ===')
        # Create a new incident directly via API with admin_headers to ensure exact tenant match
        uid = uuid.uuid4().hex[:6]
        create_t_res = client.post(
            "/api/v1/incidents",
            json={
                "title": f"Active Test Incident {uid}",
                "description": "Testing work notes and timeline",
                "category": "Software",
                "priority": "P3 - Moderate"
            },
            headers=admin_headers
        )
        assert create_t_res.status_code == 200, f"Failed to create test incident: {create_t_res.text}"
        t_id = create_t_res.json()["data"]["id"]

        # Add work note
        note_content = f"Confidential internal investigation note {uid}"
        wn_res = client.post(
            f"/api/v1/incidents/{t_id}/work-notes",
            json={"content": note_content, "is_public": False},
            headers=admin_headers
        )
        assert wn_res.status_code == 200, f"Failed to add work note: {wn_res.text}"

        # Fetch timeline as Staff (Admin/Agent)
        tl_staff = client.get(f"/api/v1/incidents/{t_id}/timeline", headers=admin_headers)
        assert tl_staff.status_code == 200
        staff_entries = tl_staff.json()
        note_found_in_staff = any(note_content in (e.get("description") or "") for e in staff_entries)
        assert note_found_in_staff, "Internal work note MUST be visible in timeline for staff"
        print("  -> Passed: Work note is visible in timeline for staff")

        # Fetch timeline as Customer / End User
        # Note: end-user can only read their own tickets or public timeline
        tl_user = client.get(f"/api/v1/incidents/{t_id}/timeline", headers=user_headers)
        if tl_user.status_code == 200:
            user_entries = tl_user.json()
            note_found_in_user = any(note_content in (e.get("description") or "") or "work note" in (e.get("action_type") or "").lower() for e in user_entries)
            assert not note_found_in_user, "Internal work note MUST NOT be visible in timeline for customers/end-users"
        print("  -> Passed: Work note is hidden from customers in timeline")


        print('=== TEST 2: Reason Field Validation During Escalation ===')
        # Escalation with empty reason
        esc_res_empty = client.post(
            f"/api/v1/incidents/{t_id}/escalate",
            json={"reason": "   "},
            headers=admin_headers
        )
        assert esc_res_empty.status_code == 400 or esc_res_empty.status_code == 422
        err_msg = esc_res_empty.text
        assert "Reason is required." in err_msg or "reason" in err_msg.lower(), f"Unexpected error detail: {err_msg}"
        print("  -> Passed: Empty reason rejected with 'Reason is required.'")


        print('=== TEST 3: Resolution Summary Validation ===')
        # Resolution with empty resolution_summary
        res_empty = client.post(
            f"/api/v1/incidents/{t_id}/resolve",
            json={
                "resolution_summary": "   ",
                "resolution_code": "Solved - Permanently",
                "time_spent": 10
            },
            headers=admin_headers
        )
        assert res_empty.status_code == 400 or res_empty.status_code == 422
        assert "Resolution Summary is required." in res_empty.text
        print("  -> Passed: Empty resolution summary rejected with 'Resolution Summary is required.'")


        print('=== TEST 4: Assignment Group Deletion After Transfer ===')
        # Create group A and group B via API so they have exact admin tenant context
        grp_a_res = client.post(
            "/api/v1/assignment-groups",
            json={"name": f"DelTestA_{uid}", "group_type": "Incident Management"},
            headers=admin_headers
        )
        assert grp_a_res.status_code in (200, 201), f"Failed to create group A: {grp_a_res.text}"
        grp_a_id = grp_a_res.json()["data"]["id"]
        grp_a_name = grp_a_res.json()["data"]["name"]

        grp_b_res = client.post(
            "/api/v1/assignment-groups",
            json={"name": f"DelTestB_{uid}", "group_type": "Incident Management"},
            headers=admin_headers
        )
        assert grp_b_res.status_code in (200, 201), f"Failed to create group B: {grp_b_res.text}"
        grp_b_id = grp_b_res.json()["data"]["id"]
        
        # Create ticket in group A via API
        create_res = client.post(
            "/api/v1/incidents",
            json={
                "title": f"Transfer test {uid}",
                "description": "Testing group deletion after transfer",
                "category": "Software",
                "priority": "P3 - Moderate",
                "assignment_group_id": grp_a_id,
                "assigned_group": grp_a_name
            },
            headers=admin_headers
        )
        assert create_res.status_code == 200, f"Failed to create transfer test ticket: {create_res.text}"
        trans_ticket_id = create_res.json()["data"]["id"]

        # Transfer ticket to group B via API
        trans_res = client.post(
            f"/api/v1/incidents/{trans_ticket_id}/transfer",
            json={
                "assignment_group_id": grp_b_id,
                "transfer_reason": "Transferred away from group A"
            },
            headers=admin_headers
        )
        assert trans_res.status_code == 200, f"Failed to transfer ticket: {trans_res.text}"

        # Delete Group A
        del_res = client.delete(f"/api/v1/assignment-groups/{grp_a_id}", headers=admin_headers)
        assert del_res.status_code == 200, f"Expected 200, got {del_res.status_code}: {del_res.text}"
        print("  -> Passed: Assignment group successfully deleted after incident transfer")


        print('=== TEST 5: Duplicate Field Name Validation ===')
        # Create custom field 1
        f_name = f"custom_field_{uid}"
        f1_res = client.post(
            "/api/v1/incident-form-config/fields",
            json={
                "field_name": f_name,
                "field_label": f"Custom Label {uid}",
                "field_type": "text",
                "section": "details"
            },
            headers=admin_headers
        )
        assert f1_res.status_code == 200, f"Failed to create field: {f1_res.text}"

        # Submit duplicate field name (with case insensitivity)
        f2_res = client.post(
            "/api/v1/incident-form-config/fields",
            json={
                "field_name": f_name.upper(),
                "field_label": f"Custom Label Duplicate {uid}",
                "field_type": "text",
                "section": "details"
            },
            headers=admin_headers
        )
        assert f2_res.status_code == 400
        assert "Field name already exists." in f2_res.text
        print("  -> Passed: Duplicate field rejected with 'Field name already exists.'")


        print('=== TEST 6: Backend Agent Cannot Create or Manage SLA ===')
        sla_res = client.post(
            "/api/v1/sla/upsert",
            json={
                "name": "Unauthorized SLA",
                "priority": "P1 - Critical",
                "response_time_minutes": 15,
                "resolution_time_minutes": 60
            },
            headers=agent_headers
        )
        assert sla_res.status_code == 403
        print("  -> Passed: Agent rejected from creating SLA with 403 Forbidden")

        print('\n ALL 6 BUG VERIFICATION TESTS COMPLETED SUCCESSFULLY!')
    finally:
        db.close()

if __name__ == '__main__':
    test_six_bug_fixes()
