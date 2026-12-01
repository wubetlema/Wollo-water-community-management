const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { Op } = require('sequelize');
const { body, query, param } = require('express-validator');
const { sequelize, User, Community, PasswordResetToken, AuditLog, Session, AppSetting } = require('../models');
const validate = require('../middleware/validate');
const { authenticate, allow } = require('../middleware/auth');
const ipRateLimit = require('../middleware/ipRateLimit');
const audit = require('../utils/audit');
const notifyUser = require('../utils/notify');
const sendEmail = require('../utils/sendEmail');
const { emailEnabled, invalidateNotificationSettingsCache } = require('../utils/notificationSettings');
const { allowOnly } = require('../middleware/requestShape');

// Fix S1 / B4: each endpoint gets its own rate-limit namespace so an attacker
// cannot exhaust the login quota by hammering the registration-status endpoint.
const loginRateLimit = ipRateLimit({ windowMs: 15 * 60 * 1000, max: 10, namespace: 'login', message: 'Too many login attempts. Try again later.' });
const registrationStatusRateLimit = ipRateLimit({ windowMs: 15 * 60 * 1000, max: 10, namespace: 'reg-status', message: 'Too many registration status requests. Try again later.' });
const resetRequestRateLimit = ipRateLimit({ windowMs: 60 * 60 * 1000, max: 5, namespace: 'pwd-reset-req', message: 'Too many password reset requests. Try again later.' });
const resetConfirmRateLimit = ipRateLimit({ windowMs: 30 * 60 * 1000, max: 10, namespace: 'pwd-reset-confirm', message: 'Too many password reset attempts. Try again later.' });
const verifyEmailRateLimit = ipRateLimit({ windowMs: 60 * 60 * 1000, max: 10, namespace: 'verify-email', message: 'Too many verification attempts. Try again later.' });
const adminRecoveryRateLimit = ipRateLimit({ windowMs: 60 * 60 * 1000, max: 5, namespace: 'admin-recovery', message: 'Too many recovery attempts. Try again later.' });
const resubmitRateLimit = ipRateLimit({ windowMs: 60 * 60 * 1000, max: 5, namespace: 'resubmit', message: 'Too many resubmission attempts. Try again later.' });
const resendVerificationRateLimit = ipRateLimit({ windowMs: 15 * 60 * 1000, max: 5, namespace: 'resend-verify', message: 'Too many verification email requests. Try again later.' });
const maxFailedLogins = 5;
const lockDurationMs = 15 * 60 * 1000;
const genericLoginError = 'Email or password is incorrect, or account access is unavailable.';
const genericResetMessage = 'If the account is eligible, password reset instructions will be provided.';
const passwordRules = value => typeof value === 'string' && value.length >= 12 && Buffer.byteLength(value, 'utf8') <= 128 && /[a-z]/.test(value) && /[A-Z]/.test(value) && /\d/.test(value) && /[^A-Za-z0-9]/.test(value);
const timingSafePasswordHash = bcrypt.hash('wello-water-invalid-account-check', 12);

function sign(user, sessionId) {
  return jwt.sign({ sub: user.id, ver: user.tokenVersion || 0, jti: sessionId }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '8h' });
}
function hashToken(token) { return crypto.createHash('sha256').update(token).digest('hex'); }
function generateRecoveryCodes(count = 8) {
  const codes = [];
  for (let i = 0; i < count; i++) codes.push(crypto.randomBytes(5).toString('hex').toUpperCase().match(/.{1,5}/g).join('-'));
  return codes;
}
function hashCodeRecovery(codes) { return codes.map(code => hashToken(code.replace(/-/g, '').toUpperCase())); }
async function createSession(userId, req, res) {
  const sessionId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 8 * 60 * 60 * 1000);
  await Session.create({ id: sessionId, userId, ipAddress: req.ip, userAgent: String(req.headers['user-agent'] || '').slice(0, 255), lastSeenAt: new Date(), expiresAt });
  return sessionId;
}
function isDuplicateEmail(error) { return error?.name === 'SequelizeUniqueConstraintError' || error?.original?.code === 'ER_DUP_ENTRY'; }
async function notifyRegistrationAdmins(community, applicant) {
  const recipients = await User.findAll({ where: { active: true, approvalStatus: 'APPROVED', [Op.or]: [{ role: 'ADMIN' }, { role: 'COMMITTEE', communityId: community.id }] }, attributes: ['id'] });
  for (const recipient of recipients) await notifyUser(recipient.id, 'Community registration pending', `${applicant.fullName} requested access to ${community.name}.`, '/approvals');
}
function safeUser(user) { const v = user.toJSON(); delete v.passwordHash; delete v.recoveryCodes; delete v.emailVerificationTokenHash; delete v.emailVerificationExpiresAt; return v; }

// Pure predicate (unit-tested): a reset token is usable only if it exists, is
// unused, is unexpired, and belongs to an active, approved account.
function isResetTokenValid(reset, now = new Date()) {
  if (!reset) return false;
  if (reset.usedAt) return false;
  if (!reset.expiresAt || new Date(reset.expiresAt) <= now) return false;
  if (reset.user && (!reset.user.active || reset.user.approvalStatus !== 'APPROVED')) return false;
  return true;
}

// Notify every administrator in-app when an outbound email fails, so a
// misconfigured provider is noticed instead of silently failing.
async function alertAdminsEmailFailure(context, status, targetEmail) {
  try {
    const admins = await User.findAll({ where: { role: 'ADMIN', active: true, approvalStatus: 'APPROVED' }, attributes: ['id'] });
    for (const admin of admins) {
      await notifyUser(admin.id, 'Email delivery failed', `${context} to ${targetEmail || 'a user'} did not send (${status}). Verify the email provider configuration.`, '/settings');
    }
  } catch (_) { /* alerting is best-effort */ }
}
function setSessionCookies(res, token) {
  const secure = process.env.NODE_ENV === 'production';
  const csrfToken = crypto.randomBytes(32).toString('hex');
  res.cookie('wello_session', token, { httpOnly: true, secure, sameSite: 'lax', path: '/api', maxAge: 8 * 60 * 60 * 1000 });
  res.cookie('wello_csrf', csrfToken, { httpOnly: false, secure, sameSite: 'lax', path: '/', maxAge: 8 * 60 * 60 * 1000 });
}

// Safe public list so registration can offer a community selector.
router.get('/communities', allowOnly('query', []), async (req, res, next) => {
  try { res.json({ communities: await Community.findAll({ where: { active: true }, attributes: ['id', 'name', 'region', 'zone'], order: [['name', 'ASC']] }) }); }
  catch (err) { next(err); }
});

