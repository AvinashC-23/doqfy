# Doqfy workspace

A task-management workspace built with Django REST Framework, Angular, and PostgreSQL. Managers manage employees and all tasks. Employees see and update their own assignments. The application includes a dashboard, combined filters, title search, cursor pagination, JWT sessions, and responsive Angular Material forms.

![Manager workspace](docs/screenshots/dashboard-desktop.png)

## Run with Docker

Requires Docker Engine with Compose v2. Ports 8080 and 55432 must be available. Allow several GB for initial image builds.

```sh
git clone https://github.com/AvinashC-23/doqfy.git
cd doqfy
git switch feat/task-management
cp .env.example .env
```

Set a random `DJANGO_SECRET_KEY` of at least 50 characters and a unique `POSTGRES_PASSWORD` in `.env`. For example, generate values with `python3 -c 'import secrets; print(secrets.token_urlsafe(50))'`. Never commit `.env`.

```sh
docker compose up -d --build --wait
export DOQFY_DEMO_PASSWORD='choose-a-unique-demo-password'
docker compose exec -T -e DOQFY_DEMO_PASSWORD backend python manage.py seed_demo
```

Open **http://localhost:8080**. Sign in as `manager`, `alice`, or `bob`, using the password you chose. Seeding creates synthetic records and preserves existing passwords and data. Startup applies migrations and collects admin static files before starting Gunicorn.

```sh
docker compose ps
docker compose logs --tail 100 backend
docker compose stop
docker compose start
```

Stopping or recreating containers preserves the named database volume. To reset only this project **and permanently delete its database**, run `docker compose down --volumes`, then repeat startup and seeding. This is a deliberate reset, not a troubleshooting default.

## Local development

Use **Python 3.12**, **Node 26**, and PostgreSQL 15. Frameworks are project dependencies; no global Angular CLI is needed.

```sh
docker compose up -d --wait db
python3.12 -m venv .venv
. .venv/bin/activate
pip install -r backend/requirements-dev.txt
set -a
. ./.env
set +a
python backend/manage.py migrate
python backend/manage.py seed_demo  # DOQFY_DEMO_PASSWORD must be exported
python backend/manage.py runserver 127.0.0.1:8000
```

In another terminal:

```sh
cd frontend
npm ci
npm start
```

Open http://localhost:4200. The development proxy forwards `/api/`, `/admin/`, and `/django-static/` to port 8000. Use the Docker URL to verify collected admin assets; the native development server is intended for application development.

## Verify

With `.env` exported and PostgreSQL running:

```sh
ruff check backend
ruff format --check backend
pip check
python backend/manage.py check
DJANGO_LOCAL_HTTP=false python backend/manage.py check --deploy --fail-level WARNING
python backend/manage.py makemigrations --check --dry-run
python backend/manage.py test accounts tasks --noinput
python backend/manage.py spectacular --file /tmp/doqfy-openapi.yaml --validate --fail-on-warn
diff docs/openapi.yaml /tmp/doqfy-openapi.yaml
cd frontend
npm run lint
npm run format:check
npm test
npm run build
```

Browser tests target the seeded production application at `http://127.0.0.1:8080`. They create and delete their own acceptance records and edit a synthetic demo task. Run them only against a disposable/demo workspace.

```sh
export DOQFY_DEMO_PASSWORD='the-password-you-used-for-seeding'
cd frontend
npx playwright install chromium
npm run e2e
```

To use installed Brave on macOS instead of downloading Chromium:

```sh
BROWSER_PATH='/Applications/Brave Browser.app/Contents/MacOS/Brave Browser' npm run e2e
```

Set `BASE_URL=http://127.0.0.1:4200` for a development-server run. GitHub Actions runs lint, migrations, backend and Angular tests, schema checks, a production build, and browser tests against fresh containers.

## Structure

```text
backend/
  config/          Settings, routing, request logging, JSON failures
  accounts/        CSRF-protected login/refresh/logout and session identity
  tasks/           Models, serializers, permissions, filters, viewsets, migrations
    tests/         API behavior, database constraints, controlled transaction races
    management/commands/  Demo fixtures and opt-in performance workload
frontend/
  src/app/
    core/auth/     In-memory session, guards, HTTP interceptor, regression tests
    features/      Dashboard, tasks, employees, login
    shared/        Employee picker, confirmation dialog, error messages
  e2e/             Real browser journeys
compose.yaml       PostgreSQL, Gunicorn API, same-origin Nginx gateway
```

