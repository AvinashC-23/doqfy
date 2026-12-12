from django.utils import timezone
from rest_framework import serializers

from .models import Employee, Task
from .permissions import is_manager


class EmployeeSerializer(serializers.ModelSerializer):
    login_username = serializers.CharField(source="user.username", read_only=True, default=None)

    class Meta:
        model = Employee
        fields = ["id", "name", "email", "login_username"]
        read_only_fields = ["id"]

    def validate_email(self, value):
        value = value.strip().lower()
        others = Employee.objects.filter(email__iexact=value)
        if self.instance:
            others = others.exclude(pk=self.instance.pk)
        if others.exists():
            raise serializers.ValidationError("An employee with this email already exists.")
        return value


class AccountCredentialsSerializer(serializers.Serializer):
    username = serializers.CharField(read_only=True)
    temporary_password = serializers.CharField(read_only=True)


class EmployeeCreatedSerializer(EmployeeSerializer):
    account = AccountCredentialsSerializer(read_only=True)

    class Meta(EmployeeSerializer.Meta):
        fields = [*EmployeeSerializer.Meta.fields, "account"]


class TaskSerializer(serializers.ModelSerializer):
    assigned_to_name = serializers.CharField(source="assigned_to.name", read_only=True)
    description = serializers.CharField(required=False, allow_blank=True, max_length=5000)

    class Meta:
        model = Task
        fields = [
            "id",
            "title",
            "description",
            "assigned_to",
            "assigned_to_name",
            "priority",
            "status",
            "due_date",
            "created_at",
        ]
        read_only_fields = ["id", "created_at"]

    def validate_due_date(self, value):
        unchanged = self.instance is not None and self.instance.due_date == value
        if value < timezone.localdate() and not unchanged:
            raise serializers.ValidationError("Due date cannot be in the past.")
        return value

    def validate(self, attrs):
        if (
            self.instance
            and "assigned_to" in attrs
            and attrs["assigned_to"].pk != self.instance.assigned_to_id
        ):
            if not is_manager(self.context["request"].user):
                raise serializers.ValidationError(
                    {"assigned_to": "Only a manager can reassign a task."}
                )
        if self.instance and not self.partial:
            required = {"title", "description", "assigned_to", "priority", "status", "due_date"}
            missing = required - set(attrs)
            if missing:
                raise serializers.ValidationError(
                    {key: "This field is required for a full update." for key in sorted(missing)}
                )
        return attrs


class SummarySerializer(serializers.Serializer):
    total = serializers.IntegerField()
    pending = serializers.IntegerField()
    in_progress = serializers.IntegerField()
    completed = serializers.IntegerField()
