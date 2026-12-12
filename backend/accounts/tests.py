from datetime import timedelta

from django.contrib.auth.models import Group, User
from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken, RefreshToken

from tasks.models import Employee


class AuthenticationTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.user = User.objects.create_user("alice", password="test-password")
        cls.employee = Employee.objects.create(
            name="Alice", email="alice@example.test", user=cls.user
        )

    def setUp(self):
        cache.clear()
        self.client = APIClient(enforce_csrf_checks=True)

    def csrf(self):
        response = self.client.get("/api/auth/csrf/")
        self.assertEqual(response.status_code, 204)
        return {"HTTP_X_XSRF_TOKEN": response.cookies["XSRF-TOKEN"].value}

    def login(self):
        return self.client.post(
            "/api/auth/login/", {"username": "alice", "password": "test-password"}, **self.csrf()
        )

    def test_csrf_required_on_every_cookie_mutation(self):
        for endpoint in ["login", "refresh", "logout"]:
            self.assertEqual(self.client.post(f"/api/auth/{endpoint}/", {}).status_code, 403)
        self.assertEqual(
            self.client.post(
                "/api/auth/login/", {"username": "alice", "password": "wrong"}, **self.csrf()
            ).status_code,
            401,
        )

    def test_login_cookie_refresh_logout_and_replay(self):
        response = self.login()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(set(response.json()), {"access"})
        cookie = response.cookies["doqfy_refresh"]
        self.assertTrue(cookie["httponly"])
        self.assertEqual(cookie["path"], "/api/auth/")
        self.assertEqual(cookie["samesite"], "Lax")
        self.assertEqual(cookie["max-age"], 28800)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {response.json()['access']}")
        session = self.client.get("/api/auth/me/")
        self.assertEqual(session.json()["employee_id"], self.employee.id)
        self.assertEqual(session["Cache-Control"], "no-store")
        self.assertEqual(self.client.post("/api/auth/refresh/", {}, **self.csrf()).status_code, 200)
        self.assertEqual(self.client.post("/api/auth/logout/", {}, **self.csrf()).status_code, 204)
        self.client.cookies["doqfy_refresh"] = cookie.value
        self.assertEqual(self.client.post("/api/auth/refresh/", {}, **self.csrf()).status_code, 401)
        self.assertEqual(self.client.post("/api/auth/logout/", {}, **self.csrf()).status_code, 204)

    def test_expired_access_refresh_and_inactive_accounts(self):
        access = AccessToken.for_user(self.user)
        access.set_exp(lifetime=timedelta(seconds=-1))
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")
        self.assertEqual(self.client.get("/api/tasks/").status_code, 401)
        refresh = RefreshToken.for_user(self.user)
        refresh.set_exp(lifetime=timedelta(seconds=-1))
        self.client.cookies["doqfy_refresh"] = str(refresh)
        self.assertEqual(self.client.post("/api/auth/refresh/", {}, **self.csrf()).status_code, 401)
        refresh = RefreshToken.for_user(self.user)
        User.objects.filter(pk=self.user.pk).update(is_active=False)
        self.client.cookies["doqfy_refresh"] = str(refresh)
        self.assertEqual(self.client.post("/api/auth/refresh/", {}, **self.csrf()).status_code, 401)
        self.assertEqual(self.login().status_code, 401)

    def test_staff_is_not_manager_and_role_changes_are_immediate(self):
        self.user.is_staff = True
        self.user.save()
        self.client.force_authenticate(self.user)
        self.assertEqual(self.client.get("/api/auth/me/").json()["role"], "employee")
        self.assertEqual(
            self.client.post(
                "/api/employees/", {"name": "New", "email": "new@example.test"}
            ).status_code,
            403,
        )
        self.user.groups.add(Group.objects.create(name="Managers"))
        self.assertEqual(self.client.get("/api/auth/me/").json()["role"], "manager")

    @override_settings(LOCAL_HTTP=False, SECURE_SSL_REDIRECT=False)
    def test_production_refresh_cookie_is_secure(self):
        self.assertTrue(self.login().cookies["doqfy_refresh"]["secure"])