Use framework boundaries directly: serializers validate input, querysets scope access, transactions protect mutations, and database constraints preserve integrity. There is no additional repository layer, message broker, or application cache.

## Contract and important choices

- Every task requires an employee and due date. Priority is `Low`, `Medium`, or `High`; status is `Pending`, `In Progress`, or `Completed`. Default priority/status are `Medium`/`Pending`.
- Dates use **Asia/Kolkata**. Creating a past-due task fails. Editing an overdue task can retain its original due date; changing it to another past date fails.
- Employees can edit title, description, priority, status, and due date on their own tasks. They cannot create/delete tasks, reassign them, or manage employees. Out-of-scope IDs return 404.
- Deleting an employee who has any tasks returns 409. Reassign/delete those tasks explicitly first. Email uniqueness is case-insensitive and enforced in PostgreSQL.
- PUT requires all writable fields; PATCH changes only supplied fields. API details and request examples: [OpenAPI](docs/openapi.yaml), [API guide](docs/api.md).
- Lists use immutable descending IDs and cursor pagination: 25 rows by default, capped at 100. The dashboard aggregates all visible records independently of filters and pagination.
- Authorization is rechecked on the current locked task row. Concurrent content edits use last-committed-write behavior; there is no version-conflict UI or frozen pagination snapshot.

## Accounts and security

Managers create an employee in **People**; the profile and an ordinary login account are saved together. The screen displays the generated username (`employee-{id}`) and a unique temporary password once. Copy these details for the employee before hiding them or leaving the page; they are not sent by email or stored in browser storage. The employee must replace the temporary password on first login, then sign in again. Existing profiles without accounts have a **Create login** action. Updating a profile keeps its username unchanged. All signed-in users can choose **Change password**.

Passwords require 12–128 characters and Django's common-password, numeric-password and personal-information checks. Changing a password invalidates previously issued access and refresh tokens. Deleting an ordinary employee profile disables its login; assigned tasks must be reassigned or deleted first. Privileged administrator/manager accounts are not disabled by profile deletion.

Create an administrator with `docker compose exec backend python manage.py createsuperuser`, then open `/admin/` to manage managers, link existing accounts or reset a lost password. Put managers in the **Managers** group. `is_staff` grants admin access; it does not grant application manager permissions. After an administrative reset for an employee, enable their profile's `must_change_password` flag. Task editing is intentionally not exposed in Django admin.

Access JWTs live in memory for five minutes. The fixed eight-hour refresh token lives in a separate HttpOnly, SameSite=Lax cookie scoped to `/api/auth/`. Login, refresh, and logout enforce CSRF; Angular sends `X-XSRF-TOKEN` from the readable `XSRF-TOKEN` cookie. Tokens never enter localStorage/sessionStorage. Logout blacklists refresh tokens; already-issued access tokens remain valid until expiry. If server logout fails, the UI clears local state, warns that reload may recover the session, and offers an explicit retry.

`.env.example` enables **local HTTP only**. For a hosted deployment, terminate HTTPS, set `DJANGO_LOCAL_HTTP=false`, restrict hosts and CSRF origins, and configure the trusted proxy correctly. Secure cookies, HTTPS redirects, and HSTS are enabled outside local mode. This repository is a single-instance interview application, not a claim of audited production security. The modest in-process login/password-change throttles are not distributed brute-force protection. Run `flushexpiredtokens` periodically when operating beyond a demo.

Request logs contain a generated request ID, route pattern, method, status, and duration, without payloads, search strings, cookies, or authorization headers. Health is available at `/api/health/`. API failures use JSON. An uncertain write retains input and offers a way to check records before manually resubmitting; writes are not automatically retried after network/server errors.

See [verification evidence](docs/verification.md), [performance instructions](docs/performance.md), and the [interview walkthrough](docs/interview-guide.md).
