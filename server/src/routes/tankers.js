const router = require('express').Router();
const { body, query, param } = require('express-validator');
const { Op } = require('sequelize');
const { sequelize, WaterTanker, TankerDelivery, Community, User } = require('../models');
const { authenticate, allow, recordDenied } = require('../middleware/auth');
const { communityScope } = require('../middleware/scope');
const validate = require('../middleware/validate');
const audit = require('../utils/audit');
const { allowOnly } = require('../middleware/requestShape');

router.get('/', authenticate, communityScope, [query('status').optional().isIn(['AVAILABLE', 'ON_ROUTE', 'MAINTENANCE', 'INACTIVE']), query('limit').optional().isInt({ min: 1, max: 200 }), query('offset').optional().isInt({ min: 0, max: 100000 })], allowOnly('query', ['status', 'limit', 'offset']), validate, async (req, res, next) => {
  try {
    const where = req.user.role === 'ADMIN' ? {} : { communityId: req.communityId };
    if (req.query.status) where.status = req.query.status;
    const limit = Number(req.query.limit || 100), offset = Number(req.query.offset || 0);
    const { rows: tankers, count } = await WaterTanker.findAndCountAll({ where, include: [{ model: Community, as: 'community', attributes: ['id', 'name'] }], order: [['createdAt', 'DESC']], limit, offset });
    res.json({ tankers, pagination: { limit, offset, total: count } });
  } catch (err) { next(err); }
});

router.post('/', authenticate, allow('ADMIN', 'COMMITTEE'), [body('registrationNumber').trim().isLength({ min: 2, max: 40 }), body('capacityLitres').isFloat({ min: 1, max: 9999999 }), body('communityId').optional().isInt({ min: 1 }), body('driverName').optional({ nullable: true }).isString().isLength({ max: 120 }), body('driverPhone').optional({ nullable: true }).matches(/^\+?[0-9\s()-]{7,20}$/), body('notes').optional({ nullable: true }).isString().isLength({ max: 2000 })], allowOnly('body', ['registrationNumber', 'capacityLitres', 'communityId', 'driverName', 'driverPhone', 'notes']), validate, async (req, res, next) => {
  try {
    const communityId = req.user.role === 'ADMIN' ? req.body.communityId : req.user.communityId;
    if (!communityId) return res.status(400).json({ error: 'communityId is required for an administrator.' });
    const dup = await WaterTanker.findOne({ where: { registrationNumber: req.body.registrationNumber } });
    if (dup) return res.status(409).json({ error: 'A tanker with this registration number already exists.' });
    const tanker = await WaterTanker.create({ registrationNumber: req.body.registrationNumber.trim(), capacityLitres: Number(req.body.capacityLitres), communityId, driverName: req.body.driverName || null, driverPhone: req.body.driverPhone || null, notes: req.body.notes || null, status: 'AVAILABLE' });
    await audit(req, 'CREATE', 'WaterTanker', tanker.id, { communityId });
    res.status(201).json({ tanker });
  } catch (err) { next(err); }
});

router.patch('/:id', authenticate, allow('ADMIN', 'COMMITTEE'), [param('id').isInt({ min: 1 }), body('capacityLitres').optional().isFloat({ min: 1, max: 9999999 }), body('driverName').optional({ nullable: true }).isString().isLength({ max: 120 }), body('driverPhone').optional({ nullable: true }).matches(/^\+?[0-9\s()-]{7,20}$/), body('status').optional().isIn(['AVAILABLE', 'ON_ROUTE', 'MAINTENANCE', 'INACTIVE']), body('notes').optional({ nullable: true }).isString().isLength({ max: 2000 })], allowOnly('body', ['capacityLitres', 'driverName', 'driverPhone', 'status', 'notes']), validate, async (req, res, next) => {
  try {
    const tanker = await WaterTanker.findByPk(req.params.id);
    if (!tanker) return res.status(404).json({ error: 'Tanker not found.' });
    if (req.user.role !== 'ADMIN' && Number(tanker.communityId) !== Number(req.user.communityId)) { recordDenied(req, 'COMMUNITY_SCOPE_DENIED'); return res.status(403).json({ error: 'You can only manage your community tankers.' }); }
    const changes = Object.fromEntries(Object.entries(req.body).filter(([k]) => ['capacityLitres', 'driverName', 'driverPhone', 'status', 'notes'].includes(k)));
    if (changes.capacityLitres !== undefined) changes.capacityLitres = Number(changes.capacityLitres);
    await tanker.update(changes);
    await audit(req, 'UPDATE', 'WaterTanker', tanker.id, { fields: Object.keys(changes) });
    res.json({ tanker });
  } catch (err) { next(err); }
});

router.get('/:id/deliveries', authenticate, communityScope, [param('id').isInt({ min: 1 }), query('limit').optional().isInt({ min: 1, max: 200 }), query('offset').optional().isInt({ min: 0, max: 100000 })], allowOnly('query', ['limit', 'offset']), validate, async (req, res, next) => {
  try {
    const tanker = await WaterTanker.findByPk(req.params.id);
    if (!tanker) return res.status(404).json({ error: 'Tanker not found.' });
    if (req.user.role !== 'ADMIN' && Number(tanker.communityId) !== Number(req.user.communityId)) { recordDenied(req, 'COMMUNITY_SCOPE_DENIED'); return res.status(403).json({ error: 'You can only view your community tankers.' }); }
    const limit = Number(req.query.limit || 100), offset = Number(req.query.offset || 0);
    const { rows: deliveries, count } = await TankerDelivery.findAndCountAll({ where: { tankerId: tanker.id }, include: [{ model: User, as: 'driver', attributes: ['id', 'fullName'] }], order: [['createdAt', 'DESC']], limit, offset });
    res.json({ deliveries, pagination: { limit, offset, total: count } });
  } catch (err) { next(err); }
});