router.post('/register', [body('fullName').trim().isLength({ min: 2, max: 120 }), body('email').isEmail().isLength({ max: 190 }).normalizeEmail(), body('password').custom(passwordRules).withMessage('Use 12–128 UTF-8 bytes with uppercase and lowercase letters, a number, and a symbol.'), body('communityId').isInt({ min: 1 }), body('phone').optional({ checkFalsy: true }).matches(/^\+?[0-9\s()-]{7,20}$/)], allowOnly('body', ['fullName', 'email', 'password', 'communityId', 'phone']), validate, async (req, res, next) => {
  try {
    const community = await Community.findByPk(req.body.communityId);
    if (!community || !community.active) return res.status(400).json({ error: 'This community is not accepting registrations. Contact your local water committee for help.' });
    const existing = await User.findOne({ where: { email: req.body.email }, attributes: ['id', 'approvalStatus', 'resubmissionCount'] });
    if (existing && existing.approvalStatus !== 'REJECTED') return res.status(409).json({ error: 'This email is already registered. Sign in or use password recovery.' });
    if (existing && existing.approvalStatus === 'REJECTED' && Number(existing.resubmissionCount) >= 3) return res.status(409).json({ error: 'This registration was rejected multiple times. Contact your community committee to resolve the issue before resubmitting.' });
    const verificationToken = crypto.randomBytes(32).toString('hex');
    const fields = {
      fullName: req.body.fullName,
      email: req.body.email,
      phone: req.body.phone,
      passwordHash: await bcrypt.hash(req.body.password, 12),
      role: 'COMMUNITY',
      communityId: community.id,
      active: false,
      approvalStatus: 'PENDING',
      rejectionReason: null,
      emailVerified: false,
      emailVerificationTokenHash: hashToken(verificationToken),
      emailVerificationExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      tokenVersion: 0
    };
    let user;
    if (existing) {
      await existing.update({ ...fields, resubmissionCount: Number(existing.resubmissionCount) + 1 });
      user = existing;
    } else {
      user = await User.create(fields);
    }
    await audit({ ...req, user }, existing ? 'REGISTRATION_RESUBMITTED' : 'REGISTER_PENDING', 'User', user.id);
    await notifyRegistrationAdmins(community, user);
    const appUrl = (process.env.CLIENT_ORIGIN || 'http://localhost:4000').replace(/\/$/, '');
    const verifyLink = `${appUrl}/?verify=${verificationToken}`;
    const emailNotification = (await emailEnabled('emailOnRegistration'))
      ? await sendEmail({
        to: user.email,
        subject: 'Verify your Wollo Water email',
        text: `Hello ${user.fullName},\n\nYour registration for ${community.name} was received. Please verify your email before your community committee can approve your account.\n\nOpen this link to verify:\n${verifyLink}\n\nThe link expires in 24 hours. If you did not register, you can ignore this email.\n\nWollo Water`
      })
      : { sent: false, status: 'disabled' };
    const response = { status: 'PENDING', message: 'Registration received. Verify your email, then wait for committee approval. You cannot access community records until approved.' };
    if (process.env.NODE_ENV !== 'production') response.verificationToken = verificationToken;
    if (!emailNotification.sent) response.emailDelivery = emailNotification.status;
    res.status(202).json(response);
  } catch (err) { if (isDuplicateEmail(err)) return res.status(409).json({ error: 'This email is already registered. Sign in or use password recovery.' }); next(err); }
});

router.post('/registration/status', registrationStatusRateLimit, [body('email').isEmail().isLength({ max: 190 }).normalizeEmail(), body('password').notEmpty().isLength({ max: 128 })], allowOnly('body', ['email', 'password']), validate, async (req, res, next) => {
  try {
    const user = await User.findOne({ where: { email: req.body.email }, include: [{ model: Community, as: 'community', attributes: ['name'] }] });
    const matches = await bcrypt.compare(req.body.password, user?.passwordHash || await timingSafePasswordHash);
    if (!user || !matches || user.role !== 'COMMUNITY') return res.status(401).json({ error: genericLoginError });
    let message;
    if (user.approvalStatus === 'REJECTED') {
      message = user.rejectionReason || 'Your registration was not approved. Please contact your community committee for clarification.';
    } else if (user.approvalStatus === 'APPROVED' && user.active) {
      message = 'Your account is approved. You can sign in now.';
    } else if (!user.emailVerified) {
      message = 'Verify your email before approval. Check your inbox for the verification link, or request a new one.';
    } else {
      message = 'Your registration is pending approval. You cannot access community records until approved. Contact your community committee for updates.';
    }
    res.json({ status: user.approvalStatus, emailVerified: user.emailVerified, message, community: user.community?.name || null, rejectionReason: user.approvalStatus === 'REJECTED' ? user.rejectionReason : null });
  } catch (err) { next(err); }
});

router.post('/verify-email', verifyEmailRateLimit, [body('token').isLength({ min: 32, max: 64 })], allowOnly('body', ['token']), validate, async (req, res, next) => {
  try {
    const tokenHash = hashToken(req.body.token);
    const user = await User.findOne({ where: { emailVerificationTokenHash: tokenHash } });
    if (!user || !user.emailVerificationExpiresAt || new Date(user.emailVerificationExpiresAt) < new Date()) return res.status(400).json({ error: 'This verification link is invalid or has expired. Request a new one from the registration status page.' });
    await user.update({ emailVerified: true, emailVerifiedAt: new Date(), emailVerificationTokenHash: null, emailVerificationExpiresAt: null });
    await audit({ ...req, user }, 'EMAIL_VERIFIED', 'User', user.id);
    const community = user.communityId ? await Community.findByPk(user.communityId, { attributes: ['name'] }) : null;
    notifyRegistrationAdmins(community, user).catch(() => { });
    res.json({ message: 'Email verified. Your community committee can now review your registration.', status: user.approvalStatus });
  } catch (err) { next(err); }
});

