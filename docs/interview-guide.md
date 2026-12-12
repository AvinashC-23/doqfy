# Interview walkthrough

## Five-minute demonstration

1. Start with `docker compose ps` and `/api/health/`. Sign in as `manager`. Explain that the four counts come from one scoped aggregate query.
2. Open People, create a synthetic employee, and edit their email. Show a duplicate-email rejection. Creating a profile does not grant login access.
3. Create a task with a title, employee, and due date. Show the required-assignee and past-date validation. Combine title search, status, priority, and employee filters.
4. Complete the task, then revisit Overview. Try deleting its employee: the API rejects it with 409. Reassign or delete the task before removing that employee.
5. Sign out and sign in as `alice`. Show only her tasks, edit progress, and explain why guessing Bob's task ID cannot bypass the scoped queryset. Reload to demonstrate cookie-backed session recovery.

## Questions worth being ready to answer

**Why this structure?** Django already provides the right boundaries: models for persistence, serializers for validation, querysets for scope, permissions for allowed actions, and viewsets for HTTP. Angular features own screens and services; shared pieces cover only actual repetition. Additional repository/service layers would add indirection without a second persistence strategy or reusable business workflow.

**What happens if a manager reassigns a task while its old employee saves?** Updates run inside a transaction and fetch the scoped row with `SELECT ... FOR UPDATE OF self`. PostgreSQL rechecks the predicate after a competing update commits. If the manager commits first, the old employee receives 404. If the employee gets the lock first, their update completes before reassignment. Tests use separate PostgreSQL connections and wait for an observed database lock, rather than depending on arbitrary sleeps.

**Why not optimistic concurrency?** The accepted behavior is ordinary last-committed-write semantics. PATCH preserves unrelated fields because it starts from the current locked row. A stale full PUT can overwrite content with the submitted values. If users need conflict detection, add a version/ETag with an explicit conflict UI; do not pretend row locks provide that product behavior.

**What if an employee is deleted between validation and insertion?** The foreign key still protects the database. Specific foreign-key failures become a 400 assignee error; deleting an employee with referenced tasks becomes 409. Exceptions are handled outside the failed atomic block. Case-insensitive email uniqueness has the same two layers: friendly prevalidation plus a database constraint for races.

**Why these indexes?** Descending immutable IDs support cursor navigation. Assignee/id and status/id indexes serve common scoped pages. A GIN trigram index on `UPPER(title)` matches the expression Django emits for `icontains`. A plain index on `title` would not automatically accelerate `%substring%`. The measured plans are in `benchmark.json`. Indexes also cost storage and write work; add another only for a demonstrated query bottleneck.

**What changes at one million rows?** Page serialization still scales with page size and joined employees avoid N+1 reads. Exact summaries and low-selectivity searches can scan large sets. Measure execution plans, selectivity, I/O, and complete request latency first. Depending on evidence: index tuning, reduced summary frequency, cached/count-maintained summaries with a defined freshness policy, connection pooling, and separate read capacity. A 100,000-row local benchmark is not proof of million-row or 10,000-user capacity.

**How would you support 10,000 concurrent users?** First define active request rate and workload: concurrent signed-in people are not concurrent database requests. Load-test with realistic traffic; measure saturation, queueing, p95/p99, memory, database connections, and error rates. Then size workers and connection pools and address the dominant bottleneck. A load balancer, shared throttle store, and reliable deployment/monitoring become relevant with multiple instances. No such scale claim is made here.

**Why keep access tokens in memory?** It avoids persistent token storage. The refresh cookie is HttpOnly and scoped narrowly; cookie mutations explicitly enforce CSRF, while bearer-protected task requests use the access header. This reduces exposure but does not make XSS harmless: same-origin malicious code can act as the user. HTTPS, escaping, narrow dependencies, and secure deployment remain necessary.

**What happens on logout or a late response?** Local identity and token are cleared immediately; in-flight data requests are canceled. A session generation check rejects late refresh/identity responses. Refresh requests are shared within a tab. Server logout blacklists the refresh token, but issued access tokens expire naturally after five minutes. A failed server logout is visibly unconfirmed and can be retried.

**How are employee accounts provisioned?** The manager saves a profile and its ordinary login in one database transaction. A unique random temporary password is shown once; it must be replaced before workspace APIs are permitted. Existing profiles can receive a login without being recreated. Password changes check the current password under a user-row lock and invalidate earlier access and refresh tokens. The refresh endpoint explicitly checks the password-revocation claim as well as token validity. Provisioning cannot assign privileged roles, and concurrent attempts cannot create two accounts for one profile. Email invitations and forgotten-password recovery remain outside this flow.

**Would you retry a failed save?** Not automatically after a transport failure or 5xx: the server may already have committed. Preserve the input and check saved records first. A 401 response is a known authentication rejection before a mutation and permits one retry after refresh. A validation failure on that retry must not sign the user out.

**What would you improve for a real product?** Begin with confirmed requirements: multi-team tenancy, email invitations and self-service account recovery, audit history, optimistic conflict resolution, operational backups, distributed throttling, and deployment observability. They are intentionally outside this assignment; adding them without a need would obscure the core implementation.

## Live coding rehearsal

Do these yourself before the interview; having this guide does not establish mastery.

- Trace `PATCH /api/tasks/{id}/` from Angular submit through the interceptor, router, permission check, scoped/locked queryset, serializer and transaction. Explain the response for another employee's ID.
- Add an optional `due_before` filter in a temporary branch. Write one API test that combines it with ownership/status, implement with django-filter, and regenerate the schema. Revert the rehearsal afterward.
- Temporarily break task scoping in a throwaway branch. Run the permission test, explain why it fails, and restore the correct queryset. Never demonstrate this against shared data.
- Read the captured search EXPLAIN output. Identify the index/scan, number of rows, filtering and timing. Explain why a short query may need different treatment.
- Trigger a rejected form save and trace its field error. Simulate an offline POST in browser developer tools and explain why the input remains and automatic retry is unsafe.

## Recovery during a demo

Check `docker compose ps` and `/api/health/`; inspect `docker compose logs --tail 100 backend`. Correlate an error with its `X-Request-ID`. Restart the affected service with `docker compose restart backend`; do not delete volumes to resolve an ordinary process failure. The README documents the explicit destructive reset when a fresh demo is actually desired.
