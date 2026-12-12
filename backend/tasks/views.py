import secrets
from functools import cached_property, wraps

from django.contrib.auth import get_user_model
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
from .serializers import (
    AccountCredentialsSerializer,
    EmployeeCreatedSerializer,
    EmployeeSerializer,
    SummarySerializer,
    TaskSerializer,
)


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
            if name == "auth_user_username_key":
                raise serializers.ValidationError(
                    {"detail": "This login name is already in use."}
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
        rows = Employee.objects.select_related("user")
        if self.action in ["update", "partial_update", "destroy", "account"]:
            rows = rows.select_for_update(no_key=True, of=("self",))
        return rows if is_manager(self.request.user) else rows.filter(user=self.request.user)

    @extend_schema(request=EmployeeSerializer, responses={201: EmployeeCreatedSerializer})
    @atomic_write
    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        employee = serializer.save()
        account = self.provision_account(employee)
        return Response(
            {**self.get_serializer(employee).data, "account": account},
            status=201,
            headers={"Cache-Control": "no-store"},
        )

    def provision_account(self, employee):
        username = f"employee-{employee.pk}"
        if get_user_model().objects.filter(username=username).exists():
            raise serializers.ValidationError(
                {
                    "detail": "This login name is already in use. Ask an administrator to resolve the conflict."
                }
            )
        password = secrets.token_urlsafe(18)
        employee.user = get_user_model().objects.create_user(
            username=username,
            email=employee.email,
            first_name=employee.name,
            password=password,
        )
        employee.must_change_password = True
        employee.save(update_fields=["user", "must_change_password"])
        return {"username": username, "temporary_password": password}

    @extend_schema(request=None, responses={201: AccountCredentialsSerializer})
    @action(detail=True, methods=["post"])
    @atomic_write
    def account(self, request, *args, **kwargs):
        employee = self.get_object()
        if employee.user_id:
            return Response({"detail": "This employee already has a login account."}, status=409)
        return Response(
            self.provision_account(employee), status=201, headers={"Cache-Control": "no-store"}
        )

    @atomic_write
    def update(self, request, *args, **kwargs):
        return super().update(request, *args, **kwargs)

    @atomic_write
    def destroy(self, request, *args, **kwargs):
        employee = self.get_object()
        user = employee.user
        self.perform_destroy(employee)
        if user and not (user.is_staff or user.is_superuser or is_manager(user)):
            get_user_model().objects.filter(pk=user.pk).update(is_active=False)
        return Response(status=204)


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
