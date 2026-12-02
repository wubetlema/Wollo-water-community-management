// auth feature UI and workflows.
function authPage() {
  document.body.classList.add('auth-required');
  const branding = `<a class="brand auth-brand" href="/"><span class="brand-mark">≈</span><span><b>Wollo Water</b><small>COMMUNITY MANAGEMENT</small></span></a>`;
  if (authMode === 'register') {
    return `<section class="auth-card">${branding}<p class="eyebrow">COMMUNITY ACCESS</p><h1>Create your account</h1><p class="auth-copy">Your community committee must approve your account before you can sign in.</p><form id="registerForm" class="auth-form"><label>Full name<input name="fullName" required autocomplete="name" minlength="2" maxlength="120"></label><label>Email<input name="email" type="email" required autocomplete="email" maxlength="190"></label><label>Phone (optional)<input name="phone" type="tel" autocomplete="tel" pattern="[+]?[0-9 ()-]{7,20}" title="Use 7 to 20 digits, spaces, parentheses, or hyphens"></label><label>Community<select name="communityId" id="registerCommunity" required><option value="">Loading communities…</option></select></label><label>Password (12+ characters)<input name="password" id="registerPassword" type="password" minlength="12" required autocomplete="new-password" aria-describedby="passwordStrength"></label><small id="passwordStrength" class="auth-copy">Use 12+ characters with uppercase and lowercase letters, a number, and a symbol.</small><button class="button primary auth-submit" type="submit">Submit registration <span>→</span></button></form><button class="auth-link" id="backToLogin">Already registered? Sign in</button></section>`;
  }
  if (authMode === 'registration-status') {
    const rejected = registrationStatus === 'REJECTED';
    const statusBanner = registrationStatus === 'APPROVED' ? 'Approved'
      : registrationStatus === 'REJECTED' ? 'Not approved'
        : registrationStatus === 'PENDING' ? (registrationEmailVerified ? 'Pending approval' : 'Pending — email not verified')
          : 'Check your registration status';
    const deliveryLabel = registrationEmailDelivery === 'sent' ? 'Verification email sent.'
      : registrationEmailDelivery === 'not_configured' ? 'Email provider not configured — use the development button below to verify.'
        : registrationEmailDelivery === 'disabled' ? 'Verification email disabled by administrator settings — use the development button below to verify.'
          : registrationEmailDelivery === 'failed' ? 'Email delivery failed — check the server logs, or use the development button below.'
            : '';
    const showDevVerify = registrationStatus === 'PENDING' && !registrationEmailVerified && devVerificationToken;
    return `<section class="auth-card">${branding}<p class="eyebrow">REGISTRATION STATUS</p><h1>${rejected ? 'Registration not approved' : esc(statusBanner)}</h1><p class="auth-copy">${esc(registrationNotice || 'Enter your registered email and password to check the status of your community account.')}</p>${registrationRejectionReason ? `<p class="auth-copy reject-link">Reason: ${esc(registrationRejectionReason)}</p>` : ''}${registrationStatus === 'PENDING' && !registrationEmailVerified ? `<p class="auth-copy">Verify your email before approval. Check your inbox for the verification link, or request a new one below.</p>` : ''}${deliveryLabel && registrationStatus === 'PENDING' && !registrationEmailVerified ? `<p class="auth-copy"><b>Email delivery:</b> ${esc(deliveryLabel)}</p>` : ''}${showDevVerify ? `<div class="dev-verify-box"><p class="auth-copy"><b>Development verification</b> — the email provider is not configured, so a one-time token was generated for local testing.</p><p class="auth-copy" style="word-break:break-all"><code>${esc(devVerificationToken)}</code></p><button class="button primary auth-submit" id="verifyNowDev" type="button">Verify email now <span>→</span></button><p class="auth-copy"><small>This button and the token are only available in development; production sends the link by email only.</small></p></div>` : ''}<form id="registrationStatusForm" class="auth-form"><label>Email<input name="email" type="email" required autocomplete="email" placeholder="Enter your registered email" value="${esc(registrationCredentials?.email || '')}"></label><label>Password<input name="password" type="password" required autocomplete="current-password" placeholder="Enter your password to check status"></label><button class="button primary auth-submit" type="submit">Check registration status <span>→</span></button></form>${registrationStatus === 'PENDING' && !registrationEmailVerified ? '<button class="auth-link" id="resendVerification">Resend verification email</button>' : ''}${rejected ? '<button class="auth-link" id="resubmitRegistration">Resubmit registration</button>' : ''}<button class="auth-link" id="backToLogin">Back to sign in</button></section>`;
  }
  if (authMode === 'admin-recovery') {
    return `<section class="auth-card">${branding}<p class="eyebrow">ADMINISTRATOR RECOVERY</p><h1>Recover administrator access</h1><p class="auth-copy">Use one of your stored recovery codes to regain access. Each code works once. If you have lost all codes, another administrator must reset your account.</p><form id="adminRecoveryForm" class="auth-form"><label>Email<input name="email" type="email" required autocomplete="email"></label><label>Recovery code<input name="recoveryCode" required autocomplete="one-time-code" placeholder="XXXXX-XXXXX"></label><label>New password (12+ characters)<input name="newPassword" type="password" required minlength="12" autocomplete="new-password"></label><button class="button primary auth-submit" type="submit">Recover account <span>→</span></button></form><button class="auth-link" id="backToLogin">Back to sign in</button></section>`;
  }
  if (authMode === 'reset-request') {
    return `<section class="auth-card">${branding}<p class="eyebrow">ACCOUNT RECOVERY</p><h1>Reset your password</h1><p class="auth-copy">Enter your account email. If the account is eligible, reset instructions will be provided. In development, a reset token is shown here.</p><form id="resetRequestForm" class="auth-form"><label>Email<input name="email" type="email" required autocomplete="email"></label><button class="button primary auth-submit" type="submit">Request reset instructions <span>→</span></button></form><button class="auth-link" id="backToLogin">Back to sign in</button></section>`;
  }
  if (authMode === 'reset-confirm') {
    return `<section class="auth-card">${branding}<p class="eyebrow">ACCOUNT RECOVERY</p><h1>Choose a new password</h1><p class="auth-copy">Enter the one-time token from your reset email. It expires after 30 minutes.</p><form id="resetConfirmForm" class="auth-form"><label>Reset token<input name="token" value="${esc(resetTokenForDev)}" required minlength="64" maxlength="64" autocomplete="one-time-code"></label><label>New password (12+ characters)<input name="newPassword" type="password" required minlength="12" autocomplete="new-password"></label><button class="button primary auth-submit" type="submit">Update password <span>→</span></button></form><button class="auth-link" id="backToLogin">Back to sign in</button></section>`;
  }
  return `<section class="auth-card">${branding}<p class="eyebrow">WELCOME BACK</p><h1>Sign in to Wollo Water</h1><p class="auth-copy">Manage community water resources and service updates.</p><form id="loginForm" class="auth-form"><label>Email<input name="email" type="email" required autocomplete="username"></label><label>Password<input name="password" type="password" required autocomplete="current-password"></label><button class="button primary auth-submit" type="submit">Sign in <span>→</span></button></form><div class="auth-links"><button class="auth-link" id="forgotPassword">Forgot password?</button><button class="auth-link" id="showRegister">Create community account</button></div><div class="auth-links"><button class="auth-link" id="checkRegistrationStatus">Check registration status</button><button class="auth-link" id="showAdminRecovery">Administrator recovery</button></div></section>`;
}

