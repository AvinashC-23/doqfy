from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier, Event
from time import monotonic, sleep
from unittest.mock import patch
from urllib.parse import urlsplit

from django.contrib.auth.models import Group, User
from django.db import IntegrityError, close_old_connections, connection, transaction
from django.test import TestCase, TransactionTestCase
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from tasks.models import Employee, Task
from tasks.serializers import EmployeeSerializer, TaskSerializer


class DatabaseTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.manager = User.objects.create_user("manager")
        cls.manager.groups.add(Group.objects.create(name="Managers"))
        cls.employee = Employee.objects.create(name="Alice", email="alice@example.test")
        Task.objects.bulk_create(
            [
                Task(title=f"Task {i}", assigned_to=cls.employee, due_date=timezone.localdate())
                for i in range(105)
            ]
        )

    def setUp(self):
        self.client = APIClient()
        self.client.force_authenticate(self.manager)

    def test_pagination_stays_stable_when_new_tasks_arrive(self):
        response = self.client.get("/api/tasks/", {"page_size": 25}).json()
        ids = [r["id"] for r in response["results"]]
        self.assertEqual(len(ids), 25)
        Task.objects.create(
            title="New arrival", assigned_to=self.employee, due_date=timezone.localdate()
        )
        while response["next"]:
            url = urlsplit(response["next"])
            response = self.client.get(url.path + "?" + url.query).json()
            ids.extend(r["id"] for r in response["results"])
        self.assertEqual(len(ids), 105)
        self.assertEqual(len(ids), len(set(ids)))
        self.assertEqual(
            len(self.client.get("/api/tasks/", {"page_size": 9999}).json()["results"]), 100
        )
        self.assertEqual(self.client.get("/api/tasks/", {"cursor": "broken"}).status_code, 404)

    def test_query_cost_is_bounded_and_summary_is_an_aggregate(self):
        with CaptureQueriesContext(connection) as small:
            self.client.get("/api/tasks/", {"page_size": 1})
        with CaptureQueriesContext(connection) as large:
            self.client.get("/api/tasks/", {"page_size": 100})
        self.assertEqual(len(small), len(large))
        self.assertLessEqual(len(large), 4)
        with CaptureQueriesContext(connection) as queries:
            result = self.client.get("/api/tasks/summary/")
        self.assertEqual(result.json()["total"], 105)
        aggregates = [q["sql"] for q in queries if "COUNT(" in q["sql"]]
        self.assertEqual(len(aggregates), 1)
        self.assertIn("FILTER", aggregates[0])

    def test_database_constraints_cannot_be_bypassed(self):
        for data in [
            {"assigned_to_id": None},
            {"status": "Done"},
            {"priority": "Urgent"},
            {"title": " "},
        ]:
            with self.subTest(data=data), self.assertRaises(IntegrityError), transaction.atomic():
                Task.objects.filter(pk=Task.objects.first().pk).update(**data)
        with self.assertRaises(IntegrityError), transaction.atomic():
            Employee.objects.bulk_create([Employee(name="Duplicate", email="ALICE@example.test")])

    def test_put_requires_complete_payload_and_invalid_ids_fail_cleanly(self):
        task = Task.objects.first()
        self.assertEqual(
            self.client.put(f"/api/tasks/{task.id}/", {"title": "Only title"}).status_code, 400
        )
        payload = {
            "title": "Changed",
            "description": "",
            "assigned_to": self.employee.id,
            "priority": "Low",
            "status": "Completed",
            "due_date": str(timezone.localdate() + timedelta(days=1)),
        }
        self.assertEqual(self.client.put(f"/api/tasks/{task.id}/", payload).status_code, 200)
        self.assertEqual(self.client.get("/api/tasks/not-an-id/").status_code, 404)
        self.assertEqual(
            self.client.get("/api/tasks/", {"assigned_to": "nonsense"}).status_code, 400
        )
        self.assertEqual(self.client.delete(f"/api/tasks/{task.id}/").status_code, 204)
        self.assertEqual(self.client.get(f"/api/tasks/{task.id}/").status_code, 404)


