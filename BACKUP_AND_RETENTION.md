# Backup, restoration, and data retention

This document describes the backup schedule, restoration procedure, and data retention policy for the Wollo Water MySQL database.
Review it with the organisation's data officer before production deployment and update it whenever the schema or hosting environment changes.

---

## 1. What to back up

The entire `wello_water` database (or whichever name is in `DB_NAME`).
The database contains all operational records: communities, water points, distribution history, maintenance, reports, audit logs, water quality tests, and user accounts.

`.env` files and secret values must be backed up separately to a secrets manager or encrypted offline store. Never include them in a database dump.

---

## 2. Backup schedule

| Frequency | Retention | Method |
|---|---|---|
| Daily full dump | 30 days | `mysqldump` or managed-service snapshot |
| Weekly full dump | 12 weeks | Same as daily, stored in a separate path |
| Monthly full dump | 12 months | Retained for annual audit and legal purposes |
| Pre-migration snapshot | Until the next migration is verified | Taken manually before every `npm run db:migrate` run |

Adjust the daily retention window to match the organisation's legal requirements.
In Ethiopia, review applicable data-protection guidance and community bylaws before choosing a retention window.

---

## 3. How to take a backup

```bash
# Replace the capitalised placeholders with real values.
mysqldump \
  --host=DB_HOST \
  --port=DB_PORT \
  --user=DB_USER \
  --password=DB_PASSWORD \
  --single-transaction \
  --routines \
  --triggers \
  --set-gtid-purged=OFF \
  wello_water \
  | gzip > "wello_water_$(date +%Y%m%d_%H%M%S).sql.gz"
```

`--single-transaction` ensures a consistent snapshot without locking tables for the full duration of the dump.
Verify that the resulting file is not empty and that its size is consistent with previous dumps.

### Checksum every backup

```bash
sha256sum wello_water_20XX_XXXXXX.sql.gz > wello_water_20XX_XXXXXX.sql.gz.sha256
```

Store the checksum file alongside the dump. Verify it before every restore.

---

## 4. How to restore

> **Stop the API** before restoring to avoid partial reads during the restore.

```bash
# 1. Verify the checksum.
sha256sum --check wello_water_BACKUP.sql.gz.sha256

# 2. Create a new target database if restoring to a fresh server.
mysql -u DB_USER -p -e "CREATE DATABASE wello_water CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"

# 3. Restore.
gunzip -c wello_water_BACKUP.sql.gz | mysql -u DB_USER -p wello_water

# 4. Verify the schema by running the migration check.
cd server && npm run db:migrate

# 5. Restart the API.
npm run dev
```

### Quarterly restore rehearsal

Pick one weekly backup and restore it into an isolated database (a different schema name or a separate server).
Run `npm run db:migrate` and `npm run test:migrations` against the restored database.
Record the start time, finish time, and any errors. Keep the record for the organisation's audit trail.
A successful `mysqldump` command alone is not proof of a usable backup.

---

## 5. Pre-migration backup checklist

Before running `npm run db:migrate` on production:

- [ ] Take a full dump using the command in section 3.
- [ ] Verify the dump file size is non-zero and the checksum is recorded.
- [ ] Run `npm run test:migrations` against a staging copy of the database.
- [ ] Confirm the migration is reversible or that the data can be restored from the dump.
- [ ] Keep the dump until the next migration is confirmed stable.

---

## 6. Data retention policy

### Operational history — never pruned automatically

The following records are append-only by design and are never deleted by the application or the `npm run db:retention` job:

- Audit logs (`audit_logs`)
- Water-level measurements (`water_level_measurements`)
- Water quality test records (`water_quality_inspections`)
- Water point inspection checklists (`water_point_inspections`)
- Distribution records (`distribution_records`)
- Maintenance records (`maintenance_records`)
- Spare-part usage (`spare_part_usages`)
- Report workflow history (`report_histories`)
- Community reports (`community_reports`) — deleted only by an explicit admin action with an audit entry

Retain these records for at least seven years or as required by applicable law and community bylaws.

### Housekeeping records — eligible for pruning

The `npm run db:retention` command prunes eligible rows on a dry-run basis. Pass `--apply` to delete them.

| Record type | Default retention | Minimum | Environment variable |
|---|---|---|---|
| Read notifications | 365 days after `readAt` | 90 days | `NOTIFICATION_RETENTION_DAYS` |
| Used or expired password-reset tokens | 30 days after `usedAt` or `expiresAt` | 7 days | `RESET_TOKEN_RETENTION_DAYS` |

Unread notifications are never pruned.

### User accounts

User accounts are deactivated, not deleted, so that historical audit entries, report and maintenance assignments, and measurement records keep their actor reference.
If an account must be physically deleted (for example, to comply with a right-to-erasure request), consult the organisation's data officer first.
The actor columns that reference users use `SET NULL` at the database level (migration 013), so deleting a user will null-out those references without deleting the operational records themselves.

### Backup files

Delete backup files older than the retention windows in section 2 from the backup storage location.
Never delete a backup that is the last remaining copy for a given month.

---

## 7. Environment variables for backup jobs

Add these to the hosting environment for automated backup scripts:

```
DB_BACKUP_PATH=/var/backups/wello-water
DB_BACKUP_KEEP_DAILY=30
DB_BACKUP_KEEP_WEEKLY=12
DB_BACKUP_KEEP_MONTHLY=12
```

These variables are not used by the API process itself; they are conventions for the backup script.

---

## 8. Contacts and escalation

Fill in before production deployment:

| Role | Name | Contact |
|---|---|---|
| Database administrator | | |
| Organisation data officer | | |
| Technical lead | | |
| Community committee chair | | |

In the event of data loss, stop the API immediately, assess the last verified backup, follow the restoration procedure in section 4, and notify the data officer and committee chair within 24 hours.
