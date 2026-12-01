// Same-origin API calls use HttpOnly session cookies; JavaScript never stores the JWT.
const API_BASE = '/api';
let pendingRequests = 0;
const busyControls = new Set();

function publishRequestState() {
  window.dispatchEvent(new CustomEvent('wello-api-state', { detail: { pending: pendingRequests } }));
  if (!pendingRequests) {
    window.clearTimeout(publishRequestState.releaseTimer);
    publishRequestState.releaseTimer=window.setTimeout(()=>{
      if(pendingRequests)return;
      for (const control of busyControls) { control.disabled = false; control.removeAttribute('aria-busy'); }
      busyControls.clear();
      document.querySelectorAll('form[data-wello-pending="true"]').forEach(form=>{
        form.dataset.welloPending='false';
        form.querySelectorAll('[type="submit"]').forEach(button=>{button.disabled=false;button.removeAttribute('aria-busy')});
      });
    },0);
  }
}

document.addEventListener('submit',event=>{
  const form=event.target;
  if(!(form instanceof HTMLFormElement))return;
  if(form.dataset.welloPending==='true'){event.preventDefault();return;}
  form.dataset.welloPending='true';
  form.querySelectorAll('[type="submit"]').forEach(button=>{button.disabled=true;button.setAttribute('aria-busy','true')});
},true);

function readCookie(name) {
  const prefix = `${name}=`;
  const item = document.cookie.split(';').map(part => part.trim()).find(part => part.startsWith(prefix));
  return item ? decodeURIComponent(item.slice(prefix.length)) : '';
}

async function apiRequest(endpoint, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = { ...(options.headers || {}) };
  if (options.body !== undefined && !(options.body instanceof FormData)) headers['Content-Type'] = 'application/json';
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    const csrf = readCookie('wello_csrf');
    if (csrf) headers['X-CSRF-Token'] = csrf;
  }
  const active = document.activeElement;
  if (active instanceof HTMLButtonElement || active instanceof HTMLInputElement) {
    active.disabled = true;
    active.setAttribute('aria-busy', 'true');
    busyControls.add(active);
  }
  pendingRequests += 1;
  publishRequestState();
  let offlineOperation = null;
  try {
    let requestBody = options.body;
    // Write-ahead journal: persist an encrypted, idempotent operation before
    // sending it, so a tab close during a lost response cannot lose the write.
    if (window.offlineCanQueue?.(endpoint, method, requestBody, window.welloUserId)) {
      const operationId = crypto.randomUUID();
      const normalized = endpoint.split('?')[0];
      const queuedBody = { ...requestBody };
      if (normalized.startsWith('/schedules/')) queuedBody.idempotencyKey = operationId;
      else queuedBody.clientOperationId = operationId;
      await offlineQueueWrite(normalized, requestBody, window.welloUserId, operationId, 'sending');
      offlineOperation = operationId;
      requestBody = queuedBody;
    }
    let response;
    try {
      response = await fetch(`${API_BASE}${endpoint}`, {
        ...options,
        method,
        headers,
        credentials: 'same-origin',
        body: requestBody !== undefined && typeof requestBody !== 'string' && !(requestBody instanceof FormData)
          ? JSON.stringify(requestBody)
          : requestBody
      });
    } catch (cause) {
      if (offlineOperation) { await offlineFinishWrite(offlineOperation, 'pending'); return { queued: true, operationId: offlineOperation, message: 'Saved encrypted on this device. It will sync when you are online and signed in.' }; }
      const error = new Error('The server is unavailable. Check that the backend is running, then retry.', { cause });
      error.kind = 'network';
      throw error;
    }
    if (response.status === 204) { if (offlineOperation) await offlineFinishWrite(offlineOperation); return null; }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (offlineOperation && response.status >= 400 && response.status < 500 && response.status !== 401 && response.status !== 429) {
        await offlineFinishWrite(offlineOperation, `Server rejected this saved record (${response.status}). Review it before retrying.`);
      } else if (offlineOperation) await offlineFinishWrite(offlineOperation, 'pending');
      if (response.status === 401 && endpoint !== '/auth/login' && endpoint !== '/auth/me') {
        window.dispatchEvent(new CustomEvent('wello-session-expired'));
      }
      const friendly = window.WelloValidation?.friendlyError?.(response.status);
      const error = new Error(friendly || data.error || data.message || 'The request could not be completed. Please try again.');
      error.status = response.status;
      throw error;
    }
    if (offlineOperation) await offlineFinishWrite(offlineOperation);
    return data;
  } finally {
    pendingRequests -= 1;
    publishRequestState();
  }
}