router.post('/registration/resubmit', resubmitRateLimit, [body('email').isEmail().isLength({ max: 190 }).normalizeEmail()], allowOnly('body', ['email']), validate, async (req, res, next) => {
  try {
    const user = await User.findOne({ where: { email: req.body.email } });
    if (!user || user.approvalStatus !== 'REJECTED') return res.status(400).json({ error: 'Only rejected registrations can be resubmitted.' });
    if (Number(user.resubmissionCount) >= 3) return res.status(409).json({ error: 'This registration was rejected multiple times. Contact your community committee.' });
    const verificationToken = crypto.randomBytes(32).toString('hex');
    await user.update({ approvalStatus: 'PENDING', rejectionReason: null, active: false, emailVerified: false, emailVerificationTokenHash: hashToken(verificationToken), emailVerificationExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000), resubmissionCount: Number(user.resubmissionCount) + 1 });
    await audit({ ...req, user }, 'REGISTRATION_RESUBMITTED', 'User', user.id);
    const community = user.communityId ? await Community.findByPk(user.communityId, { attributes: ['id', 'name'] }) : null;
    if (community) await notifyRegistrationAdmins(community, user);
    const appUrl = (process.env.CLIENT_ORIGIN || 'http://localhost:4000').replace(/\/$/, '');
    const emailNotification = await sendEmail({ to: user.email, subject: 'Verify your Wollo Water email', text: `Hello ${user.fullName},\n\nYour registration was resubmitted. Verify your email before approval:\n${appUrl}/?verify=${verificationToken}\n\nThe link expires in 24 hours.\n\nWollo Water` });
    const response = { message: 'Registration resubmitted. Verify your email, then wait for committee approval.' };
    if (process.env.NODE_ENV !== 'production') response.verificationToken = verificationToken;
    res.json(response);
  } catch (err) { next(err); }
});

// POST /api/auth/registration/resend-verification
// Sends a new email-verification link to a PENDING, UNVERIFIED account.
// Distinct from /registration/resubmit, which is only for REJECTED registrations.
// Accepts the email only; rate limiting (5 per 15 minutes per IP) prevents abuse.
router.post('/registration/resend-verification', resendVerificationRateLimit, [body('email').isEmail().isLength({ max: 190 }).normalizeEmail()], allowOnly('body', ['email']), validate, async (req, res, next) => {
  try {
    const user = await User.findOne({ where: { email: req.body.email } });

    // Do not reveal whether the address exists when the state does not match:
    // respond with the same generic message so the endpoint cannot be used to
    // enumerate registered addresses beyond what the registration form already allows.
    const genericResponse = { message: 'If the account is pending verification, a new verification email has been sent.' };
    if (!user) return res.json(genericResponse);

    // Only PENDING and unverified accounts may receive a new verification link.
    if (user.approvalStatus !== 'PENDING' || user.emailVerified) return res.json(genericResponse);

    // Generate a fresh token, store only its hash, and set a new 24-hour expiry.
    const verificationToken = crypto.randomBytes(32).toString('hex');
    await user.update({
      emailVerificationTokenHash: hashToken(verificationToken),
      emailVerificationExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });
    await audit({ ...req, user }, 'VERIFICATION_EMAIL_RESENT', 'User', user.id);

    const appUrl = (process.env.CLIENT_ORIGIN || 'http://localhost:4000').replace(/\/$/, '');
    const verifyLink = `${appUrl}/?verify=${verificationToken}`;
    const emailNotification = (await emailEnabled('emailOnRegistration'))
      ? await sendEmail({
        to: user.email,
        subject: 'Verify your Wollo Water email',
        text: `Hello ${user.fullName},\n\nHere is a new verification link for your Wollo Water registration:\n\n${verifyLink}\n\nThe link expires in 24 hours. If you did not request this, you can ignore this email.\n\nWollo Water`
      })
      : { sent: false, status: 'disabled' };

    if (!emailNotification.sent && emailNotification.status === 'failed') {
      await alertAdminsEmailFailure('Verification email resend', emailNotification.status, user.email);
    }

    const response = { message: 'A new verification email has been sent. Check your inbox and follow the link to verify your email.' };
    if (process.env.NODE_ENV !== 'production') response.verificationToken = verificationToken;
    if (!emailNotification.sent) response.emailDelivery = emailNotification.status;
    res.json(response);
  } catch (err) { next(err); }
});

router.post('/login', loginRateLimit, [body('email').isEmail().isLength({ max: 190 }).normalizeEmail(), body('password').notEmpty().isLength({ max: 128 })], allowOnly('body', ['email', 'password']), validate, async (req, res, next) => {
  try {
    const candidate = await User.findOne({ where: { email: req.body.email } });
    if (!candidate) {
      await bcrypt.compare(req.body.password, await timingSafePasswordHash);
      await audit(req, 'LOGIN_FAILED', 'User', null, { reason: 'invalid_credentials' });
      return res.status(401).json({ error: genericLoginError });
    }

    const passwordMatches = await bcrypt.compare(req.body.password, candidate.passwordHash);
    if (!passwordMatches) {
      // Use one atomic database update instead of holding a transaction and row
      // lock while bcrypt runs. Concurrent bad attempts cannot overwrite the
      // counter, and attempts arriving after lockout do not extend the lock.
      // Fix B3: the counter is incremented first, then the lock check runs against the NEW value.
      // Using >= maxFailedLogins (i.e. >= 5) means the lock fires when the counter REACHES 5,
      // not after the 6th attempt. The old code checked the pre-increment value which caused
      // the lock to fire one attempt too late.
      const now = new Date();
      const [updatedRows] = await User.update({
        failedLoginAttempts: sequelize.literal(`CASE WHEN locked_until IS NOT NULL AND locked_until <= CURRENT_TIMESTAMP THEN 1 ELSE failed_login_attempts + 1 END`),
        lockedUntil: sequelize.literal(`CASE WHEN (failed_login_attempts + 1) >= ${maxFailedLogins} THEN DATE_ADD(CURRENT_TIMESTAMP, INTERVAL ${Math.ceil(lockDurationMs / 60000)} MINUTE) ELSE NULL END`)
      }, { where: { id: candidate.id, [Op.or]: [{ lockedUntil: null }, { lockedUntil: { [Op.lte]: now } }] } });
      const latest = await User.findByPk(candidate.id, { attributes: ['failedLoginAttempts', 'lockedUntil'] });
      const locked = !updatedRows && latest?.lockedUntil && new Date(latest.lockedUntil) > new Date();
      await audit(req, 'LOGIN_FAILED', 'User', candidate.id, { reason: locked ? 'temporarily_locked' : 'invalid_credentials', failedAttempts: latest?.failedLoginAttempts });
      return res.status(401).json({ error: genericLoginError });
    }

    const user = await User.findByPk(candidate.id);
    if (!user || user.email !== req.body.email || user.passwordHash !== candidate.passwordHash) {
      await audit(req, 'LOGIN_FAILED', 'User', candidate.id, { reason: 'credentials_changed_during_login' });
      return res.status(401).json({ error: genericLoginError });
    }
    const now = new Date();
    if (user.lockedUntil && user.lockedUntil > now) {
      await audit(req, 'LOGIN_FAILED', 'User', user.id, { reason: 'temporarily_locked' });
      return res.status(401).json({ error: genericLoginError });
    }
    if (!user.active || user.approvalStatus !== 'APPROVED') {
      await audit(req, 'LOGIN_BLOCKED', 'User', user.id, { reason: user.approvalStatus === 'PENDING' ? 'approval_pending' : 'account_unavailable' });
      return res.status(401).json({ error: genericLoginError });
    }
    if (user.expiresAt && new Date(user.expiresAt) <= now) {
      await audit(req, 'LOGIN_BLOCKED', 'User', user.id, { reason: 'account_expired' });
      return res.status(401).json({ error: 'This account has expired. Contact your administrator.' });
    }

    await User.update({ failedLoginAttempts: 0, lockedUntil: null }, {
      where: { id: user.id, email: req.body.email, passwordHash: candidate.passwordHash, active: true, approvalStatus: 'APPROVED', tokenVersion: user.tokenVersion }
    });
    const currentUser = await User.findByPk(user.id);
    if (!currentUser || currentUser.email !== req.body.email || currentUser.passwordHash !== candidate.passwordHash || !currentUser.active || currentUser.approvalStatus !== 'APPROVED' || (currentUser.lockedUntil && currentUser.lockedUntil > new Date())) {
      await audit(req, 'LOGIN_BLOCKED', 'User', user.id, { reason: 'account_state_changed_during_login' });
      return res.status(401).json({ error: genericLoginError });
    }
    await audit({ ...req, user: currentUser }, 'LOGIN', 'User', currentUser.id);
    await Session.destroy({ where: { userId: currentUser.id, expiresAt: { [Op.lt]: new Date() } } });
    const sessionId = await createSession(currentUser.id, req, res);
    setSessionCookies(res, sign(currentUser, sessionId));
    const userView = await User.findByPk(currentUser.id, { attributes: { exclude: ['passwordHash', 'recoveryCodes', 'emailVerificationTokenHash', 'emailVerificationExpiresAt'] }, include: [{ model: Community, as: 'community', attributes: ['id', 'name'] }] });
    res.json({ user: safeUser(userView) });
  } catch (err) { next(err); }
});

