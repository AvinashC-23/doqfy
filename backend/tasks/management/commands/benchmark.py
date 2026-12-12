"""Reproducible, opt-in workload against a disposable benchmark database."""

import json
import math
import platform
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from time import perf_counter
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from django.contrib.auth.models import Group, User
from django.core.management.base import BaseCommand, CommandError
from django.db import connection
from django.utils import timezone
from rest_framework_simplejwt.tokens import AccessToken

from tasks.models import Employee, Task


class Command(BaseCommand):
    help = "Seed and measure a disposable *_benchmark database; never use the demo database."

    def add_arguments(self, parser):
        parser.add_argument("--url", default="http://127.0.0.1:8001")
        parser.add_argument("--warmup", type=int, default=30)
        parser.add_argument("--seconds", type=int, default=60)
        parser.add_argument("--clients", type=int, default=20)
        parser.add_argument("--output", default="benchmark.json")

    def handle(self, *args, **options):
        if not connection.settings_dict["NAME"].endswith("_benchmark"):
            raise CommandError("Use a separate database whose name ends in _benchmark.")
        if Task.objects.exists() or Employee.objects.exists():
            raise CommandError(
                "Benchmark database must be empty; create a new disposable database."
            )
        manager = User.objects.create_user("benchmark-manager")
        manager.groups.add(Group.objects.get_or_create(name="Managers")[0])
        employee_user = User.objects.create_user("benchmark-employee")
        Employee.objects.bulk_create(
            [
                Employee(
                    name=f"Employee {i}",
                    email=f"employee-{i}@example.test",
                    user=employee_user if i == 0 else None,
                )
                for i in range(1000)
            ]
        )
        employees = list(Employee.objects.order_by("id"))
        today = timezone.localdate()
        for start in range(0, 100000, 2000):
            Task.objects.bulk_create(
                [
                    Task(
                        title=f"Review invoice {i:06d} for project {i % 100}",
                        description="Synthetic performance fixture.",
                        assigned_to=employees[i % 1000],
                        priority=["Low", "Medium", "High"][i % 3],
                        status=["Pending", "In Progress", "Completed"][(i // 7) % 3],
                        due_date=today,
                    )
                    for i in range(start, start + 2000)
                ]
            )
        with connection.cursor() as cursor:
            cursor.execute("ANALYZE tasks_task")
            cursor.execute("ANALYZE tasks_employee")
        plans = {
            "first_page": Task.objects.select_related("assigned_to")
            .order_by("-id")[:25]
            .explain(analyze=True, buffers=True),
            "search": Task.objects.filter(title__icontains="invoice 042")
            .order_by("-id")[:25]
            .explain(analyze=True, buffers=True),
            "assignee_status": Task.objects.filter(assigned_to=employees[0], status="Pending")
            .order_by("-id")[:25]
            .explain(analyze=True, buffers=True),
        }
        tokens = [str(AccessToken.for_user(user)) for user in [manager, employee_user]]
        paths = [
            ("list", "/api/tasks/"),
            ("filter", f"/api/tasks/?assigned_to={employees[0].pk}&status=Pending&priority=High"),
            ("search", "/api/tasks/?search=invoice%20042"),
            ("summary", "/api/tasks/summary/"),
            ("short_search", "/api/tasks/?search=in"),
        ]
        samples = defaultdict(list)
        errors = []
        cold = {}

        def request(path, token):
            started = perf_counter()
            try:
                with urlopen(
                    Request(options["url"] + path, headers={"Authorization": f"Bearer {token}"}),
                    timeout=15,
                ) as response:
                    payload = json.load(response)
                return (perf_counter() - started) * 1000, payload, None
            except (HTTPError, OSError) as exc:
                return (perf_counter() - started) * 1000, {}, str(exc)

        for label, path in paths:
            ms, _, error = request(path, tokens[0])
            cold[label] = {"ms": round(ms, 2), "error": error}

        def run_client(index, until, collect):
            count = index
            local = defaultdict(list)
            failures = []
            while perf_counter() < until:
                label, path = paths[count % len(paths)]
                elapsed, payload, error = request(path, tokens[index % 2])
                if collect:
                    local[label].append(elapsed)
                    if error:
                        failures.append(error)
                if label == "list" and payload.get("next"):
                    from urllib.parse import urlsplit

                    url = urlsplit(payload["next"])
                    elapsed, _, error = request(url.path + "?" + url.query, tokens[index % 2])
                    if collect:
                        local["next_page"].append(elapsed)
                        if error:
                            failures.append(error)
                count += 1
            return local, failures

        with ThreadPoolExecutor(max_workers=options["clients"]) as pool:
            for seconds, collect in [(options["warmup"], False), (options["seconds"], True)]:
                until = perf_counter() + seconds
                futures = [
                    pool.submit(run_client, i, until, collect) for i in range(options["clients"])
                ]
                for future in futures:
                    local, failures = future.result()
                    for label, values in local.items():
                        samples[label].extend(values)
                    errors.extend(failures)
        stats = {}
        for label, values in samples.items():
            values.sort()
            stats[label] = {
                "requests": len(values),
                "p50_ms": round(values[len(values) // 2], 2),
                "p95_ms": round(values[math.ceil(len(values) * 0.95) - 1], 2),
                "max_ms": round(values[-1], 2),
            }
        report = {
            "host": platform.platform(),
            "tasks": 100000,
            "employees": 1000,
            "clients": options["clients"],
            "warmup_seconds": options["warmup"],
            "measured_seconds": options["seconds"],
            "cold_requests": cold,
            "latency": stats,
            "errors": errors,
            "query_plans": plans,
        }
        with open(options["output"], "w") as stream:
            json.dump(report, stream, indent=2)
        self.stdout.write(json.dumps(stats, indent=2))
        if errors or any(c["error"] for c in cold.values()):
            raise CommandError("Benchmark encountered failed requests; inspect report.")
        if any(
            s["p95_ms"] >= (500 if name == "summary" else 300)
            for name, s in stats.items()
            if name != "short_search"
        ):
            raise CommandError("Performance target missed; inspect plans and repeat after repair.")
