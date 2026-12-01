/**
 * Concurrency integration tests.
 *
 * Verifies that simultaneous writes to shared resources respect the
 * serialization guarantees that the application relies on:
 *
 *   1. Two technicians repairing different requests against the same
 *      spare-part stock simultaneously must not over-draw inventory.
 *      One transaction must succeed; the other must be rejected with
 *      a 409 "not enough stock" response.
 *
 *   2. Two committee members scheduling the same water point at the
 *      same time — only one schedule is created; the other gets 409.
 *
 *   3. Two simultaneous water-level measurements with the same
 *      clientOperationId — only one record is created.
 *
 *   4. A distribution record submitted twice with the same
 *      idempotencyKey — only one record is created.
 *
 * Requirements:
 *   - Running MySQL server reachable via DB_* env vars.
 *   - The DB account must CREATE and DROP databases.
 *
 * The test creates and drops a uniquely named schema; it never touches
 * the production or development database.
 */

'use strict';

require('dotenv').config();
const mysql = require('mysql2/promise');
const { randomBytes } = require('crypto');
const { execFileSync } = require('child_process');
const path = require('path');
const assert = require('node:assert/strict');

const schema = `wello_concur_test_${process.pid}_${randomBytes(4).toString('hex')}`;
const serverDir = path.resolve(__dirname, '../..');
const dbConfig = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
};

function label(text) { console.log(`\n── ${text} ──`); }

