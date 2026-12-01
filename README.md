# Wollo Water

A responsive web application prototype for the SRS: **Web-Based Smart Water Resource Management and Distribution System for Rural Communities in Ethiopia**.

## Run it

Start the backend below, then open `http://localhost:4000` in a browser. The dashboard, login, and API are now served from the same origin; browser records load from MySQL instead of local storage. Do not open `index.html` directly with `file://`.

## Run the backend API

The API requires Node.js 18 or newer and a running MySQL 8 server.

1. Create a MySQL database named `wello_water` (or choose another name in the environment file).
2. In a terminal, go to the `server` folder and install the packages:

   ```powershell
   cd server
   npm install
   ```

3. Copy `.env.example` to `.env`, then set your MySQL credentials, a private `JWT_SECRET`, and a strong `SEED_ADMIN_PASSWORD` (at least 12 characters).
4. Apply the tracked Sequelize migrations and create the administrator account:

   ```powershell
   npm run db:migrate
   npm run db:seed
   ```

   The migration runner records applied versions in `SequelizeMeta`. The initial migration creates missing tables and adds missing columns to an existing local schema without dropping records. The seed creates only the administrator account. Add your real communities and water records after signing in. Existing records are preserved; review any old demo records manually. `npm run db:sync` remains as a compatibility alias for `db:migrate` and no longer calls `sequelize.sync()`.

5. Start the API:

   ```powershell
   npm run dev
   ```

   The combined website and API listen at `http://localhost:4000`. Check `http://localhost:4000/api/health` for the health response, or open `http://localhost:4000` to use the website. Existing databases keep their admin email (the original default is `admin@wollowater.local`) and password. New installations may configure `SEED_ADMIN_EMAIL` to use a Wollo-branded email address.

Migrations 001–004 create the base schema and feature tables; migration 005 repairs/verifies expected foreign keys and indexes and confirms the report status enum; migration 013 adds explicit FK deletion rules, unique constraints on business-critical identifiers, database-level CHECK constraints for numerical ranges, and covering indexes for the inventory lock path. The API checks that every migration is applied before it starts. Append a new migration file for each later production schema change; do not edit a migration after it has been applied. Before production, set secure secrets, configure HTTPS and trusted origins, and take database backups.

### Rotate credentials after exposure

If a working `.env`, JWT secret, admin password, or email API key was exposed (for example by being visible in a session, shared in a screenshot, or accidentally committed), take these steps immediately:

