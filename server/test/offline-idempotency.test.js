'use strict';

// Guards the DB-level idempotency guarantees that make offline synchronization safe.
// If someone drops the unique indexes, offline replays could create duplicates.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const migrationsDir = path.join(__dirname, '..', 'migrations');
const migrationText = fs.readdirSync(migrationsDir)
  .filter(name => name.endsWith('.js'))
  .map(name => fs.readFileSync(path.join(migrationsDir, name), 'utf8'))
  .join('\n');

test('client_operation_id has a unique index migration', () => {
  assert.match(migrationText, /client_operation_id[\s\S]{0,80}unique:\s*true|unique:\s*true[\s\S]{0,80}client_operation_id/);
});

test('distribution idempotency_key has a unique constraint migration', () => {
  // Defined via the unique-constraint helper as distribution_records_idempotency_key_uq.
  assert.match(migrationText, /distribution_records_idempotency_key_uq/);
});

test('offline-capable models declare the operation id column', () => {
  const models = require('../src/models');
  for (const name of ['CommunityReport', 'MaintenanceRequest', 'WaterLevelMeasurement', 'WaterPointInspection']) {
    assert.ok(models[name].rawAttributes.clientOperationId, `${name} must declare clientOperationId`);
  }
  assert.ok(models.DistributionRecord.rawAttributes.idempotencyKey, 'DistributionRecord must declare idempotencyKey');
});