class ConcurrentWriteTests(TransactionTestCase):
    """Use real PostgreSQL connections: SQLite cannot prove row-lock behavior."""

    def setUp(self):
        self.manager = User.objects.create_user("manager")
        self.manager.groups.add(Group.objects.create(name="Managers"))
        self.alice = User.objects.create_user("alice")
        self.employee = Employee.objects.create(
            name="Alice", email="alice@example.test", user=self.alice
        )
        self.other = Employee.objects.create(name="Bob", email="bob@example.test")
        self.task = Task.objects.create(
            title="Original", assigned_to=self.employee, due_date=timezone.localdate()
        )

    def update_as(self, user, payload, started, endpoint=None):
        close_old_connections()
        try:
            client = APIClient()
            client.force_authenticate(user)
            with connection.cursor() as cursor:
                cursor.execute("SET application_name = 'doqfy-race-test'")
            started.set()
            return client.patch(
                endpoint or f"/api/tasks/{self.task.id}/", payload, format="json"
            ).status_code
        finally:
            connection.close()

    def wait_for_lock(self):
        deadline = monotonic() + 5
        while monotonic() < deadline:
            with connection.cursor() as cursor:
                cursor.execute(
                    "SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE application_name = 'doqfy-race-test' AND wait_event_type = 'Lock')"
                )
                if cursor.fetchone()[0]:
                    return
            sleep(0.01)
        self.fail("Concurrent request did not reach the PostgreSQL lock")

    def test_employee_write_waits_and_rechecks_assignment(self):
        started = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                task = Task.objects.select_for_update().get(pk=self.task.pk)
                task.assigned_to = self.other
                task.save()
                future = pool.submit(self.update_as, self.alice, {"title": "Stale write"}, started)
                self.assertTrue(started.wait(5))
                self.wait_for_lock()
                # The open transaction owns the row. The waiting UPDATE must see its committed assignment.
            self.assertEqual(future.result(timeout=10), 404)
        self.task.refresh_from_db()
        self.assertEqual(self.task.title, "Original")
        self.assertEqual(self.task.assigned_to_id, self.other.id)

    def test_disjoint_patches_preserve_committed_fields(self):
        started = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                task = Task.objects.select_for_update().get(pk=self.task.pk)
                task.description = "Committed context"
                task.save()
                future = pool.submit(self.update_as, self.manager, {"status": "Completed"}, started)
                self.assertTrue(started.wait(5))
                self.wait_for_lock()
            self.assertEqual(future.result(timeout=10), 200)
        self.task.refresh_from_db()
        self.assertEqual(self.task.description, "Committed context")
        self.assertEqual(self.task.status, "Completed")

    def test_deleted_task_cannot_be_restored_by_a_waiting_update(self):
        started = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                Task.objects.select_for_update().get(pk=self.task.pk).delete()
                future = pool.submit(
                    self.update_as, self.manager, {"title": "Resurrected"}, started
                )
                self.assertTrue(started.wait(5))
                self.wait_for_lock()
            self.assertEqual(future.result(timeout=10), 404)
        self.assertFalse(Task.objects.filter(pk=self.task.pk).exists())

    def test_employee_commit_then_manager_reassignment_preserves_update(self):
        started = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                task = Task.objects.select_for_update().get(pk=self.task.pk)
                task.status = "Completed"
                task.save()
                future = pool.submit(
                    self.update_as, self.manager, {"assigned_to": self.other.pk}, started
                )
                self.assertTrue(started.wait(5))
                self.wait_for_lock()
            self.assertEqual(future.result(timeout=10), 200)
        self.task.refresh_from_db()
        self.assertEqual(self.task.assigned_to_id, self.other.pk)
        self.assertEqual(self.task.status, "Completed")

    def post_in_thread(self, endpoint, payload):
        close_old_connections()
        try:
            client = APIClient()
            client.force_authenticate(self.manager)
            return client.post(endpoint, payload, format="json").status_code
        finally:
            connection.close()

    def test_employee_deleted_after_task_validation_returns_field_error(self):
        validated, proceed = Event(), Event()
        original = TaskSerializer.create

        def delayed(serializer, data):
            validated.set()
            if not proceed.wait(5):
                raise RuntimeError("Test synchronization timed out")
            return original(serializer, data)

        with (
            patch.object(TaskSerializer, "create", delayed),
            ThreadPoolExecutor(max_workers=1) as pool,
        ):
            future = pool.submit(
                self.post_in_thread,
                "/api/tasks/",
                {
                    "title": "Racing assignment",
                    "assigned_to": self.other.pk,
                    "due_date": str(timezone.localdate()),
                },
            )
            try:
                self.assertTrue(validated.wait(5))
                client = APIClient()
                client.force_authenticate(self.manager)
                self.assertEqual(client.delete(f"/api/employees/{self.other.pk}/").status_code, 204)
            finally:
                proceed.set()
            self.assertEqual(future.result(timeout=10), 400)

    def test_concurrent_duplicate_emails_return_201_and_400(self):
        barrier = Barrier(2)
        original = EmployeeSerializer.create

        def together(serializer, data):
            barrier.wait(timeout=5)
            return original(serializer, data)

        with (
            patch.object(EmployeeSerializer, "create", together),
            ThreadPoolExecutor(max_workers=2) as pool,
        ):
            futures = [
                pool.submit(self.post_in_thread, "/api/employees/", {"name": "New", "email": email})
                for email in ["new@example.test", "NEW@example.test"]
            ]
            self.assertEqual(sorted(f.result(timeout=10) for f in futures), [201, 400])

    def test_assignment_committed_after_delete_collection_blocks_employee_delete(self):
        from django.db.models.deletion import Collector

        collected, proceed = Event(), Event()
        original = Collector.delete

        def delayed(collector):
            if Employee in collector.data:
                collected.set()
                if not proceed.wait(5):
                    raise RuntimeError("Test synchronization timed out")
            return original(collector)

        def delete_employee():
            close_old_connections()
            try:
                client = APIClient()
                client.force_authenticate(self.manager)
                return client.delete(f"/api/employees/{self.other.pk}/").status_code
            finally:
                connection.close()

        with patch.object(Collector, "delete", delayed), ThreadPoolExecutor(max_workers=1) as pool:
            future = pool.submit(delete_employee)
            try:
                self.assertTrue(collected.wait(5))
                client = APIClient()
                client.force_authenticate(self.manager)
                response = client.post(
                    "/api/tasks/",
                    {
                        "title": "Committed assignment",
                        "assigned_to": self.other.pk,
                        "due_date": str(timezone.localdate()),
                    },
                    format="json",
                )
                self.assertEqual(response.status_code, 201)
            finally:
                proceed.set()
            self.assertEqual(future.result(timeout=10), 409)
        self.assertTrue(Employee.objects.filter(pk=self.other.pk).exists())

    def test_deleted_employee_cannot_be_restored_by_waiting_update(self):
        employee_id = self.other.pk
        started = Event()
        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                Employee.objects.select_for_update().get(pk=employee_id).delete()
                future = pool.submit(
                    self.update_as,
                    self.manager,
                    {"name": "Resurrected"},
                    started,
                    f"/api/employees/{employee_id}/",
                )
                self.assertTrue(started.wait(5))
                self.wait_for_lock()
            self.assertEqual(future.result(timeout=10), 404)
        self.assertFalse(Employee.objects.filter(pk=employee_id).exists())

    def test_concurrent_account_provisioning_creates_only_one_login(self):
        from tasks.views import EmployeeViewSet

        entered, proceed = Event(), Event()
        original = EmployeeViewSet.provision_account

        def delayed(view, employee):
            entered.set()
            if not proceed.wait(5):
                raise RuntimeError("Test synchronization timed out")
            return original(view, employee)

        def competing_post():
            close_old_connections()
            try:
                with connection.cursor() as cursor:
                    cursor.execute("SET application_name = 'doqfy-race-test'")
                client = APIClient()
                client.force_authenticate(self.manager)
                return client.post(f"/api/employees/{self.other.pk}/account/").status_code
            finally:
                connection.close()

        with (
            patch.object(EmployeeViewSet, "provision_account", delayed),
            ThreadPoolExecutor(max_workers=2) as pool,
        ):
            first = pool.submit(self.post_in_thread, f"/api/employees/{self.other.pk}/account/", {})
            try:
                self.assertTrue(entered.wait(5))
                second = pool.submit(competing_post)
                self.wait_for_lock()
            finally:
                proceed.set()
            self.assertEqual(first.result(timeout=10), 201)
            self.assertEqual(second.result(timeout=10), 409)
        self.other.refresh_from_db()
        self.assertTrue(self.other.must_change_password)
        self.assertEqual(User.objects.filter(username=f"employee-{self.other.pk}").count(), 1)