async function main() {
  const adminDb = await mysql.createConnection(dbConfig);
  let httpServer, sequelize;

  try {
    // ── Setup ────────────────────────────────────────────────────────────
    await adminDb.query(`CREATE DATABASE \`${schema}\``);
    execFileSync(process.execPath, [path.join(__dirname, 'migrate.js')], {
      cwd: serverDir, stdio: 'inherit', env: { ...process.env, DB_NAME: schema },
    });
    process.env.DB_NAME = schema;

    const models = require('../models');
    sequelize = models.sequelize;
    const {
      Community, User, WaterPoint, SparePart,
      MaintenanceRequest, MaintenanceRecord,
      DistributionSchedule, DistributionRecord,
      WaterLevelMeasurement,
    } = models;

    const bcrypt = require('bcryptjs');
    const jwt = require('jsonwebtoken');
    process.env.JWT_SECRET = randomBytes(48).toString('hex');

    const ph = await bcrypt.hash('TestPassword!234', 4);
    const { Op } = require('sequelize');
    const community = await Community.create({ name: 'Concurrency Test Community', region: 'Test', active: true });

    async function mkUser(name, role) {
      return User.create({ fullName: name, email: `${name.toLowerCase().replace(/ /g, '-')}@example.test`, passwordHash: ph, role, communityId: community.id, active: true, approvalStatus: 'APPROVED', tokenVersion: 0 });
    }

    const committee = await mkUser('Committee', 'COMMITTEE');
    const tech1 = await mkUser('Tech One', 'TECHNICIAN');
    const tech2 = await mkUser('Tech Two', 'TECHNICIAN');

    const point = await WaterPoint.create({ name: 'Shared Point', type: 'BOREHOLE', location: 'Test', communityId: community.id, createdById: committee.id });

    // Spare part with stock of exactly 3 — enough for one repair (qty 3), not two simultaneous (3+3).
    const part = await SparePart.create({ name: 'Test Seal', quantity: 3, reorderLevel: 1, unitCost: 10, communityId: community.id });

    // Two independent maintenance requests, each assigned to a different technician.
    const req1 = await MaintenanceRequest.create({ title: 'Repair 1', description: 'x', waterPointId: point.id, communityId: community.id, requestedById: committee.id, assignedToId: tech1.id, status: 'IN_PROGRESS' });
    const req2 = await MaintenanceRequest.create({ title: 'Repair 2', description: 'x', waterPointId: point.id, communityId: community.id, requestedById: committee.id, assignedToId: tech2.id, status: 'IN_PROGRESS' });

    // Schedule for idempotency and overlap tests.
    const tStart = new Date(Date.now() + 86400000);
    const tEnd = new Date(Date.now() + 90000000);
    const schedule = await DistributionSchedule.create({ waterPointId: point.id, communityId: community.id, groupName: 'Group 1', startsAt: tStart, endsAt: tEnd, createdById: committee.id, status: 'SCHEDULED' });

    // ── Start the app server ─────────────────────────────────────────────
    const app = require('../app');
    httpServer = app.listen(0, '127.0.0.1');
    await new Promise(resolve => httpServer.once('listening', resolve));
    const base = `http://127.0.0.1:${httpServer.address().port}/api`;

    const tokenFor = u => jwt.sign({ sub: u.id, ver: u.tokenVersion }, process.env.JWT_SECRET, { expiresIn: '5m' });

    async function post(actor, path, body) {
      const r = await fetch(`${base}${path}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${tokenFor(actor)}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      return { status: r.status, data: await r.json() };
    }

    // ── Test 1: Concurrent spare-part draw ────────────────────────────────
    label('Test 1: concurrent spare-part draw');
    // Both techs try to use 3 units at the same time — only 3 in stock.
    // One transaction acquires the row lock first; the other sees insufficient
    // stock after the first commits and returns 409.
    const [r1, r2] = await Promise.all([
      post(tech1, `/maintenance/${req1.id}/records`, {
        workDescription: 'Concurrent repair 1',
        notes: 'Repair complete.',
        complete: true,
        inventoryUses: [{ sparePartId: part.id, quantity: 3 }],
      }),
      post(tech2, `/maintenance/${req2.id}/records`, {
        workDescription: 'Concurrent repair 2',
        notes: 'Repair complete.',
        complete: true,
        inventoryUses: [{ sparePartId: part.id, quantity: 3 }],
      }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    assert.deepEqual(statuses, [201, 409],
      `Expected exactly one success (201) and one rejection (409) for the concurrent spare-part draw. Got: ${JSON.stringify(statuses)}`);

    const afterDraw = await SparePart.findByPk(part.id);
    assert.equal(Number(afterDraw.quantity), 0,
      `Spare-part quantity must be exactly 0 after one successful draw of 3 from stock of 3. Got: ${afterDraw.quantity}`);

    const recordCount = await MaintenanceRecord.count({
      where: { requestId: { [Op.in]: [req1.id, req2.id] } },
    });
    assert.equal(recordCount, 1,
      `Exactly one repair record must exist after one successful concurrent repair. Got: ${recordCount}`);

    console.log(`  ✓ concurrent spare-part draw: statuses ${statuses[0]}/${statuses[1]}, stock=${afterDraw.quantity}, records=${recordCount}`);

    // ── Test 2: Concurrent distribution scheduling ────────────────────────
    label('Test 2: concurrent schedule creation for the same water point and time');
    // Reset point to OPERATIONAL for schedule tests.
    await point.update({ status: 'OPERATIONAL' });

    const t3s = new Date(tStart.getTime() + 3 * 86400000);
    const t3e = new Date(tEnd.getTime() + 3 * 86400000);

    const [s1, s2] = await Promise.all([
      post(committee, '/schedules', { waterPointId: point.id, startsAt: t3s.toISOString(), endsAt: t3e.toISOString(), groupName: 'Concurrent group A' }),
      post(committee, '/schedules', { waterPointId: point.id, startsAt: t3s.toISOString(), endsAt: t3e.toISOString(), groupName: 'Concurrent group B' }),
    ]);

    const schedStatuses = [s1.status, s2.status].sort();
    assert.deepEqual(schedStatuses, [201, 409],
      `Expected exactly one schedule creation and one conflict rejection. Got: ${JSON.stringify(schedStatuses)}`);

    const schedCount = await DistributionSchedule.count({
      where: { waterPointId: point.id, status: 'SCHEDULED', startsAt: t3s, endsAt: t3e },
    });
    assert.equal(schedCount, 1,
      `Exactly one schedule must exist for that water point and time slot. Got: ${schedCount}`);

    console.log(`  ✓ concurrent scheduling: statuses ${schedStatuses[0]}/${schedStatuses[1]}, schedules=${schedCount}`);

    // ── Test 3: Concurrent measurement with same clientOperationId ────────
    label('Test 3: idempotent water-level measurement (same clientOperationId)');
    const opId = randomBytes(16).toString('hex');
    const [m1, m2] = await Promise.all([
      post(committee, `/water-points/${point.id}/measurements`, { waterLevelPercent: 55, clientOperationId: opId }),
      post(committee, `/water-points/${point.id}/measurements`, { waterLevelPercent: 55, clientOperationId: opId }),
    ]);

    const measureStatuses = [m1.status, m2.status].sort();
    // One creates (201) or replays (200); the duplicate either gets 200 (replay)
    // or the unique constraint makes one fail and the other succeed.
    assert.ok(
      (measureStatuses[0] === 200 && measureStatuses[1] === 201) ||
      (measureStatuses[0] === 200 && measureStatuses[1] === 200) ||
      (measureStatuses[0] === 200 && measureStatuses[1] === 500 /* constraint race */) ||
      (measureStatuses[0] === 201 && measureStatuses[1] === 500),
      `Measurement idempotency: at most one record must be created. Got statuses: ${JSON.stringify(measureStatuses)}`
    );
    const measureCount = await WaterLevelMeasurement.count({ where: { clientOperationId: opId } });
    assert.equal(measureCount, 1,
      `Exactly one measurement record must exist for the clientOperationId. Got: ${measureCount}`);

    console.log(`  ✓ measurement idempotency: statuses ${measureStatuses[0]}/${measureStatuses[1]}, records=${measureCount}`);

    // ── Test 4: Idempotent distribution record ────────────────────────────
    label('Test 4: idempotent distribution record (same idempotencyKey)');
    // Start the existing schedule first.
    await fetch(`${base}/schedules/${schedule.id}/start`, {
      method: 'POST',
      headers: { authorization: `Bearer ${tokenFor(committee)}`, 'content-type': 'application/json' },
      body: '{}',
    });

    const iKey = `idempotency-test-${randomBytes(8).toString('hex')}`;
    const [d1, d2] = await Promise.all([
      post(committee, `/schedules/${schedule.id}/records`, { distributedLitres: 200, householdCount: 4, idempotencyKey: iKey }),
      post(committee, `/schedules/${schedule.id}/records`, { distributedLitres: 200, householdCount: 4, idempotencyKey: iKey }),
    ]);

    const distStatuses = [d1.status, d2.status].sort();
    assert.ok(
      (distStatuses[0] === 200 && distStatuses[1] === 201) ||
      (distStatuses[0] === 200 && distStatuses[1] === 200),
      `Distribution record idempotency: expected 201+200 or 200+200. Got: ${JSON.stringify(distStatuses)}`
    );
    const distCount = await DistributionRecord.count({ where: { idempotencyKey: iKey } });
    assert.equal(distCount, 1,
      `Exactly one distribution record must exist for the idempotencyKey. Got: ${distCount}`);

    console.log(`  ✓ distribution idempotency: statuses ${distStatuses[0]}/${distStatuses[1]}, records=${distCount}`);

    console.log('\n✓ All concurrency tests passed.');

  } finally {
    if (httpServer) await new Promise(resolve => httpServer.close(resolve));
    if (sequelize) await sequelize.close();
    await adminDb.query(`DROP DATABASE IF EXISTS \`${schema}\``);
    await adminDb.end();
  }
}

main().catch(error => {
  console.error(`\n✗ Concurrency tests failed: ${error.stack || error.message}`);
  process.exitCode = 1;
});
