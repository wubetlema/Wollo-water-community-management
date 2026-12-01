'use strict';

// Conventional tests for password-reset token validity (expired / used / inactive).
const { test } = require('node:test');
const assert = require('node:assert');
const { isResetTokenValid } = require('../src/routes/auth');

const NOW = new Date('2026-01-01T00:00:00Z');
const future = new Date('2026-01-01T00:30:00Z');
const past = new Date('2025-12-31T23:00:00Z');

test('valid unused unexpired token for an approved user is accepted', () => {
  const reset = { usedAt: null, expiresAt: future, user: { active: true, approvalStatus: 'APPROVED' } };
  assert.strictEqual(isResetTokenValid(reset, NOW), true);
});

test('expired token is rejected', () => {
  const reset = { usedAt: null, expiresAt: past, user: { active: true, approvalStatus: 'APPROVED' } };
  assert.strictEqual(isResetTokenValid(reset, NOW), false);
});

test('already-used token is rejected', () => {
  const reset = { usedAt: new Date('2025-12-31T23:10:00Z'), expiresAt: future, user: { active: true, approvalStatus: 'APPROVED' } };
  assert.strictEqual(isResetTokenValid(reset, NOW), false);
});

test('token for an inactive or unapproved user is rejected', () => {
  assert.strictEqual(isResetTokenValid({ usedAt: null, expiresAt: future, user: { active: false, approvalStatus: 'APPROVED' } }, NOW), false);
  assert.strictEqual(isResetTokenValid({ usedAt: null, expiresAt: future, user: { active: true, approvalStatus: 'PENDING' } }, NOW), false);
});

test('missing token is rejected', () => {
  assert.strictEqual(isResetTokenValid(null, NOW), false);
  assert.strictEqual(isResetTokenValid({ usedAt: null, expiresAt: null, user: { active: true, approvalStatus: 'APPROVED' } }, NOW), false);
});