1. **Resend email key** — log in to resend.com, revoke the exposed key, and create a new one. Update `EMAIL_API_KEY` in `server/.env`.
2. **JWT secret** — generate a new value with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` and update `JWT_SECRET` in `server/.env`. Restart the API; all existing sessions are immediately invalidated.
3. **Admin password** — with MySQL running, use `npm run admin:password`. Do not rerun `db:seed`; it only creates the account if it is missing.
4. **Database password** — change it in MySQL, then update `DB_PASSWORD` in `server/.env`.

Keep `server/.env` only on your local machine. Never share it, commit it, or include it in a project archive. Only `server/.env.example` (which contains no real values) belongs in version control.

## Included workflows

- Database-driven dashboard with total, operational, non-operational, maintenance, and low-water points; today's schedules; completed distributions; households served; open reports; urgent maintenance; average repair time; and monthly distribution totals.
- Manual water-level measurement history, threshold warnings, distribution start/record/complete workflow, and actual-versus-planned statistics.
- Water point inventory with community assignment, GPS coordinates and interactive Leaflet/OpenStreetMap mapping, search, status filtering, add/edit forms, manual inspection measurements, history, low-water alerts, and CSV export.
- Installable Progressive Web App shell. After an online sign-in, the browser can retain an encrypted last-known workspace snapshot and queue water-level measurements, preventive inspections, and distribution records while offline. Each supported write is encrypted and journaled before its network request, then removed only after server acknowledgment. A stable operation ID is replayed after timeouts, and database uniqueness plus server checks prevent duplicate records. Failed writes remain queued; authorization or validation conflicts are marked for review. The service worker never caches `/api/` responses — private community data is served exclusively from the encrypted local snapshot, not the HTTP cache. Keep devices locked: browser encryption does not protect against malicious same-origin scripts or a compromised device.
- Interactive Leaflet/OpenStreetMap water-point map with operating, low-water, and latest unsafe-test markers; status, woreda, and kebele filtering; and optional nearby sorting when the user grants browser location permission. The map needs an internet connection for map tiles; its water-point list remains available if Leaflet or tiles cannot load.
- Water-level outlook estimates fit a linear trend to manual readings from the last 365 days. It evaluates historical accuracy with rolling-origin backtests (each later reading is predicted using only earlier readings), reports MAE/RMSE in percentage points, and estimates a 30-day 95% individual-reading prediction interval using a normal-residual approximation. Accuracy summaries are withheld until five holdout readings exist. These are planning estimates, not shortage probabilities, rainfall forecasting, live telemetry, or public-health assessments.
- Water-quality response workflow: every reported result starts pending independent review. A reported unsafe result immediately places that point in DO NOT USE status and sends an in-app community warning. Reviewers must provide qualifications and notes, and cannot review their own test. Only an independently verified SAFE test dated after the latest unsafe or inconclusive test can clear the restriction. Rejected, inconclusive, and unverified results never establish safety; follow applicable public-health testing and interpretation guidance.
- Water-point asset details include manufacturer, model, serial number, installation date, warranty expiry, service interval, and next preventive maintenance date, with due-date reminders on the maintenance page.
- Maintenance includes community spare-parts stock, reorder thresholds, stock adjustments with reasons, and repair-linked stock usage. Parts are deducted under the repair transaction and their stored unit cost is included in repair costs. The maintenance report includes technician open workload, monthly repair costs, and year-to-date spend versus each community’s optional annual maintenance budget.
- Water point maintenance history is available at `GET /api/water-points/:id/maintenance-history`, including for permanently closed points. Hard deletion is disabled so maintenance, inspection, and distribution history remain connected to the asset.
- Preventive water point inspections with condition, functionality, cleanliness, accessibility, sanitation, inspector, notes, and follow-up dates. Poor or non-functional findings notify the community committee for follow-up.
- Distribution schedules with end-after-start validation, serialized overlap checks, idempotent distribution records, reasoned cancellation, start/record/complete workflow, planned-versus-actual statistics, community notifications, history, and CSV export.
- Community reports with priority, filters, attachment metadata and location coordinates, duplicate detection, review and assignment history, escalation, meaningful resolution notes, resolution verification, reopening, SLA timestamps, and reporter notifications.
- Maintenance requests with community-scoped technician assignment and reassignment, priority-based due dates and overdue filtering, assigned/in-progress/resolved/rejected/cancelled workflow, repair completion notes, separate parts/labor costs, before/after condition, duplicate completion prevention, repair history, creator notifications, and water-point status updates.
- Water-point status lifecycle with operational, maintenance, inactive, and permanently closed states; every change records a reason, actor, and timestamp. Restoration requires confirmation and no unresolved maintenance. Status history is available through `GET /api/water-points/:id/status-history`.
- User notifications at `GET /api/notifications` and `PATCH /api/notifications/:id/read`.
- Community notifications for distribution schedule changes, water shortages, water points entering maintenance, report updates, repair completion, community announcements, and unsafe water assessments. Email and SMS delivery are not configured; notifications are in-app.
- Water quality test history with test date, water source, parameters, results, test performer, entered qualification, notes, and a SAFE/UNSAFE/INCONCLUSIVE assessment. An unsafe assessment sends an in-app public-health warning to active community accounts. The app records supplied test information and does not independently validate test methods or certify water safety.
- Date- and community-filtered reports and analytics, including distribution, water point status, maintenance costs/status, complaints, household coverage, water-level measurements, and water-quality counts. The analytics page has interactive SVG charts, CSV export, and browser print / Save as PDF.
- Profile updates, community membership approval, administrator user/role/activation management, password recovery, and per-user audit activity history.
- Registration approval and rejection emails through the Resend email API when `EMAIL_API_KEY` and a verified `EMAIL_FROM` address are configured. The administrator receives a delivery result after each decision; an unconfigured or unavailable provider does not undo the approval/rejection.
- Report and maintenance summary endpoints with CSV exports from their management pages.
- Existing management exports support administrative data portability as CSV; export endpoints remain role- and community-scoped.
- Audit entries for authentication and operational changes, including actor, action, entity, request IP, and non-sensitive details. Audit write failures are surfaced through API error handling instead of being silently ignored.
- Administrator-only, read-only audit search with filters and pagination at `GET /api/audit-logs`; ordinary users cannot edit or delete audit entries.
- Community announcements.
- Responsive desktop and mobile layouts, plus a basic English / Amharic interface toggle.

## Community usability evaluation

The project has not yet been evaluated with actual community members or service staff. Use the [community field-validation guide](COMMUNITY_FIELD_VALIDATION.md) to conduct role-based task sessions, gather anonymous feedback, and document limitations before describing the system as community-validated.

## Prototype boundary

The system provides browser login, protected dashboard and management pages, role-based access, community-scoped MySQL records, audit entries, loading/error/empty states, and English/Amharic translations for the main workflows. Map display uses interactive Leaflet/OpenStreetMap mapping based on coordinates entered by staff.

### Implemented features (available now)

- Password recovery via `POST /api/auth/password-reset/request` and `POST /api/auth/password-reset/confirm` — reset tokens expire after 30 minutes and are stored hashed. In development, the request response includes a reset token for local use. In production, the token is sent through the configured Resend email provider and is never included in the API response. Set `EMAIL_API_KEY` and `EMAIL_FROM` in `server/.env`; if delivery fails, the server logs a redacted delivery status and keeps the generic response to avoid exposing whether an account exists.
- Automated database backups via `npm run db:backup` — `mysqldump` with gzip compression, timestamped files, and configurable retention (default 7 backups). See `server/backups/README.cron` for a sample daily cron entry.
- All integrations (SMS webhook, USSD, Resend email, Twilio outbound SMS) are implemented as code paths but require external provider configuration and credentials before they can send or receive real messages. None have been tested against live providers.

### Planned / not yet implemented (future development)

This is a prototype. The following advanced capabilities are **not** fully available and are listed so they are not mistaken for shipped features. Items marked *(partial)* have a data model or basic screen today but lack the full automation described.

**A. Smart water monitoring (future work).** Real-time water-level sensors, automatic sensor data submission, sensor device provisioning, connectivity monitoring, battery-level monitoring, calibration, invalid-reading detection, automatic low-water alerts, and sensor-failure notifications are not implemented. *(Partial: a `Sensor` registry and a read-only sensors page exist for manual device records and calibration dates; there is no live telemetry ingestion, connectivity/battery telemetry, or automated alerting.)*

**B. Water distribution improvements (future work).** Actual water-meter integration, household consumption records, demand forecasting, shortage prediction, delivery verification, fair-distribution monitoring, efficiency reports, and leakage detection are not implemented. Distribution today is schedule- and volume-record based, not meter-based.

**C. Geographic information system (future work).** Offline map support, community boundary visualization, distance calculations between points, service-area mapping, geographic maintenance planning, technician route planning, and nearby alternative-source recommendations are not implemented. *(Partial: an interactive Leaflet/OpenStreetMap map with status markers and optional nearby sorting exists; it requires internet for tiles and has no routing or offline/analysis features.)*

**D. Community management (future work).** Community meeting records, water-committee performance tracking, and satisfaction surveys are not implemented. *(Partial: household registration with beneficiary verification, population statistics, service-coverage reports, announcements, and announcement history exist; feedback/satisfaction capture is limited to the existing feedback workflow.)*

### Registration and login protections

- Public registrations are created as inactive `PENDING` community accounts. They cannot log in or access protected data until an administrator or committee member assigned to that community approves them. Review with `GET /api/auth/users/pending`, then approve/reject with `PATCH /api/auth/users/:id/approval` and body `{"approvalStatus":"APPROVED"}` or `{"approvalStatus":"REJECTED"}`.
- Approval/rejection email uses Resend. Set `EMAIL_API_KEY` and `EMAIL_FROM` in `server/.env` after verifying the sender domain in Resend. Without these settings, the decision still saves and the admin UI reports that email was not sent; notify the applicant another way.
- `POST /api/auth/login` is limited to 10 attempts per IP per 15 minutes. In local development, IP counters use process memory. In production, `REDIS_URL` is mandatory: counters use atomic Redis increments and the API fails closed with 503 if Redis is unavailable. IP addresses are HMAC-hashed before being used as Redis keys. Five consecutive wrong passwords lock the account for 15 minutes; login attempts lock the user row in MySQL so simultaneous attempts across application instances cannot overwrite the account counter. Failed attempts are written to audit logs, and login errors do not reveal whether an email exists or an account is pending.
- Password recovery uses `POST /api/auth/password-reset/request` and `POST /api/auth/password-reset/confirm`. Reset tokens expire after 30 minutes and are stored hashed. In development, the request response includes a reset token for local use. In production, the token is sent through the configured Resend email provider and is never included in the API response. Set `EMAIL_API_KEY` and `EMAIL_FROM`; if delivery fails, the server logs a redacted delivery status and keeps the generic response to avoid exposing whether an account exists.
- The shared production IP limiter depends on a private Redis service. Per-account failed-attempt counters and lockout timestamps are stored in MySQL. IP limits help control bursts from a source; account lockout adds protection when attempts come from multiple IP addresses. Use reviewed database migrations and monitoring for multi-instance production deployments.
- The browser receives a JWT only as a `Secure` (in production), `HttpOnly`, `SameSite=Lax` cookie. It is not written to localStorage. Mutating cookie-authenticated API requests include a double-submit CSRF token header. Production must use HTTPS.

## Main API routes

- `POST /api/auth/register`, `POST /api/auth/login`, `GET/PATCH /api/auth/me`, admin-only user, role, activation, and activity management
- `GET/POST /api/communities`, admin community updates
- `GET/POST/PATCH /api/water-points`; hard delete returns `409` to preserve asset history
- `GET/POST/PATCH /api/schedules`
- `GET/POST/PATCH/DELETE /api/reports`, plus `GET /api/reports/:id/history` and `GET /api/reports/stats`
- `GET/POST/PATCH /api/maintenance`, plus `GET/POST /api/maintenance/:id/records` and `GET /api/maintenance/stats`
- `GET/POST/PATCH /api/announcements`
- `GET /api/dashboard`
- `POST /api/schedules/:id/start`, `POST /api/schedules/:id/records`, `POST /api/schedules/:id/complete`, and `GET /api/schedules/:id/records`
- `GET /api/schedules/stats`, `GET /api/water-points/monitoring-report`, `GET/POST /api/water-points/:id/measurements`
- `GET /api/schedules/report` for planned versus actual distribution CSV data
- `GET/POST /api/water-quality` for scoped water test history and recording qualified test results
- `GET/POST /api/inspections` for water point preventive inspection history and new checklists
- `GET /api/water-points/map` for community-scoped GPS assets and latest water-quality status
- `GET /api/dashboard/forecast` for measurement-trend outlooks
- `POST /api/integrations/sms/inbound` and `POST /api/integrations/ussd` for provider-adapted text reporting. Configure `SMS_WEBHOOK_TOKEN` as a random secret of at least 32 characters in both the server environment and gateway. Phone numbers must match an active, approved account. SMS body format: `REPORT [water-point-id] short description`; USSD sends `1*<water-point-id>*<description>`. The integration creates a scoped community report and returns a reference number. Optional outbound report status SMS uses `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_FROM_NUMBER`; incoming callbacks still need a gateway adapter that forwards the documented JSON format and bearer token.
- `GET /api/dashboard/analytics?from=YYYY-MM-DD&to=YYYY-MM-DD&communityId=ID` for date- and community-filtered analytics (communityId is administrator-only)

Protected browser requests use the session cookie and CSRF header. Roles are `ADMIN`, `COMMITTEE`, `TECHNICIAN`, and `COMMUNITY`.

### Production deployment checklist

Complete and record these checks before exposing the service to production traffic:

- [ ] Set `NODE_ENV=production`, a unique long random `JWT_SECRET` (at least 32 randomly generated characters — use `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`), and a strong administrator password through the hosting secret manager. Never commit `.env` files.
- [ ] Set `REDIS_URL` to a private authenticated Redis service; use `rediss://` where supported. Confirm the API refuses to start without it and returns a temporary service error if Redis becomes unavailable.
- [ ] Put the service behind HTTPS, set `CLIENT_ORIGIN` to the exact trusted website origin, and verify secure session cookies and CSRF behavior on that origin.
- [ ] Restrict public network access to the web/API entry point. Keep MySQL and Redis on private networks with separate credentials and least-privilege accounts.
- [ ] Back up MySQL on a schedule and perform a restore rehearsal. Take a fresh backup before schema upgrades. See [BACKUP_AND_RETENTION.md](BACKUP_AND_RETENTION.md) for the full backup procedure, restoration steps, and quarterly rehearsal checklist.
- [ ] Run `npm run test:migrations`, `npm run test:security`, and `npm run test:concurrency` against an isolated staging database before deployment. Add two-community authorization tests for each new route, export, query filter, assignment, and related record.
- [ ] Configure a production email provider for password recovery and verify that reset tokens are never included in production API responses.
- [ ] Set up monitoring and alerts for API errors, Redis outages, database failures, repeated login lockouts, and audit-log write failures. The API emits structured JSON logs in production — configure your log aggregator to alert on `"level":"error"` entries.
- [ ] Review dependencies, security headers, log retention, incident response, and recovery procedures before launch.
- [ ] Review and confirm the data retention policy in [BACKUP_AND_RETENTION.md](BACKUP_AND_RETENTION.md) with the organisation's data officer before collecting personal data.

