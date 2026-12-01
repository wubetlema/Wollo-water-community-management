/**
 * Community isolation and account security integration tests.
 *
 * Creates two temporary communities (A and B), one user of each meaningful
 * role in each community, then fires real HTTP requests and asserts:
 *   - Every endpoint rejects cross-community access with 403 or silently
 *     overrides the communityId.
 *   - Every role-restricted endpoint rejects insufficient roles with 403.
 *   - Query-parameter community filters are always overridden by the caller's
 *     scope (non-admins can never scope to a foreign community).
 *   - Multi-step write workflows (distribution, repair, report) remain
 *     transactional and produce correct audit entries.
 *   - Session invalidation works for logout, password change, and admin revoke.
 *   - JWT claim forgery is ignored; the database assignment always wins.
 *   - Public endpoints reject weak passwords, inactive communities, and
 *     duplicate registrations.
 *   - Paginated endpoints reject out-of-range parameters.
 *
 * Requirements:
 *   - A running MySQL server reachable via DB_* environment variables.
 *   - The DB account must be allowed to CREATE and DROP databases.
 *   - The script creates and drops a uniquely named schema; it never touches
 *     the production database.
 */

'use strict';

require('dotenv').config();
const mysql = require('mysql2/promise');
const { randomBytes } = require('crypto');
const { execFileSync } = require('child_process');
const path = require('path');
const assert = require('node:assert/strict');

const schema = `wello_scope_test_${process.pid}_${randomBytes(4).toString('hex')}`;
const serverDir = path.resolve(__dirname, '../..');
const dbConfig = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
};

// ─── helpers ────────────────────────────────────────────────────────────────

function label(section) { console.log(`\n── ${section} ──`); }