router.post('/logout', authenticate, allowOnly('body', []), async (req, res) => {
  const secure = process.env.NODE_ENV === 'production';
  res.clearCookie('wello_session', { httpOnly: true, secure, sameSite: 'lax', path: '/api' });
  res.clearCookie('wello_csrf', { secure, sameSite: 'lax', path: '/' });
  if (req.sessionId) await Session.update({ revokedAt: new Date() }, { where: { id: req.sessionId } });
  await User.increment('tokenVersion', { by: 1, where: { id: req.user.id } });
  await audit(req, 'LOGOUT', 'User', req.user.id);
  res.json({ message: 'Signed out.' });
});

router.post('/password-reset/request', resetRequestRateLimit, [body('email').isEmail().isLength({ max: 190 }).normalizeEmail()], allowOnly('body', ['email']), validate, async (req, res, next) => {
  try {
    const user = await User.findOne({ where: { email: req.body.email, active: true, approvalStatus: 'APPROVED' } });
    let resetToken;
    if (user) {
      await PasswordResetToken.destroy({ where: { userId: user.id, usedAt: null } });
      resetToken = crypto.randomBytes(32).toString('hex');
      await PasswordResetToken.create({
        userId: user.id,
        tokenHash: crypto.createHash('sha256').update(resetToken).digest('hex'),
        expiresAt: new Date(Date.now() + 30 * 60 * 1000)
      });
      await audit({ ...req, user }, 'PASSWORD_RESET_REQUESTED', 'User', user.id);
      if (process.env.NODE_ENV === 'production') {
        const emailNotification = await sendEmail({
          to: user.email,
          subject: 'Reset your Wollo Water password',
          text: `A password reset was requested for your Wollo Water account.\n\nUse this reset token in the password recovery form:\n${resetToken}\n\nThe token expires in 30 minutes and can only be used once. If you did not request this change, you can ignore this email.\n\nWollo Water`
        });
        if (!emailNotification.sent) {
          console.error(JSON.stringify({ event: 'password_reset_email_not_sent', status: emailNotification.status }));
          if (emailNotification.status === 'failed') await alertAdminsEmailFailure('Password reset email', emailNotification.status, user.email);
        }
      }
    }
    // Development preview supports local use. Production sends the token by email and never returns it in the API response.
    const response = { message: genericResetMessage };
    if (user && process.env.NODE_ENV !== 'production') response.resetToken = resetToken;
    res.json(response);
  } catch (err) { next(err); }
});

router.post('/password-reset/confirm', resetConfirmRateLimit, [body('token').isLength({ min: 64, max: 64 }), body('newPassword').custom(passwordRules).withMessage('Use 12–128 UTF-8 bytes with uppercase and lowercase letters, a number, and a symbol.')], allowOnly('body', ['token', 'newPassword']), validate, async (req, res, next) => {
  try {
    const tokenHash = crypto.createHash('sha256').update(req.body.token).digest('hex');
    const reset = await PasswordResetToken.findOne({ where: { tokenHash, usedAt: null, expiresAt: { [Op.gt]: new Date() } }, include: [{ model: User, as: 'user' }] });
    if (!isResetTokenValid(reset) || !reset.user) return res.status(400).json({ error: 'Reset token is invalid or expired.' });
    const user = reset.user;
    user.passwordHash = await bcrypt.hash(req.body.newPassword, 12);
    user.tokenVersion = Number(user.tokenVersion || 0) + 1;
    user.failedLoginAttempts = 0;
    user.lockedUntil = null;
    await user.save();
    reset.usedAt = new Date();
    await reset.save();
    await PasswordResetToken.destroy({ where: { userId: user.id, id: { [Op.ne]: reset.id } } });
    await audit({ ...req, user }, 'PASSWORD_RESET_COMPLETED', 'User', user.id);
    res.json({ message: 'Password updated. You can now sign in with your new password.' });
  } catch (err) { next(err); }
});

router.post('/me/password', authenticate, loginRateLimit, [body('currentPassword').notEmpty().isLength({ max: 128 }), body('newPassword').custom(passwordRules).withMessage('Use 12–128 UTF-8 bytes with uppercase and lowercase letters, a number, and a symbol.')], allowOnly('body', ['currentPassword', 'newPassword']), validate, async (req, res, next) => {
  try {
    const user = await User.findByPk(req.user.id);
    if (!user || !(await bcrypt.compare(req.body.currentPassword, user.passwordHash))) return res.status(400).json({ error: 'Current password is incorrect.' });
    if (req.body.currentPassword === req.body.newPassword) return res.status(400).json({ error: 'Choose a new password different from your current password.' });
    user.passwordHash = await bcrypt.hash(req.body.newPassword, 12);
    user.tokenVersion = Number(user.tokenVersion || 0) + 1;
    user.failedLoginAttempts = 0;
    user.lockedUntil = null;
    await user.save();
    await audit({ ...req, user }, 'PASSWORD_CHANGED', 'User', user.id);
    res.json({ message: 'Password updated. Sign in again on your other devices.' });
  } catch (err) { next(err); }
});

