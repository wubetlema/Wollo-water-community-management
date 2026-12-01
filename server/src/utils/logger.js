/**
 * Structured logger.
 *
 * In production every entry is emitted as a single-line JSON object on stdout
 * so a log aggregator (Datadog, Loki, CloudWatch, etc.) can parse it without
 * a custom pattern. Fields are always in the same order and position, and no
 * free-form strings mix with structured fields.
 *
 * In development the same data is emitted as readable coloured text so the
 * console stays usable without a log viewer.
 *
 * Usage:
 *   const logger = require('./logger');
 *   logger.info('server_start', { port: 4000 });
 *   logger.warn('slow_query', { durationMs: 1200 });
 *   logger.error('unhandled_error', { name: err.name, message: err.message, stack: err.stack });
 *
 * Never pass user-controlled values as the event name. Never pass req.body
 * (may contain passwords / PII) as a context field.
 */

'use strict';

const isProd = process.env.NODE_ENV === 'production';

const LEVEL_NUM = { debug: 10, info: 20, warn: 30, error: 40 };
const COLOURS   = { debug: '\x1b[36m', info: '\x1b[32m', warn: '\x1b[33m', error: '\x1b[31m' };
const RESET     = '\x1b[0m';

function write(level, event, context = {}) {
  const ts = new Date().toISOString();

  if (isProd) {
    // Single-line JSON — log aggregators rely on this never containing newlines.
    const entry = { ts, level, event, ...context };
    // Remove undefined fields so the JSON stays compact.
    const clean = Object.fromEntries(Object.entries(entry).filter(([, v]) => v !== undefined));
    process.stdout.write(JSON.stringify(clean) + '\n');
  } else {
    const colour = COLOURS[level] || '';
    const ctxStr = Object.keys(context).length ? ' ' + JSON.stringify(context) : '';
    process.stdout.write(`${colour}[${level.toUpperCase()}]${RESET} ${ts} ${event}${ctxStr}\n`);
  }
}

const logger = {
  debug : (event, ctx) => write('debug', event, ctx),
  info  : (event, ctx) => write('info',  event, ctx),
  warn  : (event, ctx) => write('warn',  event, ctx),
  error : (event, ctx) => write('error', event, ctx),

  /**
   * Log an HTTP request on completion.
   * Call from an Express `res.on('finish', …)` handler; never log req.body.
   */
  request(req, res, durationMs) {
    const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
    write(level, 'http_request', {
      method    : req.method,
      path      : req.path,
      status    : res.statusCode,
      durationMs: Math.round(durationMs),
      ip        : req.ip,
    });
  },
};

module.exports = logger;