// Record a delivery with route, volume, beneficiary confirmation, signature, and losses.
router.post('/:id/deliveries', authenticate, allow('ADMIN', 'COMMITTEE'), [
  param('id').isInt({ min: 1 }), body('routeName').optional({ nullable: true }).isString().isLength({ max: 160 }),
  body('departureLitres').optional({ nullable: true }).isFloat({ min: 0 }), body('arrivalLitres').optional({ nullable: true }).isFloat({ min: 0 }),
  body('deliveredLitres').isFloat({ min: 0.01 }), body('departedAt').optional().isISO8601(), body('arrivedAt').optional().isISO8601(),
  body('beneficiaryConfirmed').optional().isBoolean(), body('beneficiaryName').optional({ nullable: true }).isString().isLength({ max: 120 }),
  body('signature').optional({ nullable: true }).isString().isLength({ max: 2000 }), body('deliveryLocation').optional({ nullable: true }).isString().isLength({ max: 255 }),
  body('latitude').optional({ nullable: true }).isFloat({ min: -90, max: 90 }), body('longitude').optional({ nullable: true }).isFloat({ min: -180, max: 180 }),
  body('notes').optional({ nullable: true }).isString().isLength({ max: 2000 })
], allowOnly('body', ['routeName', 'departureLitres', 'arrivalLitres', 'deliveredLitres', 'departedAt', 'arrivedAt', 'beneficiaryConfirmed', 'beneficiaryName', 'signature', 'deliveryLocation', 'latitude', 'longitude', 'notes']), validate, async (req, res, next) => {
  const transaction = await sequelize.transaction();
  try {
    const tanker = await WaterTanker.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!tanker) { await transaction.rollback(); return res.status(404).json({ error: 'Tanker not found.' }); }
    if (req.user.role !== 'ADMIN' && Number(tanker.communityId) !== Number(req.user.communityId)) { recordDenied(req, 'COMMUNITY_SCOPE_DENIED'); await transaction.rollback(); return res.status(403).json({ error: 'You can only record deliveries for your community tankers.' }); }
    const departure = req.body.departureLitres != null ? Number(req.body.departureLitres) : Number(tanker.capacityLitres);
    const delivered = Number(req.body.deliveredLitres);
    if (delivered > departure) { await transaction.rollback(); return res.status(400).json({ error: 'Delivered volume cannot exceed departure volume.' }); }
    const arrival = req.body.arrivalLitres != null ? Number(req.body.arrivalLitres) : departure - delivered;
    const losses = Math.max(0, Number((departure - arrival - delivered).toFixed(2)));
    const delivery = await TankerDelivery.create({ tankerId: tanker.id, communityId: tanker.communityId, routeName: req.body.routeName || null, departureLitres: departure, arrivalLitres: arrival, deliveredLitres: delivered, lossesLitres: losses, departedAt: req.body.departedAt ? new Date(req.body.departedAt) : new Date(), arrivedAt: req.body.arrivedAt ? new Date(req.body.arrivedAt) : new Date(), beneficiaryConfirmed: req.body.beneficiaryConfirmed === true, beneficiaryName: req.body.beneficiaryName || null, signature: req.body.signature || null, deliveryLocation: req.body.deliveryLocation || null, latitude: req.body.latitude ?? null, longitude: req.body.longitude ?? null, driverId: req.user.id, notes: req.body.notes || null }, { transaction });
    await tanker.update({ status: 'AVAILABLE' }, { transaction });
    await audit(req, 'TANKER_DELIVERY_RECORDED', 'TankerDelivery', delivery.id, { tankerId: tanker.id, deliveredLitres: delivered, lossesLitres: losses }, { transaction });
    await transaction.commit();
    res.status(201).json({ delivery, lossesLitres: losses });
  } catch (err) { if (!transaction.finished) await transaction.rollback(); next(err); }
});

// Daily / weekly distribution plan summary.
router.get('/plan/summary', authenticate, communityScope, [query('from').optional().isISO8601(), query('to').optional().isISO8601()], allowOnly('query', ['from', 'to']), validate, async (req, res, next) => {
  try {
    const where = req.user.role === 'ADMIN' ? {} : { communityId: req.communityId };
    const from = req.query.from ? new Date(req.query.from) : new Date(new Date().setHours(0, 0, 0, 0));
    const to = req.query.to ? new Date(req.query.to) : new Date(Date.now() + 7 * 86400000);
    where.createdAt = { [Op.between]: [from, to] };
    const deliveries = await TankerDelivery.findAll({ where, include: [{ model: WaterTanker, as: 'tanker', attributes: ['id', 'registrationNumber'] }] });
    const totalDelivered = deliveries.reduce((s, d) => s + Number(d.deliveredLitres), 0);
    const totalLosses = deliveries.reduce((s, d) => s + Number(d.lossesLitres), 0);
    const daily = {};
    for (const d of deliveries) { const key = new Date(d.createdAt).toISOString().slice(0, 10); daily[key] = (daily[key] || 0) + Number(d.deliveredLitres); }
    res.json({ range: { from, to }, totalDeliveries: deliveries.length, totalDeliveredLitres: Number(totalDelivered.toFixed(2)), totalLossesLitres: Number(totalLosses.toFixed(2)), daily });
  } catch (err) { next(err); }
});

module.exports = router;