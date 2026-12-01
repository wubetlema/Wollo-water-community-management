const { AuditLog } = require('../models');
const sensitiveKey = /(password|token|secret|authorization|cookie|credential)/i;
function safeDetails(value) {
  if (Array.isArray(value)) return value.map(safeDetails);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, sensitiveKey.test(key) ? '[REDACTED]' : safeDetails(item)]));
}
module.exports = function audit(req, action, entityType, entityId, details, options = {}) {
  // Audit failures propagate to the route error handler instead of disappearing silently.
  return AuditLog.create({ userId: req.user?.id || null, action, entityType, entityId, details: safeDetails(details), ipAddress: req.ip }, options);
};
