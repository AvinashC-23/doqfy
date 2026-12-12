from django_filters import rest_framework as filters

from .models import Task


class TaskFilter(filters.FilterSet):
    search = filters.CharFilter(field_name="title", lookup_expr="icontains")

    class Meta:
        model = Task
        fields = ["status", "priority", "assigned_to", "search"]