async function main() {
  const adminDb = await mysql.createConnection(dbConfig);
  let httpServer, sequelize;

  try {
    // ── Setup: isolated test database ────────────────────────────────────
    await adminDb.query(`CREATE DATABASE \`${schema}\``);
    execFileSync(process.execPath, [path.join(__dirname, 'migrate.js')], {
      cwd: serverDir, stdio: 'inherit', env: { ...process.env, DB_NAME: schema },
    });
    process.env.DB_NAME = schema;

    const models = require('../models');
    sequelize = models.sequelize;
    const {
      Community, User, WaterPoint, WaterLevelMeasurement,
      DistributionSchedule, DistributionRecord,
      CommunityReport, ReportHistory,
      MaintenanceRequest, MaintenanceRecord,
      SparePart, WaterQualityInspection, WaterPointInspection,
      Announcement, Notification, AuditLog,
    } = models;

    const bcrypt = require('bcryptjs');
    const jwt = require('jsonwebtoken');
    process.env.JWT_SECRET = (process.env.JWT_SECRET &&
      process.env.JWT_SECRET !== 'replace-with-a-long-random-secret')
      ? process.env.JWT_SECRET
      : randomBytes(48).toString('hex');

    // ── Seed ─────────────────────────────────────────────────────────────
    const a = await Community.create({ name: 'Test Community A', region: 'Test', active: true });
    const b = await Community.create({ name: 'Test Community B', region: 'Test', active: true });

    const ph = await bcrypt.hash('TestPassword!234', 4);
    async function mkUser(name, role, communityId) {
      return User.create({
        fullName: name,
        email: `${name.toLowerCase().replaceAll(' ', '.')}@example.test`,
        passwordHash: ph, role, communityId,
        active: true, approvalStatus: 'APPROVED', tokenVersion: 0,
      });
    }

    const adminUser = await mkUser('Test Admin', 'ADMIN', null);
    const committeeA = await mkUser('Committee A', 'COMMITTEE', a.id);
    const committeeB = await mkUser('Committee B', 'COMMITTEE', b.id);
    const techA = await mkUser('Technician A', 'TECHNICIAN', a.id);
    const techA2 = await mkUser('Technician A2', 'TECHNICIAN', a.id);
    const techB = await mkUser('Technician B', 'TECHNICIAN', b.id);
    const communityUserA = await mkUser('Community User A', 'COMMUNITY', a.id);
    const communityUserB = await mkUser('Community User B', 'COMMUNITY', b.id);

    const pointA = await WaterPoint.create({ name: 'Point A', type: 'BOREHOLE', location: 'A', communityId: a.id, createdById: committeeA.id });
    const pointB = await WaterPoint.create({ name: 'Point B', type: 'BOREHOLE', location: 'B', communityId: b.id, createdById: committeeB.id });

    const spareA = await SparePart.create({ name: 'Seal A', quantity: 10, reorderLevel: 2, unitCost: 5, communityId: a.id });
    const spareB = await SparePart.create({ name: 'Seal B', quantity: 10, reorderLevel: 2, unitCost: 5, communityId: b.id });

    await WaterLevelMeasurement.create({ waterPointId: pointA.id, waterLevelPercent: 60, recordedById: committeeA.id });
    await WaterLevelMeasurement.create({ waterPointId: pointB.id, waterLevelPercent: 10, recordedById: committeeB.id });

    const tFuture = new Date(Date.now() + 86400000);
    const tFutureEnd = new Date(Date.now() + 90000000);
    const scheduleA = await DistributionSchedule.create({ waterPointId: pointA.id, communityId: a.id, groupName: 'Group A', startsAt: tFuture, endsAt: tFutureEnd, createdById: committeeA.id, householdCount: 5 });
    const scheduleB = await DistributionSchedule.create({ waterPointId: pointB.id, communityId: b.id, groupName: 'Group B', startsAt: tFuture, endsAt: tFutureEnd, createdById: committeeB.id, householdCount: 5 });

    const reportA = await CommunityReport.create({ title: 'Report A', description: 'A', type: 'OTHER', communityId: a.id, reporterId: committeeA.id, reporterName: 'A' });
    const reportB = await CommunityReport.create({ title: 'Report B', description: 'B', type: 'OTHER', communityId: b.id, reporterId: committeeB.id, reporterName: 'B' });
    await ReportHistory.create({ reportId: reportB.id, actorId: committeeB.id, action: 'CREATED', toStatus: 'OPEN' });

    const maintenanceA = await MaintenanceRequest.create({ title: 'Maint A', description: 'A', waterPointId: pointA.id, communityId: a.id, requestedById: committeeA.id, assignedToId: techA.id, status: 'ASSIGNED' });
    const maintenanceB = await MaintenanceRequest.create({ title: 'Maint B', description: 'B', waterPointId: pointB.id, communityId: b.id, requestedById: committeeB.id, assignedToId: techB.id, status: 'ASSIGNED' });

    await WaterQualityInspection.create({ waterPointId: pointA.id, communityId: a.id, testDate: new Date(), performedBy: 'Tester', assessorQualification: 'Qualified', parameters: { pH: true }, results: { pH: 7 }, assessment: 'SAFE', recordedById: committeeA.id });
    await WaterQualityInspection.create({ waterPointId: pointB.id, communityId: b.id, testDate: new Date(), performedBy: 'Tester', assessorQualification: 'Qualified', parameters: { pH: true }, results: { pH: 7 }, assessment: 'SAFE', recordedById: committeeB.id });

    await WaterPointInspection.create({ waterPointId: pointA.id, communityId: a.id, inspectorId: committeeA.id, overallCondition: 'GOOD', functionality: 'OPERATIONAL', cleanliness: 'GOOD', accessibility: 'GOOD', sanitation: 'GOOD' });
    await WaterPointInspection.create({ waterPointId: pointB.id, communityId: b.id, inspectorId: committeeB.id, overallCondition: 'GOOD', functionality: 'OPERATIONAL', cleanliness: 'GOOD', accessibility: 'GOOD', sanitation: 'GOOD' });

    await Announcement.create({ title: 'Ann A', body: 'A', communityId: a.id, authorId: committeeA.id });
    const expiredAnn = await Announcement.create({ title: 'Expired Ann', body: 'X', communityId: a.id, authorId: committeeA.id, expiresAt: new Date(Date.now() - 86400000) });
    const announcementB = await Announcement.create({ title: 'Ann B', body: 'B', communityId: b.id, authorId: committeeB.id });

    await Notification.create({ userId: committeeA.id, title: 'Private A', body: 'A only' });
    const notifB = await Notification.create({ userId: committeeB.id, title: 'Private B', body: 'B only' });

    // ── Start the app server ─────────────────────────────────────────────
    const app = require('../app');
    httpServer = app.listen(0, '127.0.0.1');
    await new Promise(resolve => httpServer.once('listening', resolve));
    const base = `http://127.0.0.1:${httpServer.address().port}/api`;
    const origin = base.slice(0, -4);

    // ── Request helpers ──────────────────────────────────────────────────
    const tokenFor = u => jwt.sign({ sub: u.id, ver: u.tokenVersion }, process.env.JWT_SECRET, { expiresIn: '5m' });

    async function req(actor, route, opts = {}) {
      const headers = {
        authorization: `Bearer ${tokenFor(actor)}`,
        ...(opts.body ? { 'content-type': 'application/json' } : {}),
        ...(opts.headers || {}),
      };
      const res = await fetch(`${base}${route}`, { ...opts, headers });
      const text = await res.text();
      return { status: res.status, data: text ? JSON.parse(text) : null };
    }
    async function pub(route, opts = {}) {
      const headers = { ...(opts.body ? { 'content-type': 'application/json' } : {}), ...(opts.headers || {}) };
      const res = await fetch(`${base}${route}`, { ...opts, headers });
      const text = await res.text();
      return { status: res.status, data: text ? JSON.parse(text) : null };
    }
    const expect = async (actor, route, status, opts) => {
      const r = await req(actor, route, opts);
      assert.equal(r.status, status, `${opts?.method || 'GET'} ${route} → expected ${status}, got ${r.status}: ${JSON.stringify(r.data)}`);
      return r.data;
    };
    const json = v => JSON.stringify(v);

    // ── Static assets & blocked paths ────────────────────────────────────
    label('Static assets');
    for (const asset of ['/', '/app.js', '/styles.css',
      ...['api', 'charts', 'translations', 'validation', 'auth', 'dashboard',
        'water-points', 'schedules', 'reports', 'maintenance', 'announcements',
        'inspections', 'notifications', 'admin', 'utilities', 'dom-utils',
      ].map(n => `/js/${n}.js`)]) {
      const r = await fetch(`${origin}${asset}`);
      assert.equal(r.status, 200, `asset ${asset} should be served (got ${r.status})`);
      assert.ok((await r.text()).length > 0, `asset ${asset} should not be empty`);
    }
    for (const blocked of ['/server/src/app.js', '/.env', '/README.md', '/package.json', '/server/.env.example']) {
      const r = await fetch(`${origin}${blocked}`);
      assert.equal(r.status, 404, `private file ${blocked} must not be served (got ${r.status})`);
    }

    // ── Health endpoints ─────────────────────────────────────────────────
    label('Health');
    assert.equal((await pub('/health')).status, 200);
    assert.equal((await pub('/health/ready')).status, 200);

    // ── OpenAPI docs ─────────────────────────────────────────────────────
    label('OpenAPI');
    const spec = await pub('/docs/openapi.json');
    assert.equal(spec.status, 200);
    assert.ok(spec.data?.openapi?.startsWith('3.'), 'spec should be OpenAPI 3.x');

    // ── Water points ─────────────────────────────────────────────────────
    label('Water points — community scoping');
    const wp = await expect(committeeA, '/water-points', 200);
    assert.deepEqual(wp.waterPoints.map(r => r.id), [pointA.id], 'committeeA must only see pointA');
    assert.ok(wp.pagination, 'water-points list must include pagination');

    await expect(committeeA, '/water-points?status=UNKNOWN', 400);
    await expect(committeeA, '/water-points?limit=500', 400);

    // Cross-community reads
    await expect(committeeA, `/water-points/${pointB.id}/measurements`, 403);
    await expect(committeeA, `/water-points/${pointB.id}/status-history`, 403);
    await expect(committeeA, `/water-points/${pointB.id}/maintenance-history`, 403);

    // Cross-community writes
    await expect(committeeA, `/water-points/${pointB.id}/measurements`, 403, { method: 'POST', body: json({ waterLevelPercent: 25 }) });
    await expect(committeeA, `/water-points/${pointB.id}`, 403, { method: 'PATCH', body: json({ name: 'Changed' }) });
    await expect(committeeA, '/water-points', 403, { method: 'POST', body: json({ name: 'Forged', type: 'BOREHOLE', location: 'A', communityId: b.id }) });

    // COMMUNITY role may not create/edit water points
    await expect(communityUserA, '/water-points', 403, { method: 'POST', body: json({ name: 'X', type: 'BOREHOLE', location: 'X' }) });
    await expect(communityUserA, `/water-points/${pointA.id}`, 403, { method: 'PATCH', body: json({ name: 'X' }) });

    // Hard delete always 409
    await expect(adminUser, `/water-points/${pointA.id}`, 409, { method: 'DELETE' });

    // Monitoring report is scoped
    const mr = await expect(committeeA, '/water-points/monitoring-report', 200);
    assert.deepEqual(mr.report.points.map(r => r.id), [pointA.id]);

    label('Water points — admin sees all');
    const allWp = await expect(adminUser, '/water-points', 200);
    assert.equal(allWp.waterPoints.length, 2);

    // ── Schedules ────────────────────────────────────────────────────────
    label('Schedules — community scoping');
    const sc = await expect(committeeA, '/schedules', 200);
    assert.deepEqual(sc.schedules.map(r => r.id), [scheduleA.id]);
    assert.ok(sc.pagination);

    await expect(committeeA, '/schedules?limit=500', 400);

    // Cross-community reads
    await expect(committeeA, `/schedules/${scheduleB.id}/records`, 403);
    // Cross-community writes
    await expect(committeeA, `/schedules/${scheduleB.id}/start`, 403, { method: 'POST', body: json({}) });
    await expect(committeeA, `/schedules/${scheduleB.id}/complete`, 403, { method: 'POST', body: json({}) });
    await expect(committeeA, `/schedules/${scheduleB.id}/records`, 403, { method: 'POST', body: json({ distributedLitres: 100, householdCount: 2 }) });
    await expect(committeeA, `/schedules/${scheduleB.id}`, 403, { method: 'PATCH', body: json({ groupName: 'Hijacked' }) });

    // Cross-community water point in schedule creation
    await expect(committeeA, '/schedules', 400, { method: 'POST', body: json({ waterPointId: pointB.id, startsAt: tFuture.toISOString(), endsAt: tFutureEnd.toISOString(), groupName: 'Forged' }) });

    // Time validation
    await expect(committeeA, '/schedules', 400, { method: 'POST', body: json({ waterPointId: pointA.id, startsAt: tFutureEnd.toISOString(), endsAt: tFuture.toISOString(), groupName: 'Reversed' }) });

    // Serialized simultaneous schedule creation — exactly one must succeed
    const t2s = new Date(tFuture.getTime() + 5 * 86400000);
    const t2e = new Date(tFutureEnd.getTime() + 5 * 86400000);
    const concurrent = await Promise.all(['Concurrent 1', 'Concurrent 2'].map(g =>
      req(committeeA, '/schedules', { method: 'POST', body: json({ waterPointId: pointA.id, startsAt: t2s.toISOString(), endsAt: t2e.toISOString(), groupName: g, householdCount: 2 }) })
    ));
    assert.deepEqual(concurrent.map(r => r.status).sort(), [201, 409], 'exactly one concurrent schedule must win');

    // Cancellation requires a reason
    const cancellable = await expect(committeeA, '/schedules', 201, { method: 'POST', body: json({ waterPointId: pointA.id, startsAt: new Date(tFuture.getTime() + 2 * 86400000).toISOString(), endsAt: new Date(tFutureEnd.getTime() + 2 * 86400000).toISOString(), groupName: 'Cancel test', householdCount: 1 }) });
    await expect(committeeA, `/schedules/${cancellable.schedule.id}`, 400, { method: 'PATCH', body: json({ status: 'CANCELLED' }) });
    await expect(committeeA, `/schedules/${cancellable.schedule.id}`, 200, { method: 'PATCH', body: json({ status: 'CANCELLED', cancellationReason: 'Community requested a new time.' }) });

    // COMMUNITY role cannot create or edit schedules
    await expect(communityUserA, '/schedules', 403, { method: 'POST', body: json({ waterPointId: pointA.id, startsAt: tFuture.toISOString(), endsAt: tFutureEnd.toISOString(), groupName: 'Forged' }) });

    // Full distribution workflow with idempotency
    await expect(committeeA, `/schedules/${scheduleA.id}/start`, 200, { method: 'POST', body: json({}) });
    await expect(committeeA, `/schedules/${scheduleA.id}/records`, 201, { method: 'POST', body: json({ distributedLitres: 125, householdCount: 2, idempotencyKey: 'test-key-001' }) });
    await expect(committeeA, `/schedules/${scheduleA.id}/records`, 200, { method: 'POST', body: json({ distributedLitres: 125, householdCount: 2, idempotencyKey: 'test-key-001' }) }); // replay
    await expect(committeeA, `/schedules/${scheduleA.id}/complete`, 200, { method: 'POST', body: json({}) });
    assert.equal(await DistributionRecord.count({ where: { scheduleId: scheduleA.id } }), 1, 'idempotent replay must not create a duplicate record');
    assert.ok(await AuditLog.findOne({ where: { action: 'COMPLETE', entityType: 'DistributionSchedule', entityId: scheduleA.id } }), 'COMPLETE must be audited');

    label('Schedules — scoped stats and report');
    const schedReport = await expect(committeeA, '/schedules/report', 200);
    assert.ok(schedReport.report.every(r => r.community === 'Test Community A'), 'schedule report must be scoped');
    const schedStats = await expect(committeeA, '/schedules/stats', 200);
    assert.equal(schedStats.stats.schedules, schedReport.report.length, 'stats must match scoped report count');

    // ── Reports ──────────────────────────────────────────────────────────
    label('Reports — community scoping');
    const rp = await expect(committeeA, '/reports', 200);
    assert.deepEqual(rp.reports.map(r => r.id), [reportA.id]);
    assert.ok(rp.pagination);

    // communityId query param must be overridden for non-admin
    const filteredRp = await expect(committeeA, `/reports?communityId=${b.id}`, 200);
    assert.ok(filteredRp.reports.every(r => Number(r.communityId) === Number(a.id)));

    // Cross-community reads
    await expect(committeeA, `/reports/${reportB.id}/history`, 403);
    // Cross-community writes
    await expect(committeeA, `/reports/${reportB.id}`, 403, { method: 'PATCH', body: json({ status: 'UNDER_REVIEW' }) });
    await expect(committeeA, `/reports/${reportB.id}`, 403, { method: 'DELETE' });
    await expect(committeeB, `/reports/${reportA.id}/escalate`, 403, { method: 'POST', body: json({ reason: 'Cross-community attempt' }) });
    await expect(committeeB, `/reports/${reportA.id}/verify-resolution`, 403, { method: 'POST', body: json({ notes: 'Cross-community attempt' }) });

    // Submitted communityId is overridden by the caller's community
    const forgedRep = await expect(committeeA, '/reports', 201, { method: 'POST', body: json({ title: 'Forged', description: 'x', type: 'OTHER', communityId: b.id }) });
    assert.equal(Number(forgedRep.report.communityId), Number(a.id), 'communityId must be overridden on creation');

    // COMMUNITY role may submit but not review/assign/resolve/delete
    await expect(communityUserA, '/reports', 201, { method: 'POST', body: json({ title: 'User report', description: 'User submitted', type: 'OTHER' }) });
    await expect(communityUserA, `/reports/${reportA.id}`, 403, { method: 'PATCH', body: json({ status: 'UNDER_REVIEW' }) });
    await expect(communityUserA, `/reports/${reportA.id}`, 403, { method: 'DELETE' });

    // Report workflow: review → assign → resolve, with history
    await expect(committeeA, `/reports/${reportA.id}`, 200, { method: 'PATCH', body: json({ status: 'UNDER_REVIEW' }) });
    await expect(committeeA, `/reports/${reportA.id}`, 200, { method: 'PATCH', body: json({ status: 'ASSIGNED', assignedToId: techA.id }) });
    await expect(committeeA, `/reports/${reportA.id}`, 200, { method: 'PATCH', body: json({ status: 'RESOLVED', resolutionNotes: 'Repair confirmed.' }) });
    const hist = await expect(committeeA, `/reports/${reportA.id}/history`, 200);
    assert.equal(hist.history.length, 3, 'three workflow transitions must be in history');

    // ── Maintenance ──────────────────────────────────────────────────────
    label('Maintenance — community scoping');
    const mn = await expect(committeeA, '/maintenance', 200);
    assert.deepEqual(mn.requests.map(r => r.id), [maintenanceA.id]);
    assert.ok(mn.pagination);

    await expect(committeeA, '/maintenance?status=INVALID', 400);

    // TECHNICIAN sees only their own requests
    const techTasks = await expect(techA, '/maintenance', 200);
    assert.deepEqual(techTasks.requests.map(r => r.id), [maintenanceA.id]);

    // Cross-community reads
    await expect(committeeA, `/maintenance/${maintenanceB.id}/records`, 403);
    // Cross-community writes
    await expect(committeeA, `/maintenance/${maintenanceB.id}`, 403, { method: 'PATCH', body: json({ status: 'IN_PROGRESS' }) });
    await expect(committeeA, `/maintenance/${maintenanceB.id}/records`, 403, { method: 'POST', body: json({ workDescription: 'Forged' }) });

    // Tech A2 is not assigned to maintenance A — must be rejected
    await expect(techA2, `/maintenance/${maintenanceA.id}`, 403, { method: 'PATCH', body: json({ status: 'IN_PROGRESS' }) });
    await expect(techA2, `/maintenance/${maintenanceA.id}/records`, 403, { method: 'POST', body: json({ workDescription: 'Forged' }) });

    // Cross-community maintenance request creation
    await expect(committeeA, '/maintenance', 403, { method: 'POST', body: json({ title: 'Forged', description: 'x', waterPointId: pointB.id }) });

    // COMMUNITY role may submit but not assign
    await expect(communityUserA, '/maintenance', 201, { method: 'POST', body: json({ title: 'Community request', description: 'Broken handle', waterPointId: pointA.id }) });
    await expect(communityUserA, `/maintenance/${maintenanceA.id}`, 403, { method: 'PATCH', body: json({ assignedToId: techA.id }) });

    // Technicians cannot assign
    await expect(techA, `/maintenance/${maintenanceA.id}`, 403, { method: 'PATCH', body: json({ assignedToId: techA.id }) });

    // Inventory: cross-community spare parts must be rejected
    const invA = await expect(committeeA, '/maintenance/inventory', 200);
    assert.deepEqual(invA.parts.map(r => r.id), [spareA.id], 'inventory must be scoped to community A');
    await expect(techA, `/maintenance/${maintenanceA.id}`, 200, { method: 'PATCH', body: json({ status: 'IN_PROGRESS' }) });
    await expect(techA, `/maintenance/${maintenanceA.id}/records`, 400, { method: 'POST', body: json({ workDescription: 'Cross-community parts', inventoryUses: [{ sparePartId: spareB.id, quantity: 1 }] }) });

    // Full repair workflow with status propagation
    await pointA.update({ status: 'MAINTENANCE' });
    await expect(techA, `/maintenance/${maintenanceA.id}/records`, 201, { method: 'POST', body: json({ workDescription: 'Pump replaced', cost: 25, complete: true, notes: 'Tested and operational.' }) });
    assert.equal((await MaintenanceRequest.findByPk(maintenanceA.id)).status, 'RESOLVED', 'request must be RESOLVED after completion record');
    assert.equal((await WaterPoint.findByPk(pointA.id)).status, 'OPERATIONAL', 'water point must return to OPERATIONAL after last active request is resolved');
    assert.equal(await MaintenanceRecord.count({ where: { requestId: maintenanceA.id } }), 1, 'completion record must not be duplicated');
    assert.ok(await AuditLog.findOne({ where: { action: 'MAINTENANCE_COMPLETED', entityType: 'MaintenanceRequest', entityId: maintenanceA.id } }), 'MAINTENANCE_COMPLETED must be audited');

    // Permanently close point and verify history is retained
    await expect(committeeA, `/water-points/${pointA.id}`, 200, { method: 'PATCH', body: json({ status: 'PERMANENTLY_CLOSED', statusReason: 'Source retired after safety review.' }) });
    const closedHist = await expect(committeeA, `/water-points/${pointA.id}/maintenance-history`, 200);
    assert.equal(closedHist.requests.length, 1, 'permanently closed points must retain maintenance history');

    // ── Water quality ────────────────────────────────────────────────────
    label('Water quality — community scoping');
    const wq = await expect(committeeA, `/water-quality?communityId=${b.id}`, 200);
    assert.ok(wq.inspections.every(r => Number(r.communityId) === Number(a.id)), 'communityId filter must not leak cross-community tests');

    const wqByPoint = await expect(committeeA, `/water-quality?waterPointId=${pointB.id}`, 200);
    assert.equal(wqByPoint.inspections.length, 0, 'filtering by cross-community point must return nothing');

    // Invalid parameters array for `parameters` field
    await expect(committeeA, '/water-quality', 400, { method: 'POST', body: json({ waterPointId: pointA.id, testDate: new Date().toISOString(), performedBy: 'Tester', assessorQualification: 'Qualified', parameters: [], results: { pH: 7 }, assessment: 'SAFE' }) });

    // Cross-community water point
    await expect(committeeA, '/water-quality', 403, { method: 'POST', body: json({ waterPointId: pointB.id, testDate: new Date().toISOString(), performedBy: 'Tester', assessorQualification: 'Qualified', parameters: { pH: true }, results: { pH: 7 }, assessment: 'SAFE' }) });

    // COMMUNITY role may not record quality tests
    await expect(communityUserA, '/water-quality', 403, { method: 'POST', body: json({ waterPointId: pointA.id, testDate: new Date().toISOString(), performedBy: 'Tester', assessorQualification: 'Qualified', parameters: { pH: true }, results: { pH: 7 }, assessment: 'SAFE' }) });

    // ── Inspections ──────────────────────────────────────────────────────
    label('Inspections — community scoping');
    const ins = await expect(committeeA, `/inspections?communityId=${b.id}`, 200);
    assert.ok(ins.inspections.every(r => Number(r.communityId) === Number(a.id)));
    assert.ok(ins.pagination);

    const insByPoint = await expect(committeeA, `/inspections?waterPointId=${pointB.id}`, 200);
    assert.equal(insByPoint.inspections.length, 0);

    await expect(committeeA, '/inspections', 403, { method: 'POST', body: json({ waterPointId: pointB.id, overallCondition: 'GOOD', functionality: 'OPERATIONAL', cleanliness: 'GOOD', accessibility: 'GOOD', sanitation: 'GOOD' }) });

    // COMMUNITY role may not record inspections
    await expect(communityUserA, '/inspections', 403, { method: 'POST', body: json({ waterPointId: pointA.id, overallCondition: 'GOOD', functionality: 'OPERATIONAL', cleanliness: 'GOOD', accessibility: 'GOOD', sanitation: 'GOOD' }) });

    // ── Announcements ────────────────────────────────────────────────────
    label('Announcements — community scoping');
    const ann = await expect(committeeA, '/announcements', 200);
    assert.ok(ann.announcements.every(r => Number(r.communityId) === Number(a.id)));
    assert.ok(!ann.announcements.some(r => r.id === expiredAnn.id), 'expired announcements must not appear');

    // Cross-community edit
    await expect(committeeA, `/announcements/${announcementB.id}`, 403, { method: 'PATCH', body: json({ title: 'Changed' }) });

    // communityId override on creation
    const forgedAnn = await expect(committeeA, '/announcements', 201, { method: 'POST', body: json({ title: 'Forged', body: 'Should stay in A', communityId: b.id }) });
    assert.equal(Number(forgedAnn.announcement.communityId), Number(a.id));

    // COMMUNITY role may not publish announcements
    await expect(communityUserA, '/announcements', 403, { method: 'POST', body: json({ title: 'Forged', body: 'x' }) });

    // ── Dashboard & analytics ────────────────────────────────────────────
    label('Dashboard — community scoping');
    const dash = await expect(committeeA, '/dashboard', 200);
    assert.equal(dash.summary.waterPoints, 1, 'dashboard must reflect only community A');

    const analytics = await expect(committeeA, '/dashboard/analytics', 200);
    assert.equal(analytics.summary.waterPoints, 1);

    // Admin can filter analytics by communityId
    const adminAnalytics = await expect(adminUser, `/dashboard/analytics?communityId=${a.id}`, 200);
    assert.equal(adminAnalytics.summary.waterPoints, 1);

    // Non-admin communityId filter must be ignored
    const committeeAAnalyticsFiltered = await expect(committeeA, `/dashboard/analytics?communityId=${b.id}`, 200);
    assert.equal(committeeAAnalyticsFiltered.summary.waterPoints, 1, 'communityId filter must not let non-admin cross scope');

    // ── Communities ──────────────────────────────────────────────────────
    label('Communities — scoping and admin-only writes');
    const com = await expect(committeeA, '/communities', 200);
    assert.deepEqual(com.communities.map(r => r.id), [a.id]);

    await expect(committeeA, '/communities', 403, { method: 'POST', body: json({ name: 'Forged', region: 'Test' }) });
    await expect(committeeA, `/communities/${b.id}`, 403, { method: 'PATCH', body: json({ name: 'Changed' }) });

    const adminCom = await expect(adminUser, '/communities', 200);
    assert.equal(adminCom.communities.length, 2);

    // ── Notifications ────────────────────────────────────────────────────
    label('Notifications — user scoping');
    const notifs = await expect(committeeA, '/notifications', 200);
    assert.ok(notifs.notifications.every(r => Number(r.userId) === Number(committeeA.id)));
    assert.ok(notifs.pagination);

    // Cannot read another user's notification
    await expect(committeeA, `/notifications/${notifB.id}/read`, 404, { method: 'PATCH', body: json({}) });

    // mark-all-read must only affect the caller's notifications
    await expect(committeeA, '/notifications/read-all', 200, { method: 'PATCH', body: json({}) });
    const afterReadAll = await Notification.count({ where: { userId: committeeB.id, readAt: null } });
    assert.ok(afterReadAll > 0, 'read-all must not mark other users notifications as read');

    // ── Audit logs ───────────────────────────────────────────────────────
    label('Audit logs — admin only');
    await expect(committeeA, '/audit-logs', 403);
    await expect(techA, '/audit-logs', 403);
    await expect(communityUserA, '/audit-logs', 403);
    await expect(adminUser, '/audit-logs?limit=5', 200);

    // ── Admin user management ────────────────────────────────────────────
    label('User management — admin only');
    await expect(committeeA, '/auth/users', 403);
    await expect(committeeA, '/auth/users/lockouts', 403);
    await expect(committeeA, '/auth/users', 403, { method: 'POST', body: json({ fullName: 'Injected', email: 'injected@example.test', password: 'TestPassword!234', role: 'ADMIN' }) });

    const allUsers = await expect(adminUser, '/auth/users', 200);
    assert.ok(allUsers.pagination, 'GET /auth/users must be paginated');

    // Self-demotion and self-deactivation must be rejected
    await expect(adminUser, `/auth/users/${adminUser.id}/active`, 400, { method: 'PATCH', body: json({ active: false }) });
    await expect(adminUser, `/auth/users/${adminUser.id}/role`, 400, { method: 'PATCH', body: json({ role: 'COMMITTEE', communityId: a.id }) });
    await expect(adminUser, '/auth/users/lockouts', 200);

    // Technician filter must respect community scope for COMMITTEE role
    const techList = await expect(committeeA, `/auth/technicians?communityId=${b.id}&includeCommittee=true`, 200);
    assert.ok(techList.technicians.every(r => Number(r.communityId) === Number(a.id)), 'technician list must remain scoped even when communityId is forged');

    // ── JWT claim forgery ────────────────────────────────────────────────
    label('JWT claim forgery');
    const forgedJwt = jwt.sign({ sub: committeeA.id, ver: 0, role: 'ADMIN', communityId: b.id }, process.env.JWT_SECRET, { expiresIn: '5m' });
    const forgedRes = await fetch(`${base}/communities`, { headers: { authorization: `Bearer ${forgedJwt}` } });
    assert.equal(forgedRes.status, 200);
    const forgedBody = await forgedRes.json();
    assert.deepEqual(forgedBody.communities.map(r => r.id), [a.id], 'forged JWT claims must be ignored; database role and community must win');

    // ── Inactive community ───────────────────────────────────────────────
    label('Inactive community');
    await b.update({ active: false });
    await expect(committeeB, '/water-points', 401);
    const pubCom = await pub('/auth/communities');
    assert.ok(pubCom.data.communities.every(r => Number(r.id) !== Number(b.id)), 'inactive communities must not appear in the public list');
    await b.update({ active: true });

    // ── Registration workflow ────────────────────────────────────────────
    label('Registration workflow');
    // Weak password
    assert.equal((await pub('/auth/register', { method: 'POST', body: json({ fullName: 'Weak', email: 'weak@example.test', password: 'short', communityId: a.id }) })).status, 400);
    // Inactive community
    await b.update({ active: false });
    assert.equal((await pub('/auth/register', { method: 'POST', body: json({ fullName: 'Inactive', email: 'inactive@example.test', password: 'StrongPassword!234', communityId: b.id }) })).status, 400);
    await b.update({ active: true });

    const regBody = { fullName: 'Pending Applicant', email: 'pending@example.test', password: 'StrongPassword!234', communityId: a.id };
    assert.equal((await pub('/auth/register', { method: 'POST', body: json(regBody) })).status, 202);
    // Duplicate
    assert.equal((await pub('/auth/register', { method: 'POST', body: json(regBody) })).status, 409);
    // Pending user cannot log in
    assert.equal((await pub('/auth/login', { method: 'POST', body: json({ email: regBody.email, password: regBody.password }) })).status, 401);
    // Status check
    const statusRes = await pub('/auth/registration/status', { method: 'POST', body: json({ email: regBody.email, password: regBody.password }) });
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.data.status, 'PENDING');
    // Pending account token cannot access data
    const pendingUser = await User.findOne({ where: { email: regBody.email } });
    await expect(pendingUser, '/water-points', 401);
    // Registration notification was sent
    assert.ok(await Notification.findOne({ where: { userId: committeeA.id, title: 'Community registration pending' } }));
    // Reject with reason
    await expect(adminUser, `/auth/users/${pendingUser.id}/approval`, 200, { method: 'PATCH', body: json({ approvalStatus: 'REJECTED', rejectionReason: 'Please provide a community verification letter.' }) });
    const rejectedStatus = await pub('/auth/registration/status', { method: 'POST', body: json({ email: regBody.email, password: regBody.password }) });
    assert.match(rejectedStatus.data.message, /verification letter/);

    // ── Account lockout ──────────────────────────────────────────────────
    label('Account lockout');
    const lockAccount = await mkUser('Lockout User', 'COMMUNITY', a.id);
    const failedAttempts = await Promise.all(Array.from({ length: 5 }, () =>
      pub('/auth/login', { method: 'POST', body: json({ email: lockAccount.email, password: 'WrongPassword!234' }) })
    ));
    assert.ok(failedAttempts.every(r => r.status === 401));
    const lockedUser = await User.findByPk(lockAccount.id);
    assert.equal(lockedUser.failedLoginAttempts, 5, 'parallel failures must not lose counter increments');
    assert.ok(lockedUser.lockedUntil, 'account must be locked after reaching the threshold');

    // ── Session invalidation ─────────────────────────────────────────────
    label('Session invalidation');

    // Deactivation invalidates existing token
    const deactivationTarget = await mkUser('Deactivation Target', 'COMMUNITY', a.id);
    const preDeactivationToken = tokenFor(deactivationTarget);
    await expect(adminUser, `/auth/users/${deactivationTarget.id}/active`, 200, { method: 'PATCH', body: json({ active: false }) });
    const deactivatedRes = await fetch(`${base}/water-points`, { headers: { authorization: `Bearer ${preDeactivationToken}` } });
    assert.equal(deactivatedRes.status, 401, 'deactivated account token must be rejected');

    // Password change increments tokenVersion — old token must be rejected
    const prePasswordToken = tokenFor(committeeA);
    const freshCommitteeA = await User.findByPk(committeeA.id);
    await fetch(`${base}/auth/me/password`, { method: 'POST', headers: { authorization: `Bearer ${tokenFor(freshCommitteeA)}`, 'content-type': 'application/json' }, body: json({ currentPassword: 'TestPassword!234', newPassword: 'NewStrongPassword!567' }) });
    const staleTokenRes = await fetch(`${base}/auth/me`, { headers: { authorization: `Bearer ${prePasswordToken}` } });
    assert.equal(staleTokenRes.status, 401, 'stale token after password change must be rejected');

    // Admin session revoke
    await expect(adminUser, `/auth/users/${committeeB.id}/revoke-sessions`, 200, { method: 'POST', body: json({}) });
    const revokedRes = await fetch(`${base}/water-points`, { headers: { authorization: `Bearer ${tokenFor(committeeB)}` } });
    assert.equal(revokedRes.status, 401, 'revoked session token must be rejected');

    // Logout invalidates session
    const freshA = await User.findByPk(committeeA.id);
    const preLogoutToken = tokenFor(freshA);
    await fetch(`${base}/auth/logout`, { method: 'POST', headers: { authorization: `Bearer ${preLogoutToken}` } });
    const loggedOutRes = await fetch(`${base}/auth/me`, { headers: { authorization: `Bearer ${preLogoutToken}` } });
    assert.equal(loggedOutRes.status, 401, 'token must be rejected after logout');

    console.log('\n✓ All community isolation, role, and account security checks passed.');

  } finally {
    if (httpServer) await new Promise(resolve => httpServer.close(resolve));
    if (sequelize) await sequelize.close();
    await adminDb.query(`DROP DATABASE IF EXISTS \`${schema}\``);
    await adminDb.end();
  }
}

main().catch(error => {
  console.error(`\n✗ Community isolation tests failed: ${error.stack || error.message}`);
  process.exitCode = 1;
});
