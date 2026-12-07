"""
Compatibility shim for GroupMember model.
The canonical definition lives in app.models.assignment_group.
"""
from app.models.assignment_group import GroupMember

__all__ = ["GroupMember"]