function bindAuthEvents() {
  document.getElementById('loginForm')?.addEventListener('submit', async e => {
    e.preventDefault(); const body = Object.fromEntries(new FormData(e.currentTarget).entries());
    try { const result = await apiRequest('/auth/login', { method: 'POST', body }); purgeApiCaches(); currentUser = result.user; forecastSnapshot = null; mapPoints = []; window.welloUserId = currentUser.id; await refreshData(); render(); flushOfflineQueue(currentUser.id); toast(`Welcome, ${currentUser.fullName}.`); }
    catch (error) { if (currentUser) renderLoadError(error); else toast(error.message); }
  });
  document.getElementById('showRegister')?.addEventListener('click', async () => { authMode = 'register'; render(); try { const result = await apiRequest('/auth/communities'); const select = document.getElementById('registerCommunity'); select.innerHTML = `<option value="">Choose your community</option>${result.communities.map(c => `<option value="${c.id}">${esc(c.name)} · ${esc(c.region)}</option>`).join('')}`; } catch (e) { toast(e.message); } });
  document.getElementById('registerPassword')?.addEventListener('input', e => { const p = e.target.value; const checks = [p.length >= 12, /[a-z]/.test(p), /[A-Z]/.test(p), /\d/.test(p), /[^A-Za-z0-9]/.test(p)]; const el = document.getElementById('passwordStrength'); el.textContent = checks.every(Boolean) ? t('Strong password') : `${t('Password strength')}: ${checks.filter(Boolean).length}/5 ${t('requirements met')}`; });
  document.getElementById('registerForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.currentTarget).entries());
    try {
      const response = await apiRequest('/auth/register', { method: 'POST', body });
      // Fix F1: store only the email — never the plain-text password in module scope.
      // The status check form will prompt for the password directly.
      registrationCredentials = { email: body.email };
      registrationNotice = response.message;
      registrationStatus = 'PENDING';
      registrationEmailVerified = false;
      registrationRejectionReason = '';
      // Development convenience: the backend includes the one-time verification
      // token (and email delivery result) only when NODE_ENV is not production.
      // Show both on the status page so local testing can complete the
      // registration → verification → approval workflow without an email provider.
      devVerificationToken = response.verificationToken || '';
      registrationEmailDelivery = response.emailDelivery || '';
      authMode = 'registration-status';
      render();
      if (devVerificationToken) toast('Development mode: a verification token is shown on this page.');
      if (registrationEmailDelivery && registrationEmailDelivery !== 'sent') toast(`Email delivery: ${registrationEmailDelivery}`);
    } catch (error) { toast(error.message); }
  });
  document.getElementById('registrationStatusForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.currentTarget).entries());
    if (!body.email || !body.email.trim()) { toast('Enter your registered email to check status.'); return; }
    try {
      const result = await apiRequest('/auth/registration/status', { method: 'POST', body: { email: body.email.trim().toLowerCase(), password: body.password } });
      registrationCredentials = { email: body.email.trim().toLowerCase() };
      registrationNotice = result.message;
      registrationStatus = result.status;
      registrationEmailVerified = result.emailVerified;
      registrationRejectionReason = result.rejectionReason || '';
      if (result.status === 'APPROVED') { registrationCredentials = null; authMode = 'login'; render(); toast(result.message); } else { render(); }
    } catch (error) { toast(error.message); }
  });
  document.getElementById('verifyNowDev')?.addEventListener('click', async () => {
    if (!devVerificationToken) return;
    const button = document.getElementById('verifyNowDev');
    if (button) button.disabled = true;
    try {
      // Consume the development one-time token directly; same endpoint the email link uses.
      const response = await apiRequest('/auth/verify-email', { method: 'POST', body: { token: devVerificationToken } });
      devVerificationToken = '';
      registrationEmailVerified = true;
      registrationNotice = response.message || 'Email verified. Your community committee can now review your registration.';
      render();
      toast(response.message || 'Email verified.');
    } catch (error) {
      // Expired or already-consumed token: fall back to the resend button.
      devVerificationToken = '';
      toast(error.message || 'This verification link is invalid or has expired. Request a new one.');
      render();
    } finally {
      if (button) button.disabled = false;
    }
  });
  document.getElementById('resendVerification')?.addEventListener('click', async () => {
    // Read the email from the form so the button also works after a page refresh.
    const emailInput = document.querySelector('#registrationStatusForm input[name="email"]');
    const email = (emailInput?.value || registrationCredentials?.email || '').trim().toLowerCase();
    if (!email) { toast('Enter your registered email first.'); return; }
    try {
      // Dedicated endpoint for PENDING + unverified accounts (resubmit is for rejected only).
      const response = await apiRequest('/auth/registration/resend-verification', { method: 'POST', body: { email } });
      // A new token may be returned in development so the verify-now box refreshes.
      devVerificationToken = response.verificationToken || '';
      registrationEmailDelivery = response.emailDelivery || '';
      registrationNotice = response.message || 'Verification email resent.';
      render();
      toast(response.message || 'Verification email resent.');
      if (devVerificationToken) toast('Development mode: a new verification token is shown on this page.');
      if (registrationEmailDelivery && registrationEmailDelivery !== 'sent') toast(`Email delivery: ${registrationEmailDelivery}`);
    } catch (error) { toast(error.message); }
  });
  document.getElementById('resubmitRegistration')?.addEventListener('click', async () => {
    const emailInput = document.querySelector('#registrationStatusForm input[name="email"]');
    const email = (emailInput?.value || registrationCredentials?.email || '').trim().toLowerCase();
    if (!email) { toast('Enter your registered email first.'); return; }
    try { const response = await apiRequest('/auth/registration/resubmit', { method: 'POST', body: { email } }); registrationStatus = 'PENDING'; registrationRejectionReason = ''; registrationNotice = response.message; devVerificationToken = response.verificationToken || ''; registrationEmailDelivery = response.emailDelivery || ''; render(); toast(response.message); if (devVerificationToken) toast('Development mode: a new verification token is shown on this page.'); }
    catch (error) { toast(error.message); }
  });
  document.getElementById('checkRegistrationStatus')?.addEventListener('click', () => {
    // Standalone entry: reset all registration state so the form works with any email.
    registrationStatus = '';
    registrationEmailVerified = false;
    registrationRejectionReason = '';
    registrationNotice = '';
    devVerificationToken = '';
    registrationEmailDelivery = '';
    authMode = 'registration-status';
    render();
  });
  document.getElementById('showAdminRecovery')?.addEventListener('click', () => { authMode = 'admin-recovery'; render(); });
  document.getElementById('adminRecoveryForm')?.addEventListener('submit', async e => {
    e.preventDefault(); const body = Object.fromEntries(new FormData(e.currentTarget).entries());
    try { const response = await apiRequest('/auth/admin-recovery', { method: 'POST', body }); authMode = 'login'; render(); toast(response.message); }
    catch (error) { toast(error.message); }
  });
  document.getElementById('forgotPassword')?.addEventListener('click', () => { authMode = 'reset-request'; render(); });
  document.getElementById('resetRequestForm')?.addEventListener('submit', async e => { e.preventDefault(); const body = Object.fromEntries(new FormData(e.currentTarget).entries()); try { const response = await apiRequest('/auth/password-reset/request', { method: 'POST', body }); resetTokenForDev = response.resetToken || ''; authMode = 'reset-confirm'; render(); toast(resetTokenForDev ? 'Development reset token created.' : response.message); } catch (error) { toast(error.message); } });
  document.getElementById('resetConfirmForm')?.addEventListener('submit', async e => { e.preventDefault(); const body = Object.fromEntries(new FormData(e.currentTarget).entries()); try { const response = await apiRequest('/auth/password-reset/confirm', { method: 'POST', body }); resetTokenForDev = ''; authMode = 'login'; render(); toast(response.message); } catch (error) { toast(error.message); } });
  document.getElementById('backToLogin')?.addEventListener('click', () => {
    authMode = 'login';
    registrationCredentials = null;
    devVerificationToken = '';
    registrationEmailDelivery = '';
    registrationStatus = '';
    registrationEmailVerified = false;
    registrationRejectionReason = '';
    registrationNotice = '';
    render();
  });
}

async function purgeApiCaches() {
  // Purge any cached API data so it cannot leak to the next account on this device.
  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.filter(k => k.startsWith('wollo-api')).map(k => caches.delete(k)));
    }
    navigator.serviceWorker?.controller?.postMessage({ type: 'WELLO_CLEAR_API_CACHE' });
  } catch (_) { /* cache access is best-effort */ }
}

async function logout() {
  const previousUserId = currentUser?.id;
  try { await apiRequest('/auth/logout', { method: 'POST' }); } catch (_) { /* the session may already have expired */ }
  if (previousUserId) clearOfflineSnapshot(previousUserId).catch(() => { });
  await purgeApiCaches();
  delete window.welloUserId;
  forecastSnapshot = null; mapPoints = []; currentUser = null; data = emptyData(); authMode = 'login'; render();
}