### Database care, retention, and recovery

- Migration `202611100008-query-history-indexes.js` adds composite indexes for the common community/status/date filters, maintenance history, audit timelines, notifications, and user approval filters. Migration `202611290013-db-integrity-and-concurrency.js` adds explicit FK deletion rules, unique constraints on business-critical fields, CHECK constraints for numerical ranges, and covering indexes for the inventory lock path. Review production query plans and slow-query logs before adding further indexes; every index adds write and storage cost.
- `GET /api/health/ready` is a readiness probe that checks MySQL and returns only an available/unavailable result. In production, queries taking longer than `DB_SLOW_QUERY_MS` (default 1000 ms) emit a duration-only structured warning without SQL or row data.
- Run `npm run db:retention` for a dry run. It reports eligible read notifications older than 365 days and used/expired password reset tokens older than 30 days. Set `NOTIFICATION_RETENTION_DAYS` (minimum 90) and `RESET_TOKEN_RETENTION_DAYS` (minimum 7) to change these windows. Apply cleanup explicitly with `npm run db:retention -- --apply`. The job never removes audit logs or operational water, distribution, report, inspection, or maintenance history. Confirm local legal and organizational retention requirements before scheduling cleanup.
- Operational records are append-oriented in the application: there is no audit-log update/delete endpoint, and water points are closed rather than hard-deleted. For stronger audit immutability, use a dedicated runtime MySQL account granted `SELECT` and `INSERT` on `audit_logs` without `UPDATE` or `DELETE`; use a separate migration account for schema changes. Keep audit retention in the backup and archival policy.
- Back up MySQL before migrations and on a regular schedule. See [BACKUP_AND_RETENTION.md](BACKUP_AND_RETENTION.md) for the full backup procedure, restoration steps, quarterly rehearsal checklist, and data retention policy. A successful `mysqldump` command alone is not proof of a usable backup.
- Review CSV exports for the intended date and community filters before sharing. Store exports securely and delete temporary copies according to the organization’s retention policy.