router.get('/me', authenticate, allowOnly('query', []), async (req, res, next) => {
  try { const user = await User.findByPk(req.user.id, { attributes: { exclude: ['passwordHash', 'recoveryCodes', 'emailVerificationTokenHash', 'emailVerificationExpiresAt'] }, include: [{ model: Community, as: 'community', attributes: ['id', 'name'] }] }); res.json({ user }); }
  catch (err) { next(err); }
});

router.patch('/me', authenticate, [body('fullName').optional().trim().isLength({ min: 2, max: 120 }), body('phone').optional({ nullable: true }).matches(/^\+?[0-9\s()-]{7,20}$/)], allowOnly('body', ['fullName', 'phone']), validate, async (req, res, next) => {
  try { const user = await User.findByPk(req.user.id); const changes = {}; if (req.body.fullName !== undefined) changes.fullName = req.body.fullName; if (req.body.phone !== undefined) changes.phone = req.body.phone; await user.update(changes); await audit(req, 'PROFILE_UPDATED', 'User', user.id, { fields: Object.keys(changes) }); res.json({ user: safeUser(user) }); } catch (e) { next(e) }
});

router.get('/users/pending', authenticate, allow('ADMIN', 'COMMITTEE'), allowOnly('query', []), async (req, res, next) => {
  try {
    const where = { approvalStatus: 'PENDING' };
    if (req.user.role === 'COMMITTEE') {
      if (!req.user.communityId) return res.status(403).json({ error: 'This account is not assigned to a community.' });
      where.communityId = req.user.communityId;
    }
    const users = await User.findAll({ where, attributes: { exclude: ['passwordHash', 'recoveryCodes', 'emailVerificationTokenHash', 'emailVerificationExpiresAt'] }, include: [{ model: Community, as: 'community', attributes: ['id', 'name'] }], order: [['createdAt', 'ASC']] });
    res.json({ users });
  } catch (err) { next(err); }
});

router.patch('/users/:id/approval', authenticate, allow('ADMIN', 'COMMITTEE'), [param('id').isInt({ min: 1 }), body('approvalStatus').isIn(['APPROVED', 'REJECTED']), body('rejectionReason').optional({ nullable: true }).isString().isLength({ max: 500 })], allowOnly('body', ['approvalStatus', 'rejectionReason']), validate, async (req, res, next) => {
  try {
    const user = await User.findByPk(req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });
    if (user.role === 'ADMIN') return res.status(403).json({ error: 'Administrator accounts cannot be approved through community registration.' });
    if (user.approvalStatus !== 'PENDING') return res.status(409).json({ error: 'Only pending registrations can be reviewed here.' });
    if (req.user.role === 'COMMITTEE' && (!req.user.communityId || user.communityId !== req.user.communityId)) return res.status(403).json({ error: 'You can only review registrations for your assigned community.' });
    if (!user.emailVerified) return res.status(409).json({ error: 'This applicant has not verified their email. Approval is blocked until the email is verified.' });
    user.approvalStatus = req.body.approvalStatus;
    user.active = req.body.approvalStatus === 'APPROVED';
    user.tokenVersion = Number(user.tokenVersion || 0) + 1;
    user.rejectionReason = req.body.approvalStatus === 'REJECTED' ? String(req.body.rejectionReason || '').trim().slice(0, 500) || 'Your registration was not approved. Please contact your community committee for clarification.' : null;
    user.approvedById = req.user.id;
    user.approvedAt = user.active ? new Date() : null;
    await user.save();
    await audit(req, `REGISTRATION_${req.body.approvalStatus}`, 'User', user.id, { communityId: user.communityId });
    const community = user.communityId ? await Community.findByPk(user.communityId, { attributes: ['name'] }) : null;
    const appUrl = (process.env.CLIENT_ORIGIN || 'http://localhost:4000').replace(/\/$/, '');
    const emailText = req.body.approvalStatus === 'APPROVED'
      ? `Hello ${user.fullName},\n\nYour Wollo Water account for ${community?.name || 'your community'} has been approved. You can sign in at ${appUrl} using the email address and password you registered with.\n\nFor help, contact your community committee.\n\nWollo Water`
      : `Hello ${user.fullName},\n\nYour Wollo Water registration for ${community?.name || 'your community'} was not approved.\n\nReason: ${user.rejectionReason}\n\nFor clarification or to ask about next steps, contact your community committee.\n\nWollo Water`;
    const emailNotification = (await emailEnabled('emailOnApproval'))
      ? await sendEmail({
        to: user.email,
        subject: req.body.approvalStatus === 'APPROVED' ? 'Your Wollo Water account is approved' : 'Update on your Wollo Water registration',
        text: emailText
      })
      : { sent: false, status: 'disabled' };
    res.json({ user: safeUser(user), emailNotification: emailNotification.status });
  } catch (err) { next(err); }
});

// Fix G3: add pagination so large installations don't load thousands of rows at once.
router.get('/users', authenticate, allow('ADMIN'), [
  require('express-validator').query('limit').optional().isInt({ min: 1, max: 200 }),
  require('express-validator').query('offset').optional().isInt({ min: 0, max: 100000 })
], allowOnly('query', ['limit', 'offset']), validate, async (req, res, next) => {
  try {
    const limit = Number(req.query.limit || 100), offset = Number(req.query.offset || 0);
    const { rows: users, count } = await User.findAndCountAll({
      attributes: { exclude: ['passwordHash', 'recoveryCodes', 'emailVerificationTokenHash', 'emailVerificationExpiresAt'] },
      include: [{ model: Community, as: 'community', attributes: ['id', 'name'] }],
      order: [['createdAt', 'DESC']],
      limit, offset
    });
    res.json({ users, pagination: { limit, offset, total: count } });
  } catch (err) { next(err); }
});

router.get('/users/lockouts', authenticate, allow('ADMIN'), allowOnly('query', []), async (req, res, next) => {
  try {
    const users = await User.findAll({ where: { lockedUntil: { [Op.gt]: new Date() } }, attributes: ['id', 'fullName', 'email', 'role', 'communityId', 'failedLoginAttempts', 'lockedUntil'], order: [['lockedUntil', 'DESC']] });
    res.json({ users });
  } catch (err) { next(err); }
});

