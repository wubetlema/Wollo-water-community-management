const router = require('express').Router();
const { body, query, param } = require('express-validator');
const { Op } = require('sequelize');
const { sequelize, Household, HouseholdAccessLog, WaterPoint, Community, User } = require('../models');
const { authenticate, allow, recordDenied } = require('../middleware/auth');
const { communityScope } = require('../middleware/scope');
const validate = require('../middleware/validate');
const audit = require('../utils/audit');
const { allowOnly } = require('../middleware/requestShape');

const include = [
  { model: WaterPoint, as: 'waterPoint', attributes: ['id', 'name', 'status'] },
  { model: Community, as: 'community', attributes: ['id', 'name'] },
  { model: User, as: 'registeredBy', attributes: ['id', 'fullName'] }
];

function scoped(req, item, res) {
  if (!item) { res.status(404).json({ error: 'Household not found.' }); return false; }
  if (req.user.role !== 'ADMIN' && Number(item.communityId) !== Number(req.user.communityId)) { recordDenied(req, 'COMMUNITY_SCOPE_DENIED'); res.status(403).json({ error: 'You can only access households in your community.' }); return false; }
  return true;
}

// GET /api/households — list households (community-scoped)
router.get('/', authenticate, communityScope, [
  query('active').optional().isBoolean(),
  query('waterPointId').optional().isInt({ min: 1 }),
  query('limit').optional().isInt({ min: 1, max: 200 }),
  query('offset').optional().isInt({ min: 0, max: 100000 })
], allowOnly('query', ['active', 'waterPointId', 'limit', 'offset']), validate, async (req, res, next) => {
  try {
    const where = req.user.role === 'ADMIN' ? {} : { communityId: req.communityId };
    if (req.query.active !== undefined) where.active = req.query.active === 'true';
    if (req.query.waterPointId) where.waterPointId = Number(req.query.waterPointId);
    const limit = Number(req.query.limit || 100), offset = Number(req.query.offset || 0);
    const { rows: households, count } = await Household.findAndCountAll({ where, include, order: [['headOfHouseholdName', 'ASC']], limit, offset });
    res.json({ households, pagination: { limit, offset, total: count } });
  } catch (e) { next(e); }
});

// GET /api/households/stats — household statistics
router.get('/stats', authenticate, communityScope, allowOnly('query', []), validate, async (req, res, next) => {
  try {
    const where = req.user.role === 'ADMIN' ? {} : { communityId: req.communityId };
    const households = await Household.findAll({ where, attributes: ['id', 'membersCount', 'active', 'waterPointId', 'communityId', 'createdAt'] });
    const total = households.length;
    const active = households.filter(h => h.active).length;
    const totalMembers = households.reduce((sum, h) => sum + Number(h.membersCount || 0), 0);
    const byWaterPoint = {};
    for (const h of households) {
      const wp = h.waterPointId || 'unassigned';
      byWaterPoint[wp] = (byWaterPoint[wp] || 0) + 1;
    }
    res.json({ stats: { total, active, inactive: total - active, totalMembers, byWaterPoint } });
  } catch (e) { next(e); }
});

// GET /api/households/coverage — service coverage report
router.get('/coverage', authenticate, communityScope, allowOnly('query', []), validate, async (req, res, next) => {
  try {
    const where = req.user.role === 'ADMIN' ? {} : { communityId: req.communityId };
    const households = await Household.findAll({ where, attributes: ['id', 'waterPointId', 'active', 'vulnerability'] });
    const byVulnerability = {};
    for (const h of households) byVulnerability[h.vulnerability] = (byVulnerability[h.vulnerability] || 0) + 1;
    const served = households.filter(h => h.waterPointId).length;
    const vulnerableServed = households.filter(h => h.waterPointId && ['HIGH', 'CRITICAL'].includes(h.vulnerability)).length;
    res.json({ coverage: { total: households.length, served, unserved: households.length - served, coverageRate: households.length ? Math.round((served / households.length) * 100) : 0, vulnerableServed, byVulnerability } });
  } catch (e) { next(e); }
});