### Code quality and test scope

The existing migration and community-isolation scripts cover database schema upgrades and scoped API workflows. Run them against an isolated MySQL staging database before deployment; they could not be verified without a reachable MySQL service. Continue adding a two-community regression case for every new resource, filter, export, assignment, and linked history endpoint. The route handlers are still being modularized incrementally; extract future workflow logic into `src/services/` when it can be done without changing established behavior. Adopt Prettier and ESLint when package-registry access is available, then format and lint incrementally rather than rewriting all route files at once.

### Apply workflow schema updates

If you already ran the initial migration, run the migration command after updating the project to add report workflow fields/history and maintenance repair costs:

```powershell
cd server
npm run db:migrate
npm run dev
```

The latest migrations also add scoped query indexes, offline idempotency identifiers, water-point asset fields, and water-quality verification/safety fields. Run the same `npm run db:migrate` command after pulling them. For PWA installation and offline access, serve the site from HTTPS in deployment (localhost is allowed for development), sign in once while online, and reopen the app after connectivity returns to synchronize queued entries. Review any records marked as conflicts before discarding them.

The migration runner tracks applied files and only applies pending migrations. Do not rerun `db:seed` for this schema update.

The migration integration test creates uniquely named temporary databases, checks fresh creation, upgrades an existing schema containing a report record, checks key foreign keys/indexes/enum values, and retries a simulated partially applied migration. The security integration test creates two communities and checks cross-community access, simultaneous schedule conflicts, time validation, cancellation reasons, idempotent distribution records, read-only administrator audit access, and transactional distribution completion, report workflow, and repair completion — covering every role against every sensitive endpoint. The concurrency test verifies that two technicians drawing from the same spare-part stock simultaneously result in exactly one success and one rejection, that simultaneous schedule creation for the same water point serializes correctly, and that idempotency keys prevent duplicate records under concurrent retries. Write operations keep audit entries in the same database transaction; in-app notifications are written only after commit. All three tests require a running MySQL server and an account allowed to create and drop databases; they only drop the temporary schemas they create:

```powershell
npm run test:migrations
npm run test:security
npm run test:concurrency
```
