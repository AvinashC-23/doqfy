from rest_framework.permissions import SAFE_METHODS, BasePermission

from .models import Employee


def password_change_required(user):
    return Employee.objects.filter(user_id=user.pk, must_change_password=True).exists()


def is_manager(user):
    return user.is_authenticated and user.is_active and user.groups.filter(name="Managers").exists()


class EmployeeAccess(BasePermission):
    message = "You do not have permission to perform this action."

    def has_permission(self, request, view):
        if password_change_required(request.user):
            self.message = "Change your temporary password before accessing the workspace."
            return False
        return request.user.is_authenticated and (
            request.method in SAFE_METHODS or is_manager(request.user)
        )


class TaskAccess(BasePermission):
    message = "You do not have permission to perform this action."

    def has_permission(self, request, view):
        if password_change_required(request.user):
            self.message = "Change your temporary password before accessing the workspace."
            return False
        if not request.user.is_authenticated:
            return False
        return view.action not in ("create", "destroy") or is_manager(request.user)
