from datetime import timedelta

from django.contrib.auth.models import Group, User
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from tasks.models import Employee, Task


class TaskAPITests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.manager = User.objects.create_user("manager", password="test-password")
        cls.manager.groups.add(Group.objects.create(name="Managers"))
        cls.alice = User.objects.create_user("alice", password="test-password")
        cls.bob = User.objects.create_user("bob", password="test-password")
        cls.employee = Employee.objects.create(
            name="Alice", email="alice@example.test", user=cls.alice
        )
        cls.other = Employee.objects.create(name="Bob", email="bob@example.test", user=cls.bob)
        cls.task = Task.objects.create(
            title="Review contract", assigned_to=cls.employee, due_date=timezone.localdate()
        )
        cls.hidden = Task.objects.create(
            title="Private task", assigned_to=cls.other, due_date=timezone.localdate()
        )

    def setUp(self):
        self.client = APIClient()
        self.client.force_authenticate(self.manager)
        self.payload = {
            "title": "New task",
            "description": "Details",
            "assigned_to": self.employee.id,
            "priority": "High",
            "status": "Pending",
            "due_date": str(timezone.localdate()),
        }

    def test_create_and_business_rules(self):
        self.assertEqual(self.client.post("/api/tasks/", self.payload).status_code, 201)
        for changes in [
            {"title": "  "},
            {"assigned_to": None},
            {"due_date": str(timezone.localdate() - timedelta(days=1))},
            {"status": "Done"},
            {"priority": "Urgent"},
            {"title": "x" * 201},
            {"description": "x" * 5001},
        ]:
            with self.subTest(changes=changes):
                self.assertEqual(
                    self.client.post(
                        "/api/tasks/", self.payload | changes, format="json"
                    ).status_code,
                    400,
                )

    def test_employee_scope_and_mutations(self):
        self.client.force_authenticate(self.alice)
        result = self.client.get("/api/tasks/").json()
        self.assertEqual([r["id"] for r in result["results"]], [self.task.id])
        self.assertEqual(self.client.get(f"/api/tasks/{self.hidden.id}/").status_code, 404)
        self.assertEqual(
            self.client.patch(f"/api/tasks/{self.hidden.id}/", {"status": "Completed"}).status_code,
            404,
        )
        self.assertEqual(
            self.client.patch(
                f"/api/tasks/{self.task.id}/", {"assigned_to": self.other.id}
            ).status_code,
            400,
        )
        self.assertEqual(
            self.client.patch(f"/api/tasks/{self.task.id}/", {"status": "Completed"}).status_code,
            200,
        )
        self.assertEqual(self.client.post("/api/tasks/", self.payload).status_code, 403)
        self.assertEqual(self.client.delete(f"/api/tasks/{self.task.id}/").status_code, 403)
        self.assertEqual(
            self.client.get("/api/tasks/summary/").json(),
            {"total": 1, "pending": 0, "in_progress": 0, "completed": 1},
        )

    def test_overdue_edit_and_filter_intersection(self):
        yesterday = timezone.localdate() - timedelta(days=1)
        Task.objects.filter(pk=self.task.id).update(due_date=yesterday)
        self.assertEqual(
            self.client.patch(f"/api/tasks/{self.task.id}/", {"status": "Completed"}).status_code,
            200,
        )
        self.assertEqual(
            self.client.patch(
                f"/api/tasks/{self.task.id}/", {"due_date": str(yesterday - timedelta(days=1))}
            ).status_code,
            400,
        )
        rows = self.client.get(
            "/api/tasks/",
            {
                "search": "CONTRACT",
                "status": "Completed",
                "priority": "Medium",
                "assigned_to": self.employee.id,
            },
        ).json()["results"]
        self.assertEqual([r["id"] for r in rows], [self.task.id])
        self.assertEqual(self.client.get("/api/tasks/", {"status": "unknown"}).status_code, 400)

    def test_employee_delete_and_unique_email(self):
        self.assertEqual(self.client.delete(f"/api/employees/{self.employee.id}/").status_code, 409)
        self.assertEqual(
            self.client.post(
                "/api/employees/", {"name": "Duplicate", "email": "ALICE@example.test"}
            ).status_code,
            400,
        )
        new = self.client.post(
            "/api/employees/", {"name": "Charlie", "email": "charlie@example.test"}
        )
        self.assertEqual(new.status_code, 201)
        self.assertEqual(self.client.delete(f"/api/employees/{new.json()['id']}/").status_code, 204)

    def test_unauthenticated_and_unlinked_user(self):
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get("/api/tasks/").status_code, 401)
        self.client.force_authenticate(User.objects.create_user("unlinked"))
        self.assertEqual(self.client.get("/api/tasks/").json()["results"], [])
        self.assertEqual(self.client.get("/api/tasks/summary/").json()["total"], 0)

    def test_employee_crud_validation_and_scoped_lookup(self):
        for invalid in [{"name": " "}, {"name": "x" * 121}, {"email": "invalid"}]:
            payload = {"name": "New", "email": "new@example.test"} | invalid
            self.assertEqual(self.client.post("/api/employees/", payload).status_code, 400)
        response = self.client.put(
            f"/api/employees/{self.other.id}/", {"name": "Bob Updated", "email": "BOB@example.test"}
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["email"], "bob@example.test")
        self.client.force_authenticate(self.alice)
        self.assertEqual(
            [r["id"] for r in self.client.get("/api/employees/").json()["results"]],
            [self.employee.id],
        )
        self.assertEqual(self.client.get(f"/api/employees/{self.other.id}/").status_code, 404)
        for method in [self.client.put, self.client.patch, self.client.delete]:
            self.assertEqual(method(f"/api/employees/{self.employee.id}/").status_code, 403)
        self.assertEqual(
            self.client.get("/api/tasks/", {"assigned_to": self.other.id}).json()["results"], []
        )
        self.assertEqual(
            self.client.get("/api/tasks/", {"search": "Private"}).json()["results"], []
        )

    def test_summary_tracks_reassignment_and_deletion(self):
        self.client.patch(
            f"/api/tasks/{self.task.id}/", {"assigned_to": self.other.id, "status": "Completed"}
        )
        self.client.force_authenticate(self.alice)
        self.assertEqual(
            self.client.get("/api/tasks/summary/").json(),
            {"total": 0, "pending": 0, "in_progress": 0, "completed": 0},
        )
        self.client.force_authenticate(self.bob)
        self.assertEqual(
            self.client.get("/api/tasks/summary/").json(),
            {"total": 2, "pending": 1, "in_progress": 0, "completed": 1},
        )
        self.client.force_authenticate(self.manager)
        self.client.delete(f"/api/tasks/{self.task.id}/")
        self.assertEqual(self.client.get("/api/tasks/summary/").json()["total"], 1)