// POST /api/households — register a household (ADMIN, COMMITTEE)
router.post('/', authenticate, allow('ADMIN', 'COMMITTEE'), [
  body('headOfHouseholdName').trim().isLength({ min: 1, max: 120 }),
  body('phone').optional({ nullable: true }).matches(/^\+?[0-9\s()-]{7,30}$/),
  body('membersCount').optional().isInt({ min: 1, max: 50 }),
  body('communityId').optional().isInt({ min: 1 }),
  body('waterPointId').optional({ nullable: true }).isInt({ min: 1 }),
  body('notes').optional({ nullable: true }).isString().isLength({ max: 5000 }),
  body('householdNumber').optional({ nullable: true }).isString().isLength({ max: 32 }),
  body('latitude').optional({ nullable: true }).isFloat({ min: -90, max: 90 }),
  body('longitude').optional({ nullable: true }).isFloat({ min: -180, max: 180 }),
  body('vulnerability').optional().isIn(['NONE', 'LOW', 'MODERATE', 'HIGH', 'CRITICAL'])
], allowOnly('body', ['headOfHouseholdName', 'phone', 'membersCount', 'communityId', 'waterPointId', 'notes', 'householdNumber', 'latitude', 'longitude', 'vulnerability']), validate, async (req, res, next) => {
  let transaction;
  try {
    transaction = await sequelize.transaction();
    const communityId = req.user.role === 'ADMIN' ? (req.body.communityId || req.user.communityId) : req.user.communityId;
    if (!communityId) { await transaction.rollback(); return res.status(400).json({ error: 'communityId is required.' }); }
    if (req.body.waterPointId) {
      const point = await WaterPoint.findByPk(req.body.waterPointId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!point || Number(point.communityId) !== Number(communityId)) { await transaction.rollback(); return res.status(400).json({ error: 'Water point does not belong to this community.' }); }
    }
    if (req.body.phone) {
      const duplicate = await Household.findOne({ where: { communityId, headOfHouseholdName: req.body.headOfHouseholdName, phone: req.body.phone }, transaction });
      if (duplicate) { await transaction.rollback(); return res.status(409).json({ error: 'A household with this name and phone already exists.', householdId: duplicate.id }); }
    }
    const household = await Household.create({
      headOfHouseholdName: req.body.headOfHouseholdName,
      phone: req.body.phone || null,
      membersCount: req.body.membersCount || 1,
      communityId,
      waterPointId: req.body.waterPointId || null,
      registeredById: req.user.id,
      notes: req.body.notes || null,
      householdNumber: req.body.householdNumber || null,
      latitude: req.body.latitude ?? null,
      longitude: req.body.longitude ?? null,
      vulnerability: req.body.vulnerability || 'NONE'
    }, { transaction });
    await audit(req, 'CREATE', 'Household', household.id, { communityId, waterPointId: household.waterPointId }, { transaction });
    await transaction.commit();
    res.status(201).json({ household });
  } catch (e) { if (transaction && !transaction.finished) await transaction.rollback(); next(e); }
});

// PATCH /api/households/:id — update household (ADMIN, COMMITTEE)
router.patch('/:id', authenticate, allow('ADMIN', 'COMMITTEE'), [
  param('id').isInt({ min: 1 }),
  body('headOfHouseholdName').optional().trim().isLength({ min: 1, max: 120 }),
  body('phone').optional({ nullable: true }).matches(/^\+?[0-9\s()-]{7,30}$/),
  body('membersCount').optional().isInt({ min: 1, max: 50 }),
  body('waterPointId').optional({ nullable: true }).isInt({ min: 1 }),
  body('active').optional().isBoolean(),
  body('notes').optional({ nullable: true }).isString().isLength({ max: 5000 }),
  body('householdNumber').optional({ nullable: true }).isString().isLength({ max: 32 }),
  body('latitude').optional({ nullable: true }).isFloat({ min: -90, max: 90 }),
  body('longitude').optional({ nullable: true }).isFloat({ min: -180, max: 180 }),
  body('vulnerability').optional().isIn(['NONE', 'LOW', 'MODERATE', 'HIGH', 'CRITICAL'])
], allowOnly('body', ['headOfHouseholdName', 'phone', 'membersCount', 'waterPointId', 'active', 'notes', 'householdNumber', 'latitude', 'longitude', 'vulnerability']), validate, async (req, res, next) => {
  let transaction;
  try {
    transaction = await sequelize.transaction();
    const household = await Household.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!scoped(req, household, res)) { await transaction.rollback(); return; }
    const changes = {};
    if (req.body.headOfHouseholdName !== undefined) changes.headOfHouseholdName = req.body.headOfHouseholdName;
    if (req.body.phone !== undefined) changes.phone = req.body.phone;
    if (req.body.membersCount !== undefined) changes.membersCount = req.body.membersCount;
    if (req.body.waterPointId !== undefined) {
      if (req.body.waterPointId) {
        const point = await WaterPoint.findByPk(req.body.waterPointId, { transaction, lock: transaction.LOCK.UPDATE });
        if (!point || Number(point.communityId) !== Number(household.communityId)) { await transaction.rollback(); return res.status(400).json({ error: 'Water point does not belong to this community.' }); }
      }
      changes.waterPointId = req.body.waterPointId;
    }
    if (req.body.active !== undefined) changes.active = req.body.active === true;
    if (req.body.notes !== undefined) changes.notes = req.body.notes;
    if (req.body.householdNumber !== undefined) changes.householdNumber = req.body.householdNumber;
    if (req.body.latitude !== undefined) changes.latitude = req.body.latitude;
    if (req.body.longitude !== undefined) changes.longitude = req.body.longitude;
    if (req.body.vulnerability !== undefined) changes.vulnerability = req.body.vulnerability;
    if (!Object.keys(changes).length) { await transaction.rollback(); return res.status(400).json({ error: 'Provide at least one field to update.' }); }
    await household.update(changes, { transaction });
    await audit(req, 'UPDATE', 'Household', household.id, { fields: Object.keys(changes) }, { transaction });
    await transaction.commit();
    res.json({ household });
  } catch (e) { if (transaction && !transaction.finished) await transaction.rollback(); next(e); }
});

