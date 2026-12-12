from rest_framework import serializers


class AccessSerializer(serializers.Serializer):
    access = serializers.CharField()


class SessionSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    name = serializers.CharField()
    role = serializers.ChoiceField(choices=["manager", "employee", "unassigned"])
    employee_id = serializers.IntegerField(allow_null=True)
    today = serializers.DateField()
