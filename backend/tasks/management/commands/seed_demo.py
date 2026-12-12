import os
from datetime import timedelta

from django.contrib.auth.models import Group, User
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from tasks.models import Employee, Task


class Command(BaseCommand):
    help = (
        "Create synthetic demo accounts/tasks without overwriting existing accounts or passwords."
    )

    @transaction.atomic
    def handle(self, *args, **options):
        password = os.getenv("DOQFY_DEMO_PASSWORD")
        if not password or len(password) < 12:
            raise CommandError(
                "Set DOQFY_DEMO_PASSWORD to a unique demo password of at least 12 characters."
            )
        group, _ = Group.objects.get_or_create(name="Managers")
        people = [
            ("manager", "Morgan", "Reed"),
            ("alice", "Alice", "Chen"),
            ("bob", "Bob", "Patel"),
        ]
        for username, first, last in people:
            user, created = User.objects.get_or_create(
                username=username, defaults={"first_name": first, "last_name": last}
            )
            if created:
                user.set_password(password)
                user.save()
                if username == "manager":
                    user.groups.add(group)
            if username != "manager":
                Employee.objects.get_or_create(
                    user=user,
                    defaults={"name": f"{first} {last}", "email": f"{username}@example.test"},
                )
        for i, (title, priority, state, days) in enumerate(
            [
                ("Review vendor agreement", "High", "In Progress", 1),
                ("Prepare onboarding checklist", "Medium", "Pending", 3),
                ("Confirm document signatures", "High", "Pending", 0),
                ("Publish team handover", "Low", "Completed", -2),
                ("Validate payment schedule", "Medium", "Pending", 5),
                ("Archive approved agreements", "Low", "Completed", -1),
            ]
        ):
            employee = Employee.objects.get(user__username="alice" if i % 2 == 0 else "bob")
            Task.objects.get_or_create(
                title=title,
                assigned_to=employee,
                defaults={
                    "description": "Synthetic demonstration task. Review the details and update progress.",
                    "priority": priority,
                    "status": state,
                    "due_date": timezone.localdate() + timedelta(days=days),
                },
            )
        self.stdout.write(
            self.style.SUCCESS(
                "Demo ready: manager, alice, bob. Existing passwords were preserved."
            )
        )
