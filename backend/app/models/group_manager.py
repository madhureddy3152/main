"""
Compatibility shim for GroupManager model.
The canonical definition lives in app.models.assignment_group.
"""
from app.models.assignment_group import GroupManager

__all__ = ["GroupManager"]
