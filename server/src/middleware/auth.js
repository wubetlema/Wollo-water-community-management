const jwt = require('jsonwebtoken');
const { User, Community, Session } = require('../models');

function recordDenied(req, action) {
  const { AuditLog } = require('../models');
  AuditLog.create({ userId:req.user?.id||null, action, entityType:'Authorization', entityId:null, ipAddress:req.ip, details:{method:req.method,path:req.path,role:req.user?.role||null} }).catch(err=>console.error('Unable to record authorization denial:',err.message));
}

function parseCookies(header = '') {
  return Object.fromEntries(header.split(';').map(part => part.trim()).filter(Boolean).map(part => {
    const i = part.indexOf('=');
    return i < 0 ? [part, ''] : [decodeURIComponent(part.slice(0, i)), decodeURIComponent(part.slice(i + 1))];
  }));
}

async function authenticate(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.replace(/^Bearer\s+/i, '');
    const token = bearerToken || parseCookies(req.headers.cookie).wello_session;
    if (!token) return res.status(401).json({ error: 'Authentication required.' });
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findByPk(payload.sub, { attributes: { exclude: ['passwordHash'] } });
    if (!user || !user.active || user.approvalStatus !== 'APPROVED' || Number(payload.ver || 0) !== Number(user.tokenVersion || 0) || (user.lockedUntil && new Date(user.lockedUntil) > new Date())) return res.status(401).json({ error: 'Account is unavailable. Please sign in again.' });
    if (user.expiresAt && new Date(user.expiresAt) <= new Date()) return res.status(401).json({ error: 'This account has expired. Contact your administrator.' });
    if (payload.jti) {
      const session = await Session.findByPk(payload.jti);
      if (!session || session.revokedAt || new Date(session.expiresAt) <= new Date() || Number(session.userId) !== Number(user.id)) return res.status(401).json({ error: 'This session has ended. Please sign in again.' });
      req.sessionId = session.id;
      Session.update({ lastSeenAt: new Date() }, { where: { id: session.id } }).catch(() => {});
    }
    if (user.role !== 'ADMIN' && user.communityId) {
      const community = await Community.findByPk(user.communityId, { attributes: ['active'] });
      if (!community || !community.active) return res.status(401).json({ error: 'Account is unavailable. Please contact your community administrator.' });
    }
    req.user = user;
    next();
  } catch (error) {
    return res.status(401).json({ error: 'Invalid or expired token.' });
  }
}

function allow(...roles) {
  return (req, res, next) => {
    if (roles.includes(req.user.role)) return next();
    recordDenied(req,'AUTHORIZATION_DENIED');
    return res.status(403).json({ error: 'You do not have permission to perform this action.' });
  };
}

module.exports = { authenticate, allow, parseCookies, recordDenied };
