from rest_framework.permissions import SAFE_METHODS, BasePermission


def is_manager(user):
    return user.is_authenticated and user.is_active and user.groups.filter(name="Managers").exists()


class EmployeeAccess(BasePermission):
    def has_permission(self, request, view):
        return request.user.is_authenticated and (
            request.method in SAFE_METHODS or is_manager(request.user)
        )


class TaskAccess(BasePermission):
    def has_permission(self, request, view):
        if not request.user.is_authenticated:
            return False
        return view.action not in ("create", "destroy") or is_manager(request.user)