router.post('/users/:id/revoke-sessions', authenticate, allow('ADMIN'), [param('id').isInt({ min: 1 })], allowOnly('body', []), validate, async (req, res, next) => {
  try {
    const user = await User.findByPk(req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });
    user.tokenVersion = Number(user.tokenVersion || 0) + 1;
    await user.save();
    await audit(req, 'USER_SESSIONS_REVOKED', 'User', user.id, { role: user.role });
    res.json({ message: 'All sessions for this account have been revoked.' });
  } catch (err) { next(err); }
});

router.patch('/users/:id/role', authenticate, allow('ADMIN'), [param('id').isInt({ min: 1 }), body('role').isIn(['ADMIN', 'COMMITTEE', 'TECHNICIAN', 'COMMUNITY']), body('communityId').optional({ nullable: true }).isInt({ min: 1 })], allowOnly('body', ['role', 'communityId']), validate, async (req, res, next) => {
  try {
    const transaction = await sequelize.transaction();
    try {
      const user = await User.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
      if (!user) { await transaction.rollback(); return res.status(404).json({ error: 'User not found.' }); }
      const communityId = req.body.communityId === undefined ? user.communityId : req.body.communityId;
      if (req.body.role !== 'ADMIN' && !communityId) { await transaction.rollback(); return res.status(400).json({ error: 'A community is required for this role.' }); }
      if (communityId) { const community = await Community.findByPk(communityId, { transaction }); if (!community || !community.active) { await transaction.rollback(); return res.status(400).json({ error: 'Select an active community.' }); } }
      if (user.id === req.user.id && req.body.role !== 'ADMIN') { await transaction.rollback(); return res.status(400).json({ error: 'You cannot remove your own administrator role.' }); }
      if (user.role === 'ADMIN' && user.active && user.approvalStatus === 'APPROVED' && req.body.role !== 'ADMIN') {
        const admins = await User.findAll({ where: { role: 'ADMIN', active: true, approvalStatus: 'APPROVED' }, attributes: ['id'], transaction, lock: transaction.LOCK.UPDATE });
        if (admins.length <= 1) { await transaction.rollback(); return res.status(409).json({ error: 'The last active administrator cannot be demoted.' }); }
      }
      await user.update({ role: req.body.role, communityId: req.body.role === 'ADMIN' ? (req.body.communityId || null) : communityId, tokenVersion: Number(user.tokenVersion || 0) + 1 }, { transaction });
      await transaction.commit();
      await audit(req, 'USER_ROLE_CHANGED', 'User', user.id, { role: user.role, communityId: user.communityId });
      res.json({ user: safeUser(user) });
    } catch (error) { if (!transaction.finished) await transaction.rollback(); throw error; }
  } catch (e) { next(e) }
});

router.get('/users/:id/activity', authenticate, allow('ADMIN'), [param('id').isInt({ min: 1 })], allowOnly('query', []), validate, async (req, res, next) => {
  try { const user = await User.findByPk(req.params.id, { attributes: ['id', 'fullName', 'email'] }); if (!user) return res.status(404).json({ error: 'User not found.' }); const activity = await AuditLog.findAll({ where: { userId: user.id }, order: [['createdAt', 'DESC']], limit: 100 }); res.json({ user, activity }); } catch (e) { next(e) }
});

router.patch('/users/:id/active', authenticate, allow('ADMIN'), [param('id').isInt({ min: 1 }), body('active').isBoolean()], allowOnly('body', ['active']), validate, async (req, res, next) => {
  const transaction = await sequelize.transaction();
  try {
    const user = await User.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!user) { await transaction.rollback(); return res.status(404).json({ error: 'User not found.' }); }
    if (user.id === req.user.id && req.body.active === false) { await transaction.rollback(); return res.status(400).json({ error: 'You cannot deactivate your own signed-in administrator account.' }); }
    if (user.role === 'ADMIN' && user.active && user.approvalStatus === 'APPROVED' && req.body.active === false) { const admins = await User.findAll({ where: { role: 'ADMIN', active: true, approvalStatus: 'APPROVED' }, attributes: ['id'], transaction, lock: transaction.LOCK.UPDATE }); if (admins.length <= 1) { await transaction.rollback(); return res.status(409).json({ error: 'The last active administrator cannot be deactivated.' }); } }
    user.active = req.body.active === true || req.body.active === 'true';
    user.tokenVersion = Number(user.tokenVersion || 0) + 1;
    if (user.active && user.approvalStatus !== 'APPROVED') { user.approvalStatus = 'APPROVED'; user.approvedById = req.user.id; user.approvedAt = new Date(); }
    await user.save({ transaction });
    await transaction.commit();
    await audit(req, user.active ? 'USER_ACTIVATED' : 'USER_DEACTIVATED', 'User', user.id, { active: user.active, role: user.role, communityId: user.communityId });
    res.json({ user: safeUser(user) });
  } catch (e) { if (!transaction.finished) await transaction.rollback(); next(e) }
});

router.get('/technicians', authenticate, allow('ADMIN', 'COMMITTEE'), [query('communityId').optional().isInt({ min: 1 }), query('includeCommittee').optional().isBoolean()], allowOnly('query', ['communityId', 'includeCommittee']), validate, async (req, res, next) => {
  try {
    const communityId = req.user.role === 'COMMITTEE' ? req.user.communityId : (req.query.communityId || req.user.communityId);
    if (req.user.role === 'COMMITTEE' && !communityId) return res.status(403).json({ error: 'This account is not assigned to a community.' });
    const where = { role: req.query.includeCommittee === 'true' ? { [Op.in]: ['TECHNICIAN', 'COMMITTEE'] } : 'TECHNICIAN', active: true, approvalStatus: 'APPROVED' };
    if (communityId) where.communityId = communityId;
    res.json({ technicians: await User.findAll({ where, attributes: ['id', 'fullName', 'email', 'communityId'], order: [['fullName', 'ASC']] }) });
  } catch (err) { next(err); }
});

