import os
from io import StringIO
from unittest.mock import patch

from django.contrib import admin
from django.contrib.auth.models import User
from django.core.management import call_command
from django.test import TestCase
from rest_framework.test import APIClient

from tasks.models import Employee, Task


class ProvisioningTests(TestCase):
    def test_reseeding_preserves_passwords_and_existing_task_edits(self):
        with patch.dict(os.environ, DOQFY_DEMO_PASSWORD="initial-demo-password"):
            call_command("seed_demo", stdout=StringIO())
        task = Task.objects.get(title="Review vendor agreement")
        task.description = "Preserve this user edit"
        task.save()
        with patch.dict(os.environ, DOQFY_DEMO_PASSWORD="different-demo-password"):
            call_command("seed_demo", stdout=StringIO())
        self.assertEqual(User.objects.count(), 3)
        self.assertEqual(Employee.objects.count(), 2)
        self.assertEqual(Task.objects.count(), 6)
        self.assertTrue(User.objects.get(username="alice").check_password("initial-demo-password"))
        task.refresh_from_db()
        self.assertEqual(task.description, "Preserve this user edit")
        self.assertFalse(User.objects.get(username="manager").is_staff)

    def test_administratively_linked_user_can_sign_in_without_task_admin_bypass(self):
        self.assertTrue(admin.site.is_registered(Employee))
        self.assertFalse(admin.site.is_registered(Task))
        user = User.objects.create_user("new-employee", password="provisioned-password")
        person = Employee.objects.create(name="New Employee", email="new@example.test", user=user)
        client = APIClient()
        login = client.post(
            "/api/auth/login/", {"username": user.username, "password": "provisioned-password"}
        )
        self.assertEqual(login.status_code, 200)
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {login.json()['access']}")
        self.assertEqual(client.get("/api/auth/me/").json()["employee_id"], person.pk)
        self.assertEqual(client.get("/api/employees/").json()["results"][0]["id"], person.pk)
