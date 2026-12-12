# Verification evidence

Verified on 12 December 2026 with PostgreSQL 15, Python 3.12, Node 26, and Brave on an Apple M2 Mac. The commands in the README reproduce the automated checks. GitHub Actions repeats the suite on Linux; its run status is the source of truth for hosted CI.

## Employee onboarding and task-input follow-up

Verified against the rebuilt production containers on 12 December 2026:

- 31 Django/PostgreSQL tests passed, including concurrent account provisioning, atomic rollback, permission boundaries, forced password changes, old access/refresh token rejection, and login deactivation on employee deletion.
- 15 Angular tests passed, including strict calendar-date parsing and provisioning an existing profile without losing an unrelated draft or submitting twice.
- All 12 Brave browser journeys passed. The onboarding journey creates a profile/login, hides the one-time credentials, searches employees by email, selects with the keyboard, chooses a calendar date, assigns a task, changes the temporary password, signs in again, verifies employee task scope, and changes the password again.
- The onboarding browser runs in Pacific/Kiritimati (UTC+14), while the workspace uses Asia/Kolkata. Calendar selection, the minimum-date attribute and the saved API date remain the same calendar day. Invalid typed dates are rejected by adapter tests; unselected search text cannot submit as an assignee.
- Layout checks include the password screen at 360px and 768px. The manager navigation wraps into two columns on small screens. Existing Back, draft protection, save-error reset, pagination and lost-response checks still pass.
- Ruff, ESLint, Prettier, migration-drift and deployment checks passed. The generated OpenAPI schema validates without warnings. The production initial bundle is 426.70 kB raw / approximately 106.56 kB transferred, below its unchanged 500 kB warning budget. Navigation dialogs load on demand; no dependencies were added.

The additive migration leaves existing linked users unrestricted; new accounts require a password change. Enabling password-bound JWT validation requires sessions issued before this release to sign in again. The running local database was migrated without resetting its volume. Existing unlinked profiles can receive a login through **Create login**. Credentials are displayed once; recovery after losing them requires an administrator reset. No email invitation or recovery service is included.

During browser verification, the new navigation initially overflowed at 360px, and the date adapter's default ISO serialization shifted the minimum-date attribute in UTC+14. Both were corrected and are covered by the passing checks above. Review was performed sequentially in the main session.

## Employee form and navigation repair

The follow-up repair on 12 December 2026 passes 12 Angular tests and 11 production browser journeys in Brave, plus ESLint, Prettier and the Docker production build. The API and database schema are unchanged; the backend results below belong to the initial release verification.

The employee regression test first reproduced two visible field errors after one successful save. Resetting `FormGroupDirective` now clears its submitted state as well as the field values. A subsequent empty submission still displays validation errors and removes the previous success message. The original lifecycle test checked the success notice but omitted the empty form's error state; it now asserts both.

Navigation checks cover saved-employee persistence, staying with a draft, explicitly discarding edits, employee-editor replacement, sign-out cancellation, browser Back cancellation, refresh cancellation, returning to task-list filters, assignee-only changes, direct-load fallbacks, and a Back button visible while scrolling at 360px. In-flight writes prevent leaving the editor. A separate regression first reproduced a successful task save being blocked by an open navigation warning; the saved task now appears and the warning closes.

Drafts are held in memory until saved or deliberately discarded; this is not draft persistence across a confirmed refresh or browser termination. Back is disabled on sign-in and at the workspace history boundary. Directly opened detail pages fall back to their list, then the overview. Review and simplification were performed sequentially, limited to the repair files; no new dependencies were added.

## Initial release results

| Check | Observed result |
|---|---|
| Django tests on real PostgreSQL | 26 passed, including 8 controlled concurrent-write tests |
| Angular service/component tests | 11 passed |
| Production browser journeys | 7 passed against built Angular, Nginx, Gunicorn and PostgreSQL |
| Ruff lint/format, ESLint, Prettier | Passed |
| Django checks and migration drift | Passed; no pending model changes |
| Deployment settings | Zero warnings with `DJANGO_LOCAL_HTTP=false`; local HTTP deliberately disables HTTPS-only settings |
| OpenAPI | Generated, validated, no warnings, matches checked-in schema |
| Dependency consistency | `pip check` passed natively and in the runtime container |
| Vulnerability audit | `pip-audit` across pinned runtime/dev requirements and `npm audit`: no known vulnerabilities reported |
| Production build | Passed; initial JavaScript 111,914 bytes gzip (109.3 KiB), below 300 KiB target |
| Container users | API UID 1000; Nginx UID 101 |
| Clean setup | Exported staged source into a separate directory, built containers, migrated an empty independent volume, seeded both roles |
| Restart persistence | Compared every employee/task field before and after restarting all services; identical |
| Operational checks | Admin login page and collected CSS, SPA deep links, JSON API 404, gzip, backend outage/recovery, matching request IDs, redacted request logs |
| Database readiness | Stopping PostgreSQL produced JSON HTTP 503; restarting restored health |