router.post('/users', authenticate, allow('ADMIN'), [body('fullName').trim().isLength({ min: 2, max: 120 }), body('email').isEmail().isLength({ max: 190 }).normalizeEmail(), body('password').custom(passwordRules).withMessage('Use 12–128 UTF-8 bytes with uppercase and lowercase letters, a number, and a symbol.'), body('role').isIn(['ADMIN', 'COMMITTEE', 'TECHNICIAN', 'COMMUNITY']), body('communityId').optional({ nullable: true }).isInt({ min: 1 }), body('phone').optional({ checkFalsy: true }).matches(/^\+?[0-9\s()-]{7,20}$/), body('expiresAt').optional({ nullable: true }).isISO8601()], allowOnly('body', ['fullName', 'email', 'password', 'role', 'communityId', 'phone', 'expiresAt']), validate, async (req, res, next) => {
  try {
    const { fullName, email, password, role, communityId, phone, expiresAt } = req.body;
    if (role !== 'ADMIN' && !communityId) return res.status(400).json({ error: 'A community is required for committee, technician, and community accounts.' });
    if (communityId) { const community = await Community.findByPk(communityId); if (!community || !community.active) return res.status(400).json({ error: 'Select an active community.' }); }
    if (expiresAt && new Date(expiresAt) <= new Date()) return res.status(400).json({ error: 'Account expiry must be in the future.' });
    const user = await User.create({ fullName, email, phone, role, communityId: communityId || null, passwordHash: await bcrypt.hash(password, 12), active: true, approvalStatus: 'APPROVED', approvedById: req.user.id, approvedAt: new Date(), expiresAt: expiresAt || null });
    await audit(req, 'CREATE', 'User', user.id, { role });
    const response = { user: safeUser(user) };
    if (role === 'ADMIN') {
      const codes = generateRecoveryCodes();
      await user.update({ recoveryCodes: hashCodeRecovery(codes) });
      response.recoveryCodes = codes;
      response.message = 'Administrator created. Store these recovery codes securely; they are shown only once.';
    }
    res.status(201).json(response);
  } catch (err) { next(err); }
});

// ── Session management ────────────────────────────────────────────────
router.get('/sessions', authenticate, allowOnly('query', []), async (req, res, next) => {
  try {
    const sessions = await Session.findAll({ where: { userId: req.user.id, revokedAt: null, expiresAt: { [Op.gt]: new Date() } }, attributes: ['id', 'ipAddress', 'userAgent', 'createdAt', 'lastSeenAt'], order: [['lastSeenAt', 'DESC']] });
    res.json({ sessions: sessions.map(s => ({ ...s.toJSON(), current: s.id === req.sessionId })) });
  } catch (err) { next(err); }
});

router.delete('/sessions/:id', authenticate, [require('express-validator').param('id').isUUID()], allowOnly('body', []), validate, async (req, res, next) => {
  try {
    const session = await Session.findOne({ where: { id: req.params.id, userId: req.user.id } });
    if (!session) return res.status(404).json({ error: 'Session not found.' });
    if (session.id === req.sessionId) return res.status(400).json({ error: 'You cannot revoke your current session here. Sign out instead.' });
    await session.update({ revokedAt: new Date() });
    await audit(req, 'SESSION_REVOKED', 'User', req.user.id, { sessionId: session.id });
    res.json({ message: 'Session revoked.' });
  } catch (err) { next(err); }
});

// ── Administrator account recovery ────────────────────────────────────
router.post('/me/recovery-codes', authenticate, allow('ADMIN'), allowOnly('body', []), async (req, res, next) => {
  try {
    const codes = generateRecoveryCodes();
    const user = await User.findByPk(req.user.id);
    user.recoveryCodes = hashCodeRecovery(codes);
    await user.save();
    await audit(req, 'RECOVERY_CODES_REGENERATED', 'User', user.id);
    res.json({ recoveryCodes: codes, message: 'New recovery codes generated. The previous codes are now invalid. Store these securely; they are shown only once.' });
  } catch (err) { next(err); }
});

router.post('/admin-recovery', adminRecoveryRateLimit, [body('email').isEmail().isLength({ max: 190 }).normalizeEmail(), body('recoveryCode').trim().isLength({ min: 10, max: 20 }), body('newPassword').custom(passwordRules).withMessage('Use 12–128 UTF-8 bytes with uppercase and lowercase letters, a number, and a symbol.')], allowOnly('body', ['email', 'recoveryCode', 'newPassword']), validate, async (req, res, next) => {
  try {
    const user = await User.findOne({ where: { email: req.body.email, role: 'ADMIN' } });
    if (!user || !Array.isArray(user.recoveryCodes) || user.recoveryCodes.length === 0) return res.status(401).json({ error: 'Recovery is unavailable for this account.' });
    const normalized = req.body.recoveryCode.replace(/-/g, '').toUpperCase();
    const codeHash = hashToken(normalized);
    const index = user.recoveryCodes.indexOf(codeHash);
    if (index < 0) return res.status(401).json({ error: 'The recovery code is invalid.' });
    const remaining = user.recoveryCodes.filter((_, i) => i !== index);
    await user.update({ recoveryCodes: remaining, passwordHash: await bcrypt.hash(req.body.newPassword, 12), tokenVersion: Number(user.tokenVersion || 0) + 1, failedLoginAttempts: 0, lockedUntil: null, active: true, approvalStatus: 'APPROVED' });
    await Session.destroy({ where: { userId: user.id } });
    await audit({ ...req, user }, 'ADMIN_ACCOUNT_RECOVERED', 'User', user.id, { remainingCodes: remaining.length });
    res.json({ message: 'Administrator account recovered. Sign in with your new password. Remember to generate fresh recovery codes.' });
  } catch (err) { next(err); }
});

// ── Bulk approval ─────────────────────────────────────────────────────
router.post('/users/bulk-approval', authenticate, allow('ADMIN', 'COMMITTEE'), [body('ids').isArray({ min: 1, max: 100 }), body('ids.*').isInt({ min: 1 }), body('approvalStatus').isIn(['APPROVED', 'REJECTED']), body('rejectionReason').optional({ nullable: true }).isString().isLength({ max: 500 })], allowOnly('body', ['ids', 'approvalStatus', 'rejectionReason']), validate, async (req, res, next) => {
  const transaction = await sequelize.transaction();
  try {
    const users = await User.findAll({ where: { id: { [Op.in]: req.body.ids } }, transaction, lock: transaction.LOCK.UPDATE });
    const results = [];
    for (const user of users) {
      if (user.role === 'ADMIN') { results.push({ id: user.id, status: 'SKIPPED', reason: 'Administrator accounts cannot be bulk-approved.' }); continue; }
      if (req.user.role === 'COMMITTEE' && (!req.user.communityId || user.communityId !== req.user.communityId)) { results.push({ id: user.id, status: 'SKIPPED', reason: 'Outside your community.' }); continue; }
      if (user.approvalStatus !== 'PENDING') { results.push({ id: user.id, status: 'SKIPPED', reason: 'Not pending.' }); continue; }
      if (req.body.approvalStatus === 'APPROVED' && !user.emailVerified) { results.push({ id: user.id, status: 'SKIPPED', reason: 'Email not verified.' }); continue; }
      user.approvalStatus = req.body.approvalStatus;
      user.active = req.body.approvalStatus === 'APPROVED';
      user.tokenVersion = Number(user.tokenVersion || 0) + 1;
      user.rejectionReason = req.body.approvalStatus === 'REJECTED' ? String(req.body.rejectionReason || '').trim().slice(0, 500) || 'Your registration was not approved.' : null;
      user.approvedById = req.user.id;
      user.approvedAt = user.active ? new Date() : null;
      await user.save({ transaction });
      await audit(req, `REGISTRATION_${req.body.approvalStatus}`, 'User', user.id, { bulk: true, communityId: user.communityId }, { transaction });
      results.push({ id: user.id, status: req.body.approvalStatus });
    }
    await transaction.commit();
    res.json({ results, summary: { approved: results.filter(r => r.status === 'APPROVED').length, rejected: results.filter(r => r.status === 'REJECTED').length, skipped: results.filter(r => r.status === 'SKIPPED').length } });
  } catch (err) { if (!transaction.finished) await transaction.rollback(); next(err); }
});

