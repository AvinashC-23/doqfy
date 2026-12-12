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


class ManagedAccountTests(TestCase):
    def setUp(self):
        from django.contrib.auth.models import Group

        self.manager = User.objects.create_user("manager", password="manager-test-password")
        self.manager.groups.add(Group.objects.create(name="Managers"))
        self.client = APIClient()
        self.client.force_authenticate(self.manager)

    def create_employee(self):
        response = self.client.post(
            "/api/employees/",
            {
                "name": "New Colleague",
                "email": "colleague@example.test",
                "is_staff": True,
                "must_change_password": False,
            },
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response["Cache-Control"], "no-store")
        return response.json()

    def test_account_creation_password_change_and_token_revocation(self):
        person = self.create_employee()
        account = person["account"]
        user = User.objects.get(username=account["username"])
        self.assertTrue(user.check_password(account["temporary_password"]))
        self.assertNotEqual(user.password, account["temporary_password"])
        self.assertFalse(user.is_staff or user.is_superuser or user.groups.exists())
        self.assertTrue(Employee.objects.get(pk=person["id"]).must_change_password)
        listing = self.client.get("/api/employees/").json()["results"]
        self.assertNotIn("account", listing[0])
        self.assertNotIn("temporary_password", str(listing))
        client = APIClient()
        login = client.post(
            "/api/auth/login/",
            {"username": user.username, "password": account["temporary_password"]},
        )
        self.assertEqual(login.status_code, 200)
        old_refresh = login.cookies["doqfy_refresh"].value
        access = login.json()["access"]
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")
        self.assertTrue(client.get("/api/auth/me/").json()["must_change_password"])
        for path in ["/api/tasks/", "/api/tasks/summary/", "/api/employees/"]:
            self.assertEqual(client.get(path).status_code, 403)
        for current, password in [
            ("wrong", "My-new-private-password-42"),
            (account["temporary_password"], "short"),
            (account["temporary_password"], account["temporary_password"]),
        ]:
            self.assertEqual(
                client.post(
                    "/api/auth/change-password/",
                    {"current_password": current, "new_password": password},
                ).status_code,
                400,
            )
        new_password = "My-new-private-password-42"
        changed = client.post(
            "/api/auth/change-password/",
            {"current_password": account["temporary_password"], "new_password": new_password},
        )
        self.assertEqual(changed.status_code, 204)
        self.assertEqual(changed.cookies["doqfy_refresh"]["max-age"], 0)
        self.assertEqual(client.get("/api/tasks/").status_code, 401)
        client.cookies["doqfy_refresh"] = old_refresh
        self.assertEqual(client.post("/api/auth/refresh/", {}).status_code, 401)
        self.assertEqual(
            client.post(
                "/api/auth/login/",
                {"username": user.username, "password": account["temporary_password"]},
            ).status_code,
            401,
        )
        fresh = client.post(
            "/api/auth/login/", {"username": user.username, "password": new_password}
        )
        self.assertEqual(fresh.status_code, 200)
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {fresh.json()['access']}")
        self.assertFalse(client.get("/api/auth/me/").json()["must_change_password"])
        self.assertEqual(client.get("/api/tasks/").json()["results"], [])
        self.assertEqual(
            client.post(
                "/api/employees/", {"name": "Forbidden", "email": "forbidden@example.test"}
            ).status_code,
            403,
        )

    def test_existing_profile_provisioning_permissions_and_duplicate_protection(self):
        person = Employee.objects.create(name="Existing", email="existing@example.test")
        endpoint = f"/api/employees/{person.id}/account/"
        anonymous = APIClient()
        self.assertEqual(anonymous.post(endpoint, {}).status_code, 401)
        ordinary = User.objects.create_user("ordinary")
        anonymous.force_authenticate(ordinary)
        self.assertEqual(anonymous.post(endpoint, {}).status_code, 403)
        created = self.client.post(endpoint, {})
        self.assertEqual(created.status_code, 201)
        original_password = User.objects.get(username=created.json()["username"]).password
        self.assertEqual(self.client.post(endpoint, {}).status_code, 409)
        self.assertEqual(
            User.objects.get(username=created.json()["username"]).password, original_password
        )
        self.client.patch(f"/api/employees/{person.pk}/", {"email": "changed@example.test"})
        self.assertEqual(
            self.client.get(f"/api/employees/{person.pk}/").json()["login_username"],
            created.json()["username"],
        )

    def test_failed_account_creation_rolls_back_the_profile(self):
        from django.db import IntegrityError

        from tasks.views import EmployeeViewSet

        with patch.object(
            EmployeeViewSet, "provision_account", side_effect=IntegrityError("simulated failure")
        ):
            with self.assertRaises(IntegrityError):
                self.client.post(
                    "/api/employees/", {"name": "Rollback", "email": "rollback@example.test"}
                )
        self.assertFalse(Employee.objects.filter(email="rollback@example.test").exists())

    def test_deleting_profile_disables_login_but_protected_delete_preserves_it(self):
        from django.utils import timezone

        person = self.create_employee()
        user = User.objects.get(username=person["account"]["username"])
        task = Task.objects.create(
            title="Assigned work", assigned_to_id=person["id"], due_date=timezone.localdate()
        )
        endpoint = f"/api/employees/{person['id']}/"
        self.assertEqual(self.client.delete(endpoint).status_code, 409)
        user.refresh_from_db()
        self.assertTrue(user.is_active)
        task.delete()
        self.assertEqual(self.client.delete(endpoint).status_code, 204)
        user.refresh_from_db()
        self.assertFalse(user.is_active)
        self.assertEqual(
            APIClient()
            .post(
                "/api/auth/login/",
                {"username": user.username, "password": person["account"]["temporary_password"]},
            )
            .status_code,
            401,
        )
