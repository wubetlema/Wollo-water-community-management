/**
 * ApiError — a typed application error that carries an HTTP status and a
 * safe, human-readable message.
 *
 * Route handlers create these for expected failure conditions (bad input,
 * missing records, permission denials). The central error handler in
 * errors.js detects them via `err.status` and sends the message verbatim.
 * Unexpected errors (database failures, programming bugs) are caught by the
 * same handler but their internal messages are never forwarded to the client
 * in production.
 *
 * Usage:
 *   const { ApiError } = require('../middleware/apiError');
 *   throw new ApiError(409, 'A schedule already overlaps this time slot.');
 *   throw ApiError.notFound('Water point');
 *   throw ApiError.forbidden();
 */

'use strict';

class ApiError extends Error {
  /**
   * @param {number} status  HTTP status code (4xx or 5xx)
   * @param {string} message Safe message sent to the client
   */
  constructor(status, message) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }

  // ── Convenience factories ──────────────────────────────────────���────────

  static badRequest(message = 'Invalid request.') {
    return new ApiError(400, message);
  }

  static unauthorized(message = 'Authentication required.') {
    return new ApiError(401, message);
  }

  static forbidden(message = 'You do not have permission to perform this action.') {
    return new ApiError(403, message);
  }

  static notFound(entity = 'Record') {
    return new ApiError(404, `${entity} not found.`);
  }

  static conflict(message = 'This operation conflicts with an existing record.') {
    return new ApiError(409, message);
  }

  static gone(message = 'This resource is no longer available.') {
    return new ApiError(410, message);
  }

  static unprocessable(message = 'The submitted data could not be processed.') {
    return new ApiError(422, message);
  }

  static tooManyRequests(message = 'Too many requests. Please try again later.') {
    return new ApiError(429, message);
  }

  static internal(message = 'An unexpected error occurred.') {
    return new ApiError(500, message);
  }
}

module.exports = { ApiError };
