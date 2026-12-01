// Offline records are AES-GCM encrypted in IndexedDB. Authentication credentials
// are never copied into the queue; synchronization uses the current session.
const OFFLINE_DB = 'wello-offline-v1';
const OFFLINE_STORE = 'queue';
const OFFLINE_KEY_STORE = 'keys';
const OFFLINE_ALLOWED = /^\/water-points\/\d+\/measurements$|^\/inspections$|^\/schedules\/\d+\/records$|^\/reports$|^\/maintenance$/;

function offlineOpen() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(OFFLINE_DB, 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(OFFLINE_STORE)) db.createObjectStore(OFFLINE_STORE, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(OFFLINE_KEY_STORE)) db.createObjectStore(OFFLINE_KEY_STORE);
      if (!db.objectStoreNames.contains('snapshots')) db.createObjectStore('snapshots');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function offlineKey(db) {
  const existing = await new Promise((resolve, reject) => {
    const tx = db.transaction(OFFLINE_KEY_STORE, 'readonly');
    const req = tx.objectStore(OFFLINE_KEY_STORE).get('device-key');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  if (existing) return existing;
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  await new Promise((resolve, reject) => {
    const tx = db.transaction(OFFLINE_KEY_STORE, 'readwrite');
    tx.objectStore(OFFLINE_KEY_STORE).put(key, 'device-key');
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  return key;
}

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
  const plaintext = new TextEncoder().encode(JSON.stringify({ endpoint: normalized, body: queuedBody, userId }));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
  await new Promise((resolve, reject) => {
    const tx = db.transaction(OFFLINE_STORE, 'readwrite');
    tx.objectStore(OFFLINE_STORE).put({ id: operationId, iv: Array.from(iv), ciphertext: Array.from(new Uint8Array(ciphertext)), createdAt: new Date().toISOString(), state });
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  window.dispatchEvent(new CustomEvent('wello-offline-queue'));
  if('serviceWorker' in navigator)navigator.serviceWorker.ready.then(registration=>registration.sync?.register('wello-sync')).catch(()=>{});
  return { queued: true, operationId, message: 'Saved encrypted on this device. It will sync when you are online and signed in.' };
}

function offlineCanQueue(endpoint, method, body, userId) {
  return method === 'POST' && !!userId && !!body && typeof body === 'object' && !(body instanceof FormData) && OFFLINE_ALLOWED.test(endpoint.split('?')[0]);
}

async function offlineFinishWrite(operationId, state = 'done') {
  if (state === 'done') return offlineQueueUpdate({ id: operationId, delete: true });
  const row = (await offlineQueueItems()).find(item => item.id === operationId);
  if (row) await offlineQueueUpdate({ ...row, state: state === 'pending' ? 'pending' : 'conflict', error: state === 'pending' ? null : state });
}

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
  for (const row of rows.sort((a,b)=>a.createdAt.localeCompare(b.createdAt))) {
    try {
      const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(row.iv) }, key, new Uint8Array(row.ciphertext));
      result.push({ ...row, payload: JSON.parse(new TextDecoder().decode(plaintext)) });
    } catch { result.push({ ...row, payload: null, state: 'unreadable' }); }
  }
  db.close();
  return result;
}

async function offlineQueueUpdate(row) {
  const db = await offlineOpen();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(OFFLINE_STORE, 'readwrite');
    if (row === null) tx.objectStore(OFFLINE_STORE).clear();
    else if (row.delete) tx.objectStore(OFFLINE_STORE).delete(row.id);
    else {const {payload,delete:shouldDelete,...stored}=row;tx.objectStore(OFFLINE_STORE).put(stored);}
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

async function offlineQueueCount() { return (await offlineQueueItems()).length; }

async function persistOfflineSnapshot(user, records) {
  if (!user?.id || !records || !window.crypto?.subtle) return;
  const db = await offlineOpen();
  const key = await offlineKey(db);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const safeUser = { id: user.id, fullName: user.fullName, role: user.role, communityId: user.communityId, community: user.community?{id:user.community.id,name:user.community.name}:null };
  const safeRecords={points:records.points||[],schedules:records.schedules||[],maintenance:[],announcements:[],technicians:[],pendingUsers:[],users:[],communities:safeUser.community?[safeUser.community]:[],notifications:[],monitoringReport:null,summary:records.summary||{},analytics:null};
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify({ user: safeUser, records:safeRecords })));
  await new Promise((resolve, reject) => {
    const tx = db.transaction('snapshots', 'readwrite');
    tx.objectStore('snapshots').put({ iv: Array.from(iv), ciphertext: Array.from(new Uint8Array(ciphertext)), savedAt: new Date().toISOString() }, String(user.id));
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

async function loadOfflineSnapshot() {
  const db = await offlineOpen();
  const ids = await new Promise((resolve, reject) => {
    const tx = db.transaction('snapshots', 'readonly');
    const req = tx.objectStore('snapshots').getAllKeys();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  if (ids.length !== 1) { db.close(); return null; }
  const encrypted = await new Promise((resolve, reject) => {
    const tx = db.transaction('snapshots', 'readonly');
    const req = tx.objectStore('snapshots').get(ids[0]);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const key = await offlineKey(db);
  try {
    if(!encrypted||Date.now()-new Date(encrypted.savedAt).getTime()>30*86400000){db.close();return null;}
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(encrypted.iv) }, key, new Uint8Array(encrypted.ciphertext));
    const snapshot = JSON.parse(new TextDecoder().decode(plain));
    db.close();
    return snapshot;
  } catch { db.close(); return null; }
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

function offlineCsrf() {
  const item = document.cookie.split(';').map(part => part.trim()).find(part => part.startsWith('wello_csrf='));
  return item ? decodeURIComponent(item.slice('wello_csrf='.length)) : '';
}

let offlineSyncRunning = false;
async function flushOfflineQueue(userId) {
  if (offlineSyncRunning || !navigator.onLine || !userId) return;
  offlineSyncRunning = true;
  let syncedAny=false;
  try {
    const queue = await offlineQueueItems();
    for (const row of queue) {
      // Recover a write whose tab disappeared while waiting for a response.
      // Replaying is safe because every supported endpoint has a unique operation key.
      if (row.state === 'sending' && Date.now() - new Date(row.createdAt).getTime() > 120000) {
        row.state = 'pending';
        await offlineQueueUpdate(row);
      }
      if (!row.payload || row.state !== 'pending' || row.payload.userId !== userId) continue;
      try {
        const response = await fetch(`/api${row.payload.endpoint}`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': offlineCsrf() }, body: JSON.stringify(row.payload.body) });
        if (response.ok) {await offlineQueueUpdate({ ...row, delete: true });syncedAny=true;}
        else if (response.status === 401) break;
        else if (response.status === 403) await offlineQueueUpdate({ ...row, state: 'conflict', error: 'Your current account is not allowed to submit this saved record.', lastAttemptAt: new Date().toISOString() });
        else if (response.status === 409 || response.status === 400) {
          const info = await response.json().catch(() => ({}));
          await offlineQueueUpdate({ ...row, state: 'conflict', error: `Server rejected this record (${response.status}). Review it before retrying.`, serverMessage: info.error || null, serverState: info.duplicateReportId ? { duplicateReportId: info.duplicateReportId } : (info.current || null), lastAttemptAt: new Date().toISOString() });
        }
        else break;
      } catch { break; }
    }
  } finally {
    offlineSyncRunning = false;
    window.dispatchEvent(new CustomEvent('wello-offline-queue'));
    if(syncedAny&&typeof refreshData==='function')refreshData().then(()=>render()).catch(()=>{});
  }
}

async function showOfflineQueue() {
  const queue = await offlineQueueItems();
  const pending = queue.filter(row => row.state !== 'conflict').length;
  const conflicts = queue.filter(row => row.state === 'conflict').length;
  const label = document.getElementById('syncLabel');
  const button=document.getElementById('offlineQueueBtn');
  if (label) label.textContent = conflicts ? `${pending} unsynced · ${conflicts} need review` : pending ? `${pending} record${pending === 1 ? '' : 's'} waiting to sync` : (navigator.onLine ? 'All records synced' : 'Offline · reconnect to sync');
  if(button)button.hidden=queue.length===0;
}

async function retryOfflineRecord(id) {
  const row = (await offlineQueueItems()).find(r => r.id === id);
  if (!row) return;
  // Re-queue the preserved operation; server-side idempotency keys prevent duplicates.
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

async function reviewOfflineQueue() {
  const rows=await offlineQueueItems();
  const fields=rows.map(row=>{
    const when = row.lastAttemptAt || row.createdAt;
    const serverBlock = row.serverMessage || row.serverState
      ? `<div class="offline-server"><b>${esc(t('Current server value'))}:</b> ${esc(row.serverMessage || JSON.stringify(row.serverState))}</div>`
      : '';
    const actions = row.state==='conflict'
      ? `<button class="text-link" data-offline-retry="${esc(row.id)}">${esc(t('Retry'))}</button>`
      : '';
    return `<article class="panel page-panel"><b>${row.state==='conflict'?esc(t('Needs review')):esc(t('Waiting to sync'))}</b><p>${esc(row.payload?.endpoint||t('Unreadable saved record'))}</p><p class="offline-original"><b>${esc(t('Original'))}:</b> ${esc(offlinePayloadPreview(row))}</p>${serverBlock}<small>${esc(t('Last attempt'))}: ${esc(new Date(when).toLocaleString())}</small>${row.error?`<p class="reject-link">${esc(row.error)}</p>`:''}<div class="offline-actions">${actions}<button class="text-link reject-link" data-offline-discard="${esc(row.id)}">${esc(t('Discard saved record'))}</button></div></article>`;
  }).join('')||`<p>${esc(t('No unsynchronized records.'))}</p>`;
  const backdrop=document.getElementById('modalBackdrop');
  document.getElementById('modalEyebrow').textContent='OFFLINE RECORDS';
  document.getElementById('modalTitle').textContent='Synchronization queue';
  document.getElementById('modalFields').innerHTML=`<p>${esc(t('Saved records are encrypted on this browser. Sync requires the same approved account and a network connection. Conflicts are preserved and never overwrite newer server data.'))}</p><button type="button" class="button secondary" id="offlineSyncNow" ${navigator.onLine&&window.welloUserId?'':'disabled'}>${esc(t('Sync now'))}</button>${fields}`;
  document.getElementById('submitModal').hidden=true;
  document.getElementById('modalForm').onsubmit=event=>event.preventDefault();
  backdrop.classList.add('open');
  document.getElementById('offlineSyncNow')?.addEventListener('click',()=>flushOfflineQueue(window.welloUserId));
  document.querySelectorAll('[data-offline-retry]').forEach(button=>button.addEventListener('click',()=>retryOfflineRecord(button.dataset.offlineRetry)));
  document.querySelectorAll('[data-offline-discard]').forEach(button=>button.addEventListener('click',async()=>{if(!confirm('Discard this saved record permanently?'))return;await offlineQueueUpdate({id:button.dataset.offlineDiscard,delete:true});await reviewOfflineQueue();await showOfflineQueue();}));
}
document.getElementById('offlineQueueBtn')?.addEventListener('click',reviewOfflineQueue);

window.addEventListener('online', () => { flushOfflineQueue(window.welloUserId);showOfflineQueue(); });
window.addEventListener('wello-offline-queue', showOfflineQueue);
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  navigator.serviceWorker?.addEventListener('message', event => { if (event.data?.type === 'WELLO_SYNC') flushOfflineQueue(window.welloUserId); });
}
