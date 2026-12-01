# Database migrations and recovery

Wollo Water uses forward-only, idempotent MySQL migrations applied by
`server/src/scripts/migrate.js` (run with `npm run db:migrate`). The runner takes a
MySQL advisory lock (`GET_LOCK`) so two processes cannot apply the same migration
concurrently, and records applied files in the `SequelizeMeta` table.

## Timestamp convention

Migration filenames are `YYYYMMDDNNNN-name.js`. On 2026-11-29 the migrations
`0013`–`0023` were renamed from the future date `202612010…` to `202611290…`
(they were never applied to any database, so renaming is safe and preserves order).
Use the current date, never a future date, when adding a migration.

> **Important — rename conflict notice.**
> If you cloned the repository before this rename and already ran `npm run db:migrate`
> against a local database, your `SequelizeMeta` table will contain the old names
> (`202612010013-…` through `202612010016-…`). After pulling the renamed files the
> migration runner will treat them as new, unapplied migrations and attempt to run
> them again. Because every migration is idempotent (each step checks existence
> before applying), re-running is safe, but you will see duplicate log entries.
> To skip the re-run on a database that already has the old names applied:
> ```sql
> INSERT IGNORE INTO SequelizeMeta (name) VALUES
>   ('202611290013-db-integrity-and-concurrency.js'),
>   ('202611290014-technician-workload-index.js'),
>   ('202611290015-community-relationship-fk.js'),
>   ('202611290016-feedback-and-households.js'),
>   ('202611290017-offline-report-maintenance-idempotency.js'),
>   ('202611290018-qualified-reviewer-registry.js'),
>   ('202611290019-account-verification-and-sessions.js'),
>   ('202611290020-water-point-records-and-governance.js'),
>   ('202611290021-sensors-lab-and-tankers.js'),
>   ('202611290022-jobcards-procurement-households-reports.js'),
>   ('202611290023-water-quality-standards-source.js');
> ```
> Run this only on a database that already has the **old** `202612010…` entries.
> On a fresh install or a database that has never seen any of these migrations,
> just run `npm run db:migrate` normally.

## Recovery procedure (every migration)

Migrations are written to be **safe to retry**: each `up()` checks whether a
table/column/constraint already exists before adding it, so re-running after a
partial failure converges. Recovery options, in order of preference:

1. **Fix forward and re-run** `npm run db:migrate`. This is the normal path for
   transient failures (lock timeout, connection drop, duplicate key from a
   concurrent retry).
2. **Restore from backup** when a migration is irreversible or data was affected.
   Most migrations intentionally throw in `down()` to protect operational and
   public-health history (reports, water-quality verification, audit, accounts).
   For those, the only safe rollback is a restore:
   ```bash
   npm run db:backup      # routine, retained (see BACKUP_RETENTION)
   npm run db:restore -- server/backups/<file>.sql.gz --yes
   npm run db:migrate     # bring the restored schema to the latest version
   ```
   `db:restore` is destructive and requires typing the database name (or `--yes`).

There is deliberately **no automatic `down` rollback** in the runner: silently
reverting schema that holds community or health records risks data loss.

## Testing fresh install and upgrade

`npm run test:migrations` (CI job `mysql-regression`) covers both paths:

- **Fresh install**: creates the schema from `0001` and asserts required tables,
  columns, and foreign keys exist.
- **Upgrade**: drops `SequelizeMeta` and re-applies migrations over an existing
  schema to prove in-place upgrades are idempotent and non-destructive.

Run it against a disposable database before any release.

## Foreign keys, restrictions, and cascades

- `RESTRICT` (default for community/relationship FKs, e.g. `users.community_id`,
  `water_points.community_id`): deleting a referenced row is blocked while
  children exist. This is intentional — communities, water points, and users are
  never hard-deleted.
- `CASCADE` is used only for true child records (e.g. `household_access_logs`
  → `households`, `report_history` → reports) where the child has no meaning
  without its parent.
- `SET NULL` is used for optional attribution (e.g. `purchase_orders.created_by_id`).

To verify: with the test database up, attempt to delete a referenced community
(expect a foreign-key error) and delete a parent household (expect its access logs
to disappear). `npm run test:migrations` asserts the expected FK set on install.

## Restore testing

1. `npm run db:backup` to produce a `.sql.gz`.
2. `npm run db:restore -- <file> --yes` into a **scratch** database (set
   `DB_NAME` to a throwaway name first).
3. `npm run db:migrate` and confirm "up to date".
4. Spot-check row counts and a few known records.

## Required MySQL privileges

Use two different accounts:

- **Migration account** (only for `npm run db:migrate` / `db:restore`):
  `SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, DROP, INDEX, REFERENCES,
  CREATE VIEW, SHOW VIEW, TRIGGER, CREATE TEMPORARY TABLES, LOCK TABLES`.
  `DROP` is needed to create/drop the advisory lock connection and to rebuild
  constraints during some migrations.
- **Application account** (runtime, least privilege):
  `SELECT, INSERT, UPDATE, DELETE, EXECUTE` on the application schema. It must
  **not** need DDL rights. The app never runs migrations at runtime.

Grant per schema, e.g.:
```sql
GRANT SELECT, INSERT, UPDATE, DELETE, EXECUTE ON wello_water.* TO 'wollo_app'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, DROP, INDEX, REFERENCES,
      CREATE VIEW, SHOW VIEW, TRIGGER, CREATE TEMPORARY TABLES, LOCK TABLES
      ON wello_water.* TO 'wollo_migrate'@'%';
```