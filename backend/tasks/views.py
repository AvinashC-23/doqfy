from functools import cached_property, wraps

from django.db import IntegrityError, transaction
from django.db.models import Count, Q
from django.db.models.deletion import ProtectedError
from django_filters.rest_framework import DjangoFilterBackend
from drf_spectacular.utils import extend_schema
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import APIException
from rest_framework.filters import SearchFilter
from rest_framework.response import Response

from .filters import TaskFilter
from .models import Employee, Task
from .permissions import EmployeeAccess, TaskAccess, is_manager
from .serializers import EmployeeSerializer, SummarySerializer, TaskSerializer


class AssignmentConflict(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = "Reassign this employee’s tasks before deleting the employee."


def atomic_write(method):
    @wraps(method)
    def wrapped(*args, **kwargs):
        try:
            with transaction.atomic():
                return method(*args, **kwargs)
        except ProtectedError as exc:
            raise AssignmentConflict() from exc
        except IntegrityError as exc:
            name = getattr(getattr(exc.__cause__, "diag", None), "constraint_name", "") or ""
            if name == "employee_email_ci_unique":
                raise serializers.ValidationError(
                    {"email": "An employee with this email already exists."}
                ) from exc
            if "assigned_to_id" in name:
                if args[0].action == "destroy":
                    raise AssignmentConflict() from exc
                raise serializers.ValidationError(
                    {"assigned_to": "This employee is no longer available."}
                ) from exc
            raise

    return wrapped


class EmployeeViewSet(viewsets.ModelViewSet):
    serializer_class = EmployeeSerializer
    permission_classes = [EmployeeAccess]
    filter_backends = [SearchFilter]
    search_fields = ["name", "email"]
    http_method_names = ["get", "post", "put", "patch", "delete", "head", "options"]

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Employee.objects.none()
        rows = Employee.objects.all()
        if self.action in ["update", "partial_update", "destroy"]:
            rows = rows.select_for_update(no_key=True)
        return rows if is_manager(self.request.user) else rows.filter(user=self.request.user)

    @atomic_write
    def create(self, request, *args, **kwargs):
        return super().create(request, *args, **kwargs)

    @atomic_write
    def update(self, request, *args, **kwargs):
        return super().update(request, *args, **kwargs)

    @atomic_write
    def destroy(self, request, *args, **kwargs):
        return super().destroy(request, *args, **kwargs)


class TaskViewSet(viewsets.ModelViewSet):
    serializer_class = TaskSerializer
    permission_classes = [TaskAccess]
    filter_backends = [DjangoFilterBackend]
    filterset_class = TaskFilter
    http_method_names = ["get", "post", "put", "patch", "delete", "head", "options"]

    @cached_property
    def manager(self):
        return is_manager(self.request.user)

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Task.objects.none()
        rows = Task.objects.select_related("assigned_to")
        if not self.manager:
            rows = rows.filter(assigned_to__user=self.request.user)
        if self.action in ["update", "partial_update", "destroy"]:
            rows = rows.select_for_update(of=("self",))
        return rows

    @atomic_write
    def create(self, request, *args, **kwargs):
        return super().create(request, *args, **kwargs)

    @atomic_write
    def update(self, request, *args, **kwargs):
        return super().update(request, *args, **kwargs)

    @atomic_write
    def destroy(self, request, *args, **kwargs):
        return super().destroy(request, *args, **kwargs)

    @extend_schema(responses=SummarySerializer)
    @action(detail=False, methods=["get"], filter_backends=[], pagination_class=None)
    def summary(self, request):
        return Response(
            self.get_queryset().aggregate(
                total=Count("id"),
                pending=Count("id", filter=Q(status=Task.Status.PENDING)),
                in_progress=Count("id", filter=Q(status=Task.Status.IN_PROGRESS)),
                completed=Count("id", filter=Q(status=Task.Status.COMPLETED)),
            )
        )
