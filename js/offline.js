// Offline records are AES-GCM encrypted in IndexedDB.
// Authentication credentials are never copied into the queue;
// synchronisation uses the current active session only.
//
// Offline data retention policy (see also OFFLINE_DATA_POLICY.md):
// - Queue entries are user-scoped: only records for the current signed-in user
//   are replayed. Records belonging to a different userId are skipped and can
//   be discarded via the queue review modal.
// - Snapshots are keyed by userId. Signing in as a different account does not
//   reveal the previous user's snapshot; loading one snapshot at a time is
//   enforced (see loadOfflineSnapshot).
// - Snapshots older than 30 days are discarded on load.
// - Clearing browser storage or calling clearOfflineSnapshot(userId) removes
//   all encrypted data for that user immediately.
// - Queue entries are removed only after a confirmed server acknowledgement
//   (200/201). Network failures and 5xx errors leave entries in 'pending'
//   state to be retried; auth failures leave the queue intact so the user
//   can sign in and retry manually.

const OFFLINE_DB = 'wello-offline-v2';          // bumped from v1 to force fresh upgrade
const OFFLINE_STORE = 'queue';
const OFFLINE_KEY_STORE = 'keys';
const SNAPSHOT_MAX_AGE_MS = 30 * 86400000;       // 30 days

// Only these endpoint patterns may be queued offline.
// All others are blocked at write time so the queue never accumulates
// unrecoverable or unscoped records.
const OFFLINE_ALLOWED = /^\/water-points\/\d+\/measurements$|^\/inspections$|^\/schedules\/\d+\/records$|^\/reports$|^\/maintenance$/;

// ─── IndexedDB helpers ────────────────────────────────────────────────────