The seven browser journeys cover manager CRUD and protected employee deletion; employee scope and route guards; a database-committed create with its response deliberately dropped; read-error recovery and empty states; combined filters, cursor navigation, cancellation and last-row deletion; narrow/tablet layouts and missing records; and paginated employee lookup with an off-page current assignee. The lost-response test verifies the saved record separately and confirms that entered form data remains intact. It observes one POST, with no automatic duplicate write.

Layouts were exercised at 360, 390, 768 and 1440 pixels. Login was submitted using the keyboard. The manager journey asserts no uncaught page errors. [Desktop](screenshots/dashboard-desktop.png) and [mobile](screenshots/dashboard-mobile.png) screenshots use synthetic demo data.

## Requirement trace

| Plan requirements | Evidence |
|---|---|
| R1: employee CRUD | `test_employee_crud_validation_and_scoped_lookup`, lifecycle browser journey |
| R2–R6: task fields, exact enums, mandatory assignment, methods, due dates | `test_create_and_business_rules`, `test_database_constraints_cannot_be_bypassed`, `test_put_requires_complete_payload_and_invalid_ids_fail_cleanly`, form tests |
| R7: combined filters, title search, pagination | API intersection test, stable pagination/query-count tests, browser pagination and employee-picker journeys |
| R8: scoped dashboard | `test_summary_tracks_reassignment_and_deletion`, employee summary assertions, aggregate query test |
| R9: JWT/session/CSRF | Authentication tests, Angular refresh/logout race tests, real browser cookie/reload/logout checks |
| R10–R11: roles and ownership | Scoped task/employee API cases, staff-versus-manager test, separate-connection reassignment tests, employee browser journey |
| R12: overdue editing | `test_overdue_edit_and_filter_intersection`, Angular unchanged-overdue-date test |
| R13: protected deletion | API 409 assertion, browser conflict, both employee-deletion/assignment race orderings |
| R14: tests and Docker | 26 backend + 11 frontend + 7 browser tests, clean-container acceptance |
| R15–R17: lists/forms/responsiveness/error handling | Browser journeys, form tests, visible labels/status text, retained-input and failed-logout checks |
| R18: reproducible handoff | Pinned manifests, migration, generated API schema, README, demo seed, interview guide; provisioning and reseed tests |
| R19: minimal implementation | Direct framework viewsets/serializers, typed feature services, database queries; no speculative service/repository/cache infrastructure |
| R20: repair and final acceptance | Corrected defects below, passing clean-source acceptance and final checks |

U1–U8 are implemented. Tests are grouped by behavior rather than creating a separate file for every proposed test filename. The early browser checkpoint used the development proxy; final acceptance subsequently verified the production gateway. Invalid detail identifiers use DRF's conventional 404; invalid filter values return 400. Migrations and static collection run once in the container entrypoint before the two Gunicorn workers start, appropriate for this single API-container deployment.

## Measured performance

The checked-in [benchmark](benchmark.json) contains 17,922 measured authenticated requests against 100,000 tasks and 1,000 employees: 20 clients, 30-second warmup, 60-second measurement, two native Gunicorn workers and Docker PostgreSQL.

| Workload | p95 milliseconds |
|---|---:|
| First task page | 90.45 |
| Next page | 93.63 |
| Combined filters | 89.38 |
| Selective substring search | 104.97 |
| Summary | 95.16 |
| Two-character search | 90.29 |

No request failures were recorded. Warm p95 targets passed. The first list request took 566.54 ms; this is not a cold-start latency guarantee. See [method and limits](performance.md): the benchmark excludes Nginx, TLS and internet latency, and the synthetic uniform distribution is not a production capacity model.

## Defects corrected during acceptance

- PostgreSQL expression-index migration required the PostgreSQL Django app's index handling.
- Retried validation errors must not expire a valid session; logout must prevent overlapping login from restoring an older cookie session.
- Failed reads must not appear as successful empty lists; late form responses must not navigate after the form is destroyed.
- Concurrent employee deletion/update must lock the current row to prevent stale recreation.
- Non-root Nginx needed a writable PID directory; the required employee selector's floating label obstructed clicks.
- Simultaneous container restarts required dynamic service-name resolution. The pinned Nginx version supports [upstream DNS resolution](https://nginx.org/en/docs/http/ngx_http_upstream_module.html#server); restart verification is retained in CI.

Regression tests and CI checks retain these lessons. No additional learning document duplicates them.

## Limits

Review was performed sequentially in the main session, following workspace instructions; it was not an independent human or cross-model audit. Automated checks establish the exercised behavior, not a zero-defect guarantee. HTTPS hosting, distributed throttling, backup/restore operations and large concurrent-user capacity are outside this interview deployment. Candidate mastery of the interview guide still requires rehearsal.
