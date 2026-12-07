# Offline Data Policy

This document describes how the Wollo Water application stores, uses,
and removes data on a user's device when no network connection is available.

---

## What is stored

Two types of encrypted data are stored in the browser's IndexedDB:

| Type | Contents | Key |
|---|---|---|
| **Offline snapshot** | Read-only copy of water points, schedules, and dashboard summary. Never includes passwords or session tokens. | Signed-in user ID |
| **Queue entries** | Write operations queued while offline (measurements, inspections, records, reports, maintenance). Each entry includes the API endpoint, request body, and the user ID that created it. | Random UUID |

All data uses **AES-GCM 256-bit** encryption with a device key stored in
IndexedDB that is never exportable. The key is generated once per browser.

---

## User scoping on shared devices

- Each snapshot is keyed by the user's numeric account ID.
- If more than one user's snapshot is stored, `loadOfflineSnapshot` refuses
  to load any snapshot and falls back to online mode — the wrong snapshot
  is never shown to a different account.
- Queue entries carry the `userId` of the account that created them.
  During sync, only entries for the current signed-in user are replayed.
  Entries from other accounts are skipped and shown in the queue review
  modal with a "Different account" label for manual review or discard.

---

## Retention periods

| Data | When removed |
|---|---|
| Offline snapshot | Discarded if older than **30 days** when loaded |
| Pending queue entries | Removed after server acknowledges (HTTP 200/201) |
| Conflict entries | Kept until manually discarded by the user |
| All entries (any state) | Automatically removed after **90 days** from creation |

---

## Synchronisation scenarios and behaviour

| Scenario | Behaviour |
|---|---|
| **Network failure during sync** | Entry reset to `pending`; sync loop stops and retries on next `online` event |
| **Expired session during sync** | Sync stops immediately; `wello-session-expired` event fires; user is redirected to sign-in; entries remain `pending` for retry after sign-in |
| **Duplicate submission (409)** | Entry marked `conflict` with the server message; never retried automatically; user must review and discard |
| **Validation failure (400)** | Entry marked `conflict`; user must review |
| **Permission denied (403)** | Entry marked `conflict` with explanation; happens when the account that queued the record is no longer active or is a different account |
| **Multiple users on one device** | Entries from other users are skipped during sync; shown in queue review modal with "Different account" label |
| **Repeated sync attempts** | Entries are set to `sending` before the network request; if the tab is closed mid-flight, entries revert to `pending` after 2 minutes and are retried safely thanks to idempotency keys |
| **Conflicting records** | Conflict entries are preserved alongside the server message so the user can compare and decide; they never silently overwrite server data |
| **Clearing old records** | After each successful sync, entries older than 90 days (non-conflict, non-pending) are deleted automatically |

---

## How users can clear offline data

- **Discard one entry** — open the Offline Queue panel (footer button) and
  click Discard next to the entry.
- **Discard all entries** — click Discard all in the Offline Queue panel.
- **Clear the snapshot** — signing out clears the snapshot for that user via
  `clearOfflineSnapshot(userId)`.
- **Clear everything** — clearing browser site data (`Manage storage` in browser
  settings) removes IndexedDB including the encryption key. After this, all
  queued entries are unrecoverable.

---

## What is never stored offline

- Passwords or session tokens
- Full user lists or admin data
- Audit logs
- Water quality verification details
- Other users' community records

---

## Relationship to BACKUP_AND_RETENTION.md

This policy covers client-side browser storage only.
For server-side database retention, backup schedules, and legal data obligations,
see [BACKUP_AND_RETENTION.md](BACKUP_AND_RETENTION.md).

---

## Retention periods

| Data | Removed when |
|---|---|
| Offline snapshot | Older than **30 days** at load time |
| Pending queue entries | Server acknowledges (HTTP 200/201) |
| Conflict entries | User manually discards from the queue review modal |
| All entries (any state) | Automatically after **90 days** from creation date |

---

## Synchronisation scenarios

| Scenario | Behaviour |
|---|---|
| Network failure during sync | Entry reset to `pending`; loop stops; retried on next `online` event |
| Expired session | Sync stops; user redirected to sign-in; entries stay `pending` |
| Duplicate (409) | Entry marked `conflict` with server message; user must review |
| Validation failure (400) | Entry marked `conflict`; user must review |
| Permission denied (403) | Entry marked `conflict` with explanation |
| Multiple users on one device | Other users' entries skipped; shown with "Different account" label |
| Repeated sync attempts | Entry set to `sending` before the request; reverts to `pending` after 2 min if tab closes mid-flight; idempotency keys prevent duplicate records |
| Conflicting records | Preserved alongside server message; never silently overwrite server data |
| Clearing old records | After each sync, entries older than 90 days (non-conflict) are deleted |

---

## How users clear offline data

- **One entry** — Offline Queue panel → Discard.
- **All entries** — Offline Queue panel → Discard all.
- **Snapshot** — Signing out removes the snapshot for that user.
- **Everything** — Browser site-data clear removes IndexedDB including the
  encryption key; all queued entries become unrecoverable.

---

## What is never stored offline

Passwords, session tokens, full user lists, admin data, audit logs,
water quality verification details, or records belonging to other communities.

---

## Relationship to server-side retention

This policy covers client-side browser storage only.
For server-side database retention and backup schedules see
[BACKUP_AND_RETENTION.md](BACKUP_AND_RETENTION.md).
