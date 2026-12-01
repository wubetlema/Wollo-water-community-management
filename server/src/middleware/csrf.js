const crypto = require('crypto');
const { parseCookies } = require('./auth');

const protectedMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
module.exports = function csrfProtection(req, res, next) {
  if (!protectedMethods.has(req.method)) return next();
  const cookies = parseCookies(req.headers.cookie);
  // Bearer credentials are not sent automatically by browsers, so they do not need CSRF protection.
  if (!cookies.wello_session) return next();
  const cookieToken = cookies.wello_csrf || '';
  const headerToken = req.headers['x-csrf-token'] || '';
  const a = Buffer.from(cookieToken);
  const b = Buffer.from(headerToken);
  if (!cookieToken || !headerToken || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(403).json({ error: 'CSRF validation failed. Refresh the page and try again.' });
  }
  next();
};
