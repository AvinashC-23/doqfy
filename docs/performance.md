# Performance evidence and reproduction

The fixture has 100,000 tasks and 1,000 employees, evenly assigned, with three priorities and three statuses. The workload mixes manager and employee identities, first/next pages, combined filters, selective title search, summary requests, and a separately reported two-character search. All requests include real JWT authentication and its user/group lookups.

Run only against a disposable database with a name ending in `_benchmark`. The command refuses a populated database. No demo records are overwritten.

```sh
# Export .env and activate the Python environment first.
docker compose exec -T db createdb -U doqfy doqfy_benchmark
POSTGRES_DB=doqfy_benchmark python backend/manage.py migrate
# Terminal 1:
cd backend
POSTGRES_DB=doqfy_benchmark gunicorn config.wsgi:application --bind 127.0.0.1:8001 --workers 2
# Terminal 2, repository root:
POSTGRES_DB=doqfy_benchmark python backend/manage.py benchmark --output docs/benchmark.json
```

Defaults are 20 clients, 30 seconds of warmup, and 60 measured seconds. Targets: list/filter/search/next-page p95 below 300 ms, summary below 500 ms, and no failed requests. Short search is functional and measured separately, without the selective-search target. The JSON report includes first requests, latency distributions, and `EXPLAIN (ANALYZE, BUFFERS)` samples.

After stopping the benchmark server, the test database may be removed explicitly with `docker compose exec -T db dropdb -U doqfy doqfy_benchmark`. Recreate it to repeat the fixture. Never substitute the demo database name.

## Measurement limits

The checked-in run uses an Apple M2 with 8 GiB RAM, PostgreSQL 15 in Docker Desktop (8 vCPUs, 4 GiB memory allocation), and two native Gunicorn workers. Each worker has at most one active synchronous request and one persistent application connection; the database default connection limit is 100. Client latency includes HTTP, authentication, ORM, serialization, and database work, but this run connects directly to Gunicorn and excludes Nginx/TLS/internet latency. The browser suite separately verifies the production gateway.

The fixture is uniform and synthetic. The first-request measurements are not guaranteed cold disk-cache measurements because fixture insertion and EXPLAIN warm the database. These results establish this workload on this machine, not production capacity or 10,000-user support. Do not compare them to a hosted environment without repeating the workload there.