// ── Administrator activity summary ────────────────────────────────────
router.get('/admin/activity-summary', authenticate, allow('ADMIN'), allowOnly('query', []), async (req, res, next) => {
  try {
    const since = new Date(Date.now() - 7 * 86400000);
    const [totalUsers, activeUsers, pendingUsers, lockedUsers, expiredUsers, recentLogins, recentRegistrations, recentChanges] = await Promise.all([
      User.count(),
      User.count({ where: { active: true, approvalStatus: 'APPROVED' } }),
      User.count({ where: { approvalStatus: 'PENDING' } }),
      User.count({ where: { lockedUntil: { [Op.gt]: new Date() } } }),
      User.count({ where: { expiresAt: { [Op.lte]: new Date() } } }),
      AuditLog.count({ where: { action: 'LOGIN', createdAt: { [Op.gte]: since } } }),
      AuditLog.count({ where: { action: { [Op.in]: ['REGISTER_PENDING', 'REGISTRATION_RESUBMITTED'] }, createdAt: { [Op.gte]: since } } }),
      AuditLog.count({ where: { createdAt: { [Op.gte]: since }, action: { [Op.notIn]: ['LOGIN', 'LOGIN_FAILED', 'LOGOUT'] } } })
    ]);
    res.json({ summary: { totalUsers, activeUsers, pendingUsers, lockedUsers, expiredUsers, recentLogins, recentRegistrations, recentChanges, windowDays: 7 } });
  } catch (err) { next(err); }
});

// ── Password policy + notification settings ───────────────────────────
const PASSWORD_POLICY_KEY = 'password_policy';
const NOTIFICATION_SETTINGS_KEY = 'notification_settings';
function defaultPasswordPolicy() {
  return { minLength: Number(process.env.PASSWORD_MIN_LENGTH || 12), requireUpper: true, requireLower: true, requireDigit: true, requireSymbol: true };
}
router.get('/admin/settings', authenticate, allow('ADMIN'), allowOnly('query', []), async (req, res, next) => {
  try {
    const rows = await AppSetting.findAll({ where: { key: { [Op.in]: [PASSWORD_POLICY_KEY, NOTIFICATION_SETTINGS_KEY] } } });
    const map = Object.fromEntries(rows.map(r => [r.key, r.value]));
    res.json({ passwordPolicy: map[PASSWORD_POLICY_KEY] || defaultPasswordPolicy(), notificationSettings: map[NOTIFICATION_SETTINGS_KEY] || { emailOnRegistration: true, emailOnApproval: true, emailOnMaintenance: true } });
  } catch (err) { next(err); }
});
router.put('/admin/settings', authenticate, allow('ADMIN'), [body('passwordPolicy').optional().custom(v => v === undefined || (v && typeof v === 'object' && !Array.isArray(v))), body('notificationSettings').optional().custom(v => v === undefined || (v && typeof v === 'object' && !Array.isArray(v)))], allowOnly('body', ['passwordPolicy', 'notificationSettings']), validate, async (req, res, next) => {
  try {
    const updates = [];
    if (req.body.passwordPolicy) updates.push([PASSWORD_POLICY_KEY, req.body.passwordPolicy]);
    if (req.body.notificationSettings) updates.push([NOTIFICATION_SETTINGS_KEY, req.body.notificationSettings]);
    for (const [key, value] of updates) {
      await AppSetting.upsert({ key, value });
    }
    invalidateNotificationSettingsCache();
    await audit(req, 'ADMIN_SETTINGS_UPDATED', 'AppSetting', null, { keys: updates.map(u => u[0]) });
    res.json({ message: 'Settings updated.' });
  } catch (err) { next(err); }
});

// ── Email delivery monitoring (ADMIN) ─────────────────────────────────
router.get('/admin/email-status', authenticate, allow('ADMIN'), allowOnly('query', []), async (req, res, next) => {
  try {
    const configured = Boolean(process.env.EMAIL_API_KEY && process.env.EMAIL_FROM);
    res.json({
      provider: 'resend',
      configured,
      from: configured ? process.env.EMAIL_FROM : null,
      recent: sendEmail.getRecentDeliveries(),
    });
  } catch (err) { next(err); }
});

router.post('/admin/email-test', authenticate, allow('ADMIN'), loginRateLimit, allowOnly('body', []), async (req, res, next) => {
  try {
    const result = await sendEmail({ to: req.user.email, subject: 'Wollo Water email test', text: 'This is a test email to confirm outbound delivery is configured correctly.' });
    if (!result.sent) await alertAdminsEmailFailure('Test email', result.status, req.user.email);
    await audit(req, 'EMAIL_TEST_SENT', 'User', req.user.id, { status: result.status });
    res.json({ status: result.status, sent: result.sent });
  } catch (err) { next(err); }
});

// ── Account recovery audit history (ADMIN) ────────────────────────────
router.get('/users/:id/recovery-history', authenticate, allow('ADMIN'), [require('express-validator').param('id').isInt({ min: 1 })], allowOnly('query', []), validate, async (req, res, next) => {
  try {
    const history = await AuditLog.findAll({
      where: { entityType: 'User', entityId: Number(req.params.id), action: { [Op.in]: ['PASSWORD_RESET_REQUESTED', 'PASSWORD_RESET_COMPLETED', 'ADMIN_ACCOUNT_RECOVERED', 'RECOVERY_CODES_REGENERATED'] } },
      order: [['createdAt', 'DESC']],
      limit: 200,
    });
    res.json({ history });
  } catch (err) { next(err); }
});

module.exports = router;
module.exports.isResetTokenValid = isResetTokenValid;