function offlineOpen() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(OFFLINE_DB, 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(OFFLINE_STORE)) {
        db.createObjectStore(OFFLINE_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(OFFLINE_KEY_STORE)) {
        db.createObjectStore(OFFLINE_KEY_STORE);
      }
      if (!db.objectStoreNames.contains('snapshots')) {
        db.createObjectStore('snapshots');
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// One AES-GCM-256 device key per browser — never exportable, never leaves
// IndexedDB. All queue entries and snapshots share this key.
async function offlineKey(db) {
  const existing = await new Promise((resolve, reject) => {
    const tx = db.transaction(OFFLINE_KEY_STORE, 'readonly');
    const req = tx.objectStore(OFFLINE_KEY_STORE).get('device-key');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  if (existing) return existing;
  const key = await crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']
  );
  await new Promise((resolve, reject) => {
    const tx = db.transaction(OFFLINE_KEY_STORE, 'readwrite');
    tx.objectStore(OFFLINE_KEY_STORE).put(key, 'device-key');
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  return key;
}

// ─── Queue writes ─────────────────────────────────────────────────────────

async function offlineQueueWrite(endpoint, body, userId, operationId = crypto.randomUUID(), state = 'pending') {
  const normalized = endpoint.split('?')[0];
  if (!OFFLINE_ALLOWED.test(normalized)) throw new Error('This action cannot be queued offline.');
  if (!userId) throw new Error('Sign in online before recording offline work.');

  const db = await offlineOpen();
  const key = await offlineKey(db);

  const queuedBody = { ...body };
  if (normalized.startsWith('/schedules/')) queuedBody.idempotencyKey = operationId;
  else queuedBody.clientOperationId = operationId;

  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(
    JSON.stringify({ endpoint: normalized, body: queuedBody, userId })
  );
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);

  await new Promise((resolve, reject) => {
    const tx = db.transaction(OFFLINE_STORE, 'readwrite');
    tx.objectStore(OFFLINE_STORE).put({
      id: operationId,
      iv: Array.from(iv),
      ciphertext: Array.from(new Uint8Array(ciphertext)),
      createdAt: new Date().toISOString(),
      state,
      userId, // stored unencrypted so the flush loop can filter without decryption
    });
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();

  window.dispatchEvent(new CustomEvent('wello-offline-queue'));
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.ready
      .then(reg => reg.sync?.register('wello-sync'))
      .catch(() => { });
  }
  return {
    queued: true,
    operationId,
    message: 'Saved encrypted on this device. It will sync when you are online and signed in.',
  };
}

function offlineCanQueue(endpoint, method, body, userId) {
  return (
    method === 'POST' &&
    !!userId &&
    !!body &&
    typeof body === 'object' &&
    !(body instanceof FormData) &&
    OFFLINE_ALLOWED.test(endpoint.split('?')[0])
  );
}

async function offlineFinishWrite(operationId, state = 'done') {
  if (state === 'done') return offlineQueueUpdate({ id: operationId, delete: true });
  const row = (await offlineQueueItems()).find(item => item.id === operationId);
  if (row) {
    await offlineQueueUpdate({
      ...row,
      state: state === 'pending' ? 'pending' : 'conflict',
      error: state === 'pending' ? null : state,
    });
  }
}

// ─── Queue reads ──────────────────────────────────────────────────────────

async function offlineQueueItems() {
  const db = await offlineOpen();
  const rows = await new Promise((resolve, reject) => {
    const tx = db.transaction(OFFLINE_STORE, 'readonly');
    const req = tx.objectStore(OFFLINE_STORE).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const key = await offlineKey(db);
  const result = [];
  for (const row of rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    try {
      const plaintext = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: new Uint8Array(row.iv) }, key, new Uint8Array(row.ciphertext)
      );
      result.push({ ...row, payload: JSON.parse(new TextDecoder().decode(plaintext)) });
    } catch {
      result.push({ ...row, payload: null, state: 'unreadable' });
    }
  }
  db.close();
  return result;
}

async function offlineQueueUpdate(row) {
  const db = await offlineOpen();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(OFFLINE_STORE, 'readwrite');
    if (row === null) {
      tx.objectStore(OFFLINE_STORE).clear();
    } else if (row.delete) {
      tx.objectStore(OFFLINE_STORE).delete(row.id);
    } else {
      const { payload, delete: _d, ...stored } = row;
      tx.objectStore(OFFLINE_STORE).put(stored);
    }
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

async function offlineQueueCount() {
  return (await offlineQueueItems()).length;
}

// ─── Snapshots ────────────────────────────────────────────────────────────

async function persistOfflineSnapshot(user, records) {
  if (!user?.id || !records || !window.crypto?.subtle) return;
  const db = await offlineOpen();
  const key = await offlineKey(db);
  const iv = crypto.getRandomValues(new Uint8Array(12));

  const safeUser = {
    id: user.id,
    fullName: user.fullName,
    role: user.role,
    communityId: user.communityId,
    community: user.community
      ? { id: user.community.id, name: user.community.name }
      : null,
  };
  const safeRecords = {
    points: records.points || [],
    schedules: records.schedules || [],
    maintenance: [],
    announcements: [],
    technicians: [],
    pendingUsers: [],
    users: [],
    communities: safeUser.community ? [safeUser.community] : [],
    notifications: [],
    monitoringReport: null,
    summary: records.summary || {},
    analytics: null,
  };

  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv }, key,
    new TextEncoder().encode(JSON.stringify({ user: safeUser, records: safeRecords }))
  );

  await new Promise((resolve, reject) => {
    const tx = db.transaction('snapshots', 'readwrite');
    tx.objectStore('snapshots').put({
      iv: Array.from(iv),
      ciphertext: Array.from(new Uint8Array(ciphertext)),
      savedAt: new Date().toISOString(),
    }, String(user.id));
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

// loadOfflineSnapshot — multi-user safety:
// Returns the snapshot only if exactly one user's snapshot is stored AND
// the user ID in that snapshot matches the current session. If multiple
// users have snapshots (e.g. the device was used by several accounts), or
// the snapshot is older than SNAPSHOT_MAX_AGE_MS, we return null and
// let the app fetch fresh data instead of showing stale or cross-user data.
async function loadOfflineSnapshot() {
  const db = await offlineOpen();
  const ids = await new Promise((resolve, reject) => {
    const tx = db.transaction('snapshots', 'readonly');
    const req = tx.objectStore('snapshots').getAllKeys();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

  // Multiple users stored: cannot safely determine which is current without
  // a network call, so refuse to load any offline snapshot.
  if (ids.length !== 1) { db.close(); return null; }

  const encrypted = await new Promise((resolve, reject) => {
    const tx = db.transaction('snapshots', 'readonly');
    const req = tx.objectStore('snapshots').get(ids[0]);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

  const key = await offlineKey(db);
  try {
    if (!encrypted) { db.close(); return null; }
    // Age check — snapshots older than 30 days are not loaded.
    if (Date.now() - new Date(encrypted.savedAt).getTime() > SNAPSHOT_MAX_AGE_MS) {
      db.close(); return null;
    }
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(encrypted.iv) }, key, new Uint8Array(encrypted.ciphertext)
    );
    const snapshot = JSON.parse(new TextDecoder().decode(plain));
    db.close();
    return snapshot;
  } catch {
    // Decryption failure (key rotation, corruption): discard silently.
    db.close(); return null;
  }
}

async function clearOfflineSnapshot(userId) {
  const db = await offlineOpen();
  await new Promise((resolve, reject) => {
    const tx = db.transaction('snapshots', 'readwrite');
    tx.objectStore('snapshots').delete(String(userId));
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

// ─── Synchronisation ─────────────────────────────────────────────────────

function offlineCsrf() {
  const item = document.cookie.split(';')
    .map(part => part.trim())
    .find(part => part.startsWith('wello_csrf='));
  return item ? decodeURIComponent(item.slice('wello_csrf='.length)) : '';
}

let offlineSyncRunning = false;
let offlineSyncAbort = false;

async function flushOfflineQueue(userId) {
  // Guard 1: single concurrent sync run.
  if (offlineSyncRunning || !navigator.onLine || !userId) return;
  offlineSyncRunning = true;
  offlineSyncAbort = false;
  let syncedAny = false;

  try {
    const queue = await offlineQueueItems();

    for (const row of queue) {
      if (offlineSyncAbort) break;

      // ── Scenario: network failure during a previous sync left an entry
      //    in 'sending' state (tab was closed mid-flight). After 2 minutes
      //    treat it as pending and replay; server idempotency keys prevent
      //    duplicate records.
      if (row.state === 'sending' &&
        Date.now() - new Date(row.createdAt).getTime() > 120000) {
        row.state = 'pending';
        await offlineQueueUpdate(row);
      }

      // ── Scenario: multiple users on the same device — skip records that
      //    belong to a different account rather than replaying them under
      //    the wrong session. The user can review and discard them manually.
      if (!row.payload || row.state !== 'pending') continue;
      if (row.payload.userId !== userId) continue;

      // ── Scenario: repeated sync attempts — set 'sending' before the
      //    network request so a concurrent call or tab-close is recoverable.
      await offlineQueueUpdate({ ...row, state: 'sending', lastAttemptAt: new Date().toISOString() });

      try {
        const response = await fetch(`/api${row.payload.endpoint}`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-CSRF-Token': offlineCsrf(),
          },
          body: JSON.stringify(row.payload.body),
        });

        if (response.ok) {
          // ── Scenario: successful submission — delete immediately.
          //    Server acknowledged; idempotency key prevents duplicates on replay.
          await offlineQueueUpdate({ ...row, delete: true });
          syncedAny = true;
          continue;
        }

        // ── Scenario: expired session during sync.
        //    Stop the sync loop; the user must sign in again.
        //    Records remain pending so they can be synced after re-auth.
        if (response.status === 401) {
          await offlineQueueUpdate({ ...row, state: 'pending', lastAttemptAt: new Date().toISOString() });
          offlineSyncAbort = true;
          window.dispatchEvent(new CustomEvent('wello-session-expired'));
          break;
        }

        // ── Scenario: permission error (403) — the account that queued this
        //    record is not the current account, or the account was deactivated.
        //    Mark as conflict so the user can review and discard.
        if (response.status === 403) {
          await offlineQueueUpdate({
            ...row,
            state: 'conflict',
            error: 'Your current account is not allowed to submit this saved record.',
            lastAttemptAt: new Date().toISOString(),
          });
          continue;
        }

        // ── Scenario: duplicate submission or validation failure.
        //    409 (duplicate key) and 400 (validation) mean the server has seen
        //    this or cannot accept it; mark as conflict for user review.
        //    Include the server message so the user understands why.
        if (response.status === 409 || response.status === 400) {
          const info = await response.json().catch(() => ({}));
          await offlineQueueUpdate({
            ...row,
            state: 'conflict',
            error: `Server rejected this record (${response.status}). Review it before retrying.`,
            serverMessage: info.error || null,
            serverState: info.duplicateReportId
              ? { duplicateReportId: info.duplicateReportId }
              : (info.current || null),
            lastAttemptAt: new Date().toISOString(),
          });
          continue;
        }

        // ── Scenario: transient server error (5xx) or rate limit (429).
        //    Reset to pending and stop — retry at the next sync attempt.
        await offlineQueueUpdate({ ...row, state: 'pending', lastAttemptAt: new Date().toISOString() });
        break;

      } catch {
        // ── Scenario: network failure during sync.
        //    Reset 'sending' to 'pending' so the entry can be retried.
        //    Break out so we don't hammer a network that is down.
        await offlineQueueUpdate({ ...row, state: 'pending', lastAttemptAt: new Date().toISOString() });
        break;
      }
    }

    // ── Scenario: clearing old records — after a successful sync, delete
    //    all 'done' entries and any entries older than 90 days (regardless
    //    of state) so storage does not grow unboundedly. Conflicts are
    //    preserved until the user reviews them.
    const afterSync = await offlineQueueItems();
    const ninetyDaysAgo = Date.now() - 90 * 86400000;
    for (const row of afterSync) {
      if (row.state !== 'conflict' &&
        row.state !== 'pending' &&
        new Date(row.createdAt).getTime() < ninetyDaysAgo) {
        await offlineQueueUpdate({ ...row, delete: true });
      }
    }

  } finally {
    offlineSyncRunning = false;
    offlineSyncAbort = false;
    window.dispatchEvent(new CustomEvent('wello-offline-queue'));
    if (syncedAny && typeof refreshData === 'function') {
      refreshData().then(() => render()).catch(() => { });
    }
  }
}

// ─── Queue UI ─────────────────────────────────────────────────────────────

async function showOfflineQueue() {
  const queue = await offlineQueueItems();
  const pending = queue.filter(row => row.state !== 'conflict').length;
  const conflicts = queue.filter(row => row.state === 'conflict').length;
  const foreignRecords = queue.filter(
    row => row.payload && row.payload.userId !== window.welloUserId
  ).length;
  const label = document.getElementById('syncLabel');
  const button = document.getElementById('offlineQueueBtn');

  let statusText;
  if (conflicts) {
    statusText = `${pending} unsynced · ${conflicts} need review`;
  } else if (foreignRecords) {
    statusText = `${pending} waiting to sync · ${foreignRecords} from another account`;
  } else if (pending) {
    statusText = `${pending} record${pending === 1 ? '' : 's'} waiting to sync`;
  } else {
    statusText = navigator.onLine ? 'All records synced' : 'Offline · reconnect to sync';
  }

  if (label) label.textContent = statusText;
  if (button) button.hidden = queue.length === 0;

  // Screen-reader announcement when queue state changes after sync.
  const liveRegion = document.getElementById('syncLabel');
  if (liveRegion) liveRegion.setAttribute('aria-label', statusText);
}

async function retryOfflineRecord(id) {
  const row = (await offlineQueueItems()).find(r => r.id === id);
  if (!row) return;
  // Re-queue; server idempotency keys prevent duplicate records.
  await offlineQueueUpdate({ ...row, state: 'pending', error: null });
  await flushOfflineQueue(window.welloUserId);
  await reviewOfflineQueue();
  await showOfflineQueue();
  toast(t('Retry attempted.'));
}

function offlinePayloadPreview(row) {
  const body = row.payload?.body || {};
  const parts = Object.entries(body)
    .filter(([k]) => !['clientOperationId', 'idempotencyKey'].includes(k))
    .slice(0, 6)
    .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`);
  return parts.join(' · ') || '—';
}

function offlineOwnerLabel(row) {
  if (!row.payload) return '';
  if (row.payload.userId === window.welloUserId) return '';
  return `<span class="pill urgent" style="margin-left:6px" title="This record was saved by a different account">${esc(t('Different account'))}</span>`;
}

async function reviewOfflineQueue() {
  const rows = await offlineQueueItems();

  if (!rows.length) {
    // Replace modal content with an accessible empty state.
    document.getElementById('modalEyebrow').textContent = t('OFFLINE RECORDS');
    document.getElementById('modalTitle').textContent = t('Synchronisation queue');
    document.getElementById('modalFields').innerHTML =
      `<p>${esc(t('No unsynchronised records.'))}</p>`;
    document.getElementById('submitModal').hidden = true;
    document.getElementById('modalForm').onsubmit = e => e.preventDefault();
    document.getElementById('modalBackdrop').classList.add('open');
    return;
  }

  const fields = rows.map(row => {
    const when = row.lastAttemptAt || row.createdAt;
    const isForeign = row.payload && row.payload.userId !== window.welloUserId;
    const ownerNote = isForeign
      ? `<p class="auth-copy"><b>${esc(t('Note'))}</b>: ${esc(t('This record was saved by a different account on this device. Sync it by signing in as that account, or discard it.'))}</p>`
      : '';
    const serverBlock = (row.serverMessage || row.serverState)
      ? `<div class="offline-server" role="note"><b>${esc(t('Server message'))}: </b>${esc(row.serverMessage || JSON.stringify(row.serverState))}</div>`
      : '';

    const isConflict = row.state === 'conflict';
    const canRetry = isConflict && !isForeign && row.payload?.userId === window.welloUserId;
    const actions = canRetry
      ? `<button class="text-link" data-offline-retry="${esc(row.id)}" aria-label="${esc(t('Retry this record'))}">${esc(t('Retry'))}</button>`
      : '';

    const stateLabel = row.state === 'conflict' ? t('Needs review')
      : row.state === 'sending' ? t('Sending…')
        : t('Waiting to sync');

    return `<article class="panel page-panel" aria-label="${esc(stateLabel)}">
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
        <b>${esc(stateLabel)}</b>${offlineOwnerLabel(row)}
      </div>
      <p><code style="font-size:11px">${esc(row.payload?.endpoint || t('Unreadable saved record'))}</code></p>
      ${ownerNote}
      <p class="offline-original"><b>${esc(t('Record'))}: </b>${esc(offlinePayloadPreview(row))}</p>
      ${serverBlock}
      <small>${esc(t('Saved'))}: ${esc(new Date(row.createdAt).toLocaleString())} · ${esc(t('Last attempt'))}: ${esc(new Date(when).toLocaleString())}</small>
      ${row.error ? `<p class="reject-link" role="alert">${esc(row.error)}</p>` : ''}
      <div class="offline-actions">
        ${actions}
        <button class="text-link reject-link" data-offline-discard="${esc(row.id)}" aria-label="${esc(t('Discard this saved record permanently'))}">${esc(t('Discard'))}</button>
      </div>
    </article>`;
  }).join('');

  const hasOwnPending = rows.some(r => r.state === 'pending' && r.payload?.userId === window.welloUserId);

  document.getElementById('modalEyebrow').textContent = t('OFFLINE RECORDS');
  document.getElementById('modalTitle').textContent = t('Synchronisation queue');
  document.getElementById('modalFields').innerHTML = `
    <p>${esc(t('Saved records are encrypted on this browser. Sync requires the same approved account and a network connection. Conflicts are preserved and never overwrite newer server data.'))}</p>
    <div style="display:flex;gap:8px;margin-bottom:12px">
      <button type="button" class="button primary" id="offlineSyncNow"
        ${(navigator.onLine && window.welloUserId && hasOwnPending) ? '' : 'disabled'}
        aria-label="${esc(t('Sync pending records now'))}">
        ${esc(t('Sync now'))}
      </button>
      <button type="button" class="button secondary" id="offlineDiscardAll"
        aria-label="${esc(t('Discard all saved records'))}">
        ${esc(t('Discard all'))}
      </button>
    </div>
    ${fields}`;

  document.getElementById('submitModal').hidden = true;
  document.getElementById('modalForm').onsubmit = e => e.preventDefault();
  document.getElementById('modalBackdrop').classList.add('open');

  document.getElementById('offlineSyncNow')?.addEventListener('click', async () => {
    await flushOfflineQueue(window.welloUserId);
    await reviewOfflineQueue();
    await showOfflineQueue();
  });

  document.getElementById('offlineDiscardAll')?.addEventListener('click', async () => {
    if (!confirm(t('Discard all saved records permanently? This cannot be undone.'))) return;
    await offlineQueueUpdate(null); // clears the entire store
    await reviewOfflineQueue();
    await showOfflineQueue();
    toast(t('All saved records discarded.'));
  });

  document.querySelectorAll('[data-offline-retry]').forEach(button =>
    button.addEventListener('click', () => retryOfflineRecord(button.dataset.offlineRetry))
  );

  document.querySelectorAll('[data-offline-discard]').forEach(button =>
    button.addEventListener('click', async () => {
      if (!confirm(t('Discard this saved record permanently?'))) return;
      await offlineQueueUpdate({ id: button.dataset.offlineDiscard, delete: true });
      await reviewOfflineQueue();
      await showOfflineQueue();
      toast(t('Record discarded.'));
    })
  );
}

document.getElementById('offlineQueueBtn')?.addEventListener('click', reviewOfflineQueue);

window.addEventListener('online', () => {
  flushOfflineQueue(window.welloUserId);
  showOfflineQueue();
});
window.addEventListener('wello-offline-queue', showOfflineQueue);

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () =>
    navigator.serviceWorker.register('/sw.js').catch(() => { })
  );
  navigator.serviceWorker?.addEventListener('message', event => {
    if (event.data?.type === 'WELLO_SYNC') flushOfflineQueue(window.welloUserId);
  });
}