// DELETE /api/households/:id — delete household (ADMIN only)
router.delete('/:id', authenticate, allow('ADMIN'), [param('id').isInt({ min: 1 })], allowOnly('body', []), validate, async (req, res, next) => {
  let transaction;
  try {
    transaction = await sequelize.transaction();
    const household = await Household.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!scoped(req, household, res)) { await transaction.rollback(); return; }
    await audit(req, 'DELETE', 'Household', household.id, undefined, { transaction });
    await household.destroy({ transaction });
    await transaction.commit();
    res.status(204).end();
  } catch (e) { if (transaction && !transaction.finished) await transaction.rollback(); next(e); }
});

// POST /api/households/:id/verify — mark a household beneficiary as verified
router.post('/:id/verify', authenticate, allow('ADMIN', 'COMMITTEE'), [param('id').isInt({ min: 1 })], allowOnly('body', []), validate, async (req, res, next) => {
  const transaction = await sequelize.transaction();
  try {
    const household = await Household.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!scoped(req, household, res)) { await transaction.rollback(); return; }
    await household.update({ beneficiaryVerified: true, verifiedById: req.user.id, verifiedAt: new Date() }, { transaction });
    await audit(req, 'VERIFY', 'Household', household.id, {}, { transaction });
    await transaction.commit();
    res.json({ household });
  } catch (e) { if (!transaction.finished) await transaction.rollback(); next(e); }
});

// POST /api/households/:id/access-logs — record an access/service event
router.post('/:id/access-logs', authenticate, allow('ADMIN', 'COMMITTEE', 'TECHNICIAN'), [
  param('id').isInt({ min: 1 }),
  body('accessType').optional().isIn(['SERVICE', 'INSPECTION', 'DELIVERY', 'OTHER']),
  body('accessDate').optional().isISO8601(),
  body('litres').optional({ nullable: true }).isFloat({ min: 0 }),
  body('notes').optional({ nullable: true }).isString().isLength({ max: 2000 })
], allowOnly('body', ['accessType', 'accessDate', 'litres', 'notes']), validate, async (req, res, next) => {
  const transaction = await sequelize.transaction();
  try {
    const household = await Household.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!scoped(req, household, res)) { await transaction.rollback(); return; }
    const log = await HouseholdAccessLog.create({ householdId: household.id, accessType: req.body.accessType || 'SERVICE', accessDate: req.body.accessDate ? new Date(req.body.accessDate) : new Date(), litres: req.body.litres ?? null, notes: req.body.notes || null }, { transaction });
    await audit(req, 'CREATE', 'HouseholdAccessLog', log.id, { householdId: household.id }, { transaction });
    await transaction.commit();
    res.status(201).json({ log });
  } catch (e) { if (!transaction.finished) await transaction.rollback(); next(e); }
});

// GET /api/households/:id/access-logs — list a household's access history
router.get('/:id/access-logs', authenticate, [param('id').isInt({ min: 1 })], allowOnly('query', []), validate, async (req, res, next) => {
  try {
    const household = await Household.findByPk(req.params.id);
    if (!scoped(req, household, res)) return;
    const logs = await HouseholdAccessLog.findAll({ where: { householdId: household.id }, order: [['accessDate', 'DESC']] });
    res.json({ logs });
  } catch (e) { next(e); }
});

module.exports = router;
