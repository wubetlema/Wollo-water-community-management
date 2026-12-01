// Central error-handling middleware.
// In production, internal details (stack traces, SQL, file paths) are never
// sent to the client — only a generic message. All unexpected errors are
// written as structured JSON via the shared logger.

'use strict';

const logger = require('../utils/logger');

function notFound(req, res) {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });
}

function errorHandler(err, req, res, next) { // eslint-disable-line no-unused-vars
  // ── Sequelize validation/constraint errors ─────────────────────────────
  if (err.name === 'SequelizeValidationError' || err.name === 'SequelizeUniqueConstraintError') {
    return res.status(400).json({ error: err.errors.map(item => item.message).join(', ') });
  }
  if (err.name === 'SequelizeForeignKeyConstraintError') {
    return res.status(400).json({ error: 'A referenced record does not exist.' });
  }

  // ── Application errors with an explicit HTTP status ───────────────────
  // These are created intentionally by route handlers (e.g. err.status = 409).
  // The message is safe to send because the handler wrote it.
  if (err.status && err.status >= 400 && err.status < 600) {
    return res.status(err.status).json({ error: err.message });
  }

  // ── Unexpected / internal errors ──────────────────────────────────────
  const isProduction = process.env.NODE_ENV === 'production';

  // Structured log — intentionally excludes req.body (may contain passwords / PII).
  logger.error('unhandled_error', {
    name: err.name,
    message: err.message,
    // stack contains file paths; omit in production logs shipped to external aggregators
    stack: !isProduction ? err.stack : undefined,
    method: req.method,
    path: req.path,
  });

  if (isProduction) {
    return res.status(500).json({ error: 'An unexpected error occurred. Please try again later.' });
  }

  res.status(500).json({
    error: err.message || 'An unexpected server error occurred.',
    stack: err.stack,
  });
}

module.exports = { notFound, errorHandler };
