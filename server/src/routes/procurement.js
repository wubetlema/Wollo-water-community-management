const router = require('express').Router();
const { body, query, param } = require('express-validator');
const { Op } = require('sequelize');
const { sequelize, Supplier, PurchaseOrder, Community, User, SparePart } = require('../models');
const { authenticate, allow, recordDenied } = require('../middleware/auth');
const { communityScope } = require('../middleware/scope');
const validate = require('../middleware/validate');
const audit = require('../utils/audit');
const { allowOnly } = require('../middleware/requestShape');

// ── Suppliers ─────────────────────────────────────────────────────────
router.get('/suppliers', authenticate, communityScope, [query('active').optional().isBoolean(), query('limit').optional().isInt({ min: 1, max: 200 }), query('offset').optional().isInt({ min: 0, max: 100000 })], allowOnly('query', ['active', 'limit', 'offset']), validate, async (req, res, next) => {
  try {
    const where = req.user.role === 'ADMIN' ? {} : { communityId: req.communityId };
    if (req.query.active !== undefined) where.active = req.query.active === 'true';
    const limit = Number(req.query.limit || 100), offset = Number(req.query.offset || 0);
    const { rows: suppliers, count } = await Supplier.findAndCountAll({ where, order: [['name', 'ASC']], limit, offset });
    res.json({ suppliers, pagination: { limit, offset, total: count } });
  } catch (err) { next(err); }
});

router.post('/suppliers', authenticate, allow('ADMIN', 'COMMITTEE'), [body('name').trim().isLength({ min: 2, max: 160 }), body('contactName').optional({ nullable: true }).isString().isLength({ max: 120 }), body('phone').optional({ nullable: true }).matches(/^\+?[0-9\s()-]{7,20}$/), body('email').optional({ nullable: true }).isEmail().isLength({ max: 190 }), body('address').optional({ nullable: true }).isString().isLength({ max: 255 }), body('notes').optional({ nullable: true }).isString().isLength({ max: 2000 })], allowOnly('body', ['name', 'contactName', 'phone', 'email', 'address', 'notes']), validate, async (req, res, next) => {
  try {
    const communityId = req.user.communityId;
    if (!communityId) return res.status(400).json({ error: 'A community is required.' });
    const supplier = await Supplier.create({ ...req.body, communityId, active: true });
    await audit(req, 'CREATE', 'Supplier', supplier.id, { communityId });
    res.status(201).json({ supplier });
  } catch (err) { next(err); }
});

router.patch('/suppliers/:id', authenticate, allow('ADMIN', 'COMMITTEE'), [param('id').isInt({ min: 1 }), body('name').optional().trim().isLength({ min: 2, max: 160 }), body('contactName').optional({ nullable: true }).isString().isLength({ max: 120 }), body('phone').optional({ nullable: true }).matches(/^\+?[0-9\s()-]{7,20}$/), body('email').optional({ nullable: true }).isEmail().isLength({ max: 190 }), body('address').optional({ nullable: true }).isString().isLength({ max: 255 }), body('active').optional().isBoolean(), body('notes').optional({ nullable: true }).isString().isLength({ max: 2000 })], allowOnly('body', ['name', 'contactName', 'phone', 'email', 'address', 'active', 'notes']), validate, async (req, res, next) => {
  try {
    const supplier = await Supplier.findByPk(req.params.id);
    if (!supplier) return res.status(404).json({ error: 'Supplier not found.' });
    if (req.user.role !== 'ADMIN' && Number(supplier.communityId) !== Number(req.user.communityId)) { recordDenied(req, 'COMMUNITY_SCOPE_DENIED'); return res.status(403).json({ error: 'Not your community.' }); }
    await supplier.update(Object.fromEntries(Object.entries(req.body)));
    await audit(req, 'UPDATE', 'Supplier', supplier.id, { fields: Object.keys(req.body) });
    res.json({ supplier });
  } catch (err) { next(err); }
});

// ── Purchase orders ───────────────────────────────────────────────────
router.get('/purchase-orders', authenticate, communityScope, [query('status').optional().isIn(['DRAFT', 'ORDERED', 'RECEIVED', 'CANCELLED']), query('limit').optional().isInt({ min: 1, max: 200 }), query('offset').optional().isInt({ min: 0, max: 100000 })], allowOnly('query', ['status', 'limit', 'offset']), validate, async (req, res, next) => {
  try {
    const where = req.user.role === 'ADMIN' ? {} : { communityId: req.communityId };
    if (req.query.status) where.status = req.query.status;
    const limit = Number(req.query.limit || 100), offset = Number(req.query.offset || 0);
    const { rows: orders, count } = await PurchaseOrder.findAndCountAll({ where, include: [{ model: Community, as: 'community', attributes: ['id', 'name'] }], order: [['createdAt', 'DESC']], limit, offset });
    res.json({ orders, pagination: { limit, offset, total: count } });
  } catch (err) { next(err); }
});

router.post('/purchase-orders', authenticate, allow('ADMIN', 'COMMITTEE'), [body('expectedAt').optional({ nullable: true }).isISO8601(), body('items').isArray({ min: 1, max: 50 }), body('items.*.name').trim().isLength({ min: 1, max: 160 }), body('items.*.quantity').isFloat({ min: 0.01 }), body('items.*.unitCost').isFloat({ min: 0 }), body('notes').optional({ nullable: true }).isString().isLength({ max: 2000 })], allowOnly('body', ['expectedAt', 'items', 'notes']), validate, async (req, res, next) => {
  const transaction = await sequelize.transaction();
  try {
    const communityId = req.user.communityId;
    if (!communityId) { await transaction.rollback(); return res.status(400).json({ error: 'A community is required.' }); }
    const totalCost = req.body.items.reduce((s, i) => s + Number(i.quantity) * Number(i.unitCost), 0);
    const orderNumber = `PO-${String(communityId).padStart(3, '0')}-${Date.now().toString(36).toUpperCase()}`;
    const order = await PurchaseOrder.create({ orderNumber, communityId, createdById: req.user.id, status: 'DRAFT', expectedAt: req.body.expectedAt || null, totalCost: Number(totalCost.toFixed(2)), items: req.body.items, notes: req.body.notes || null }, { transaction });
    await audit(req, 'CREATE', 'PurchaseOrder', order.id, { orderNumber, totalCost: order.totalCost }, { transaction });
    await transaction.commit();
    res.status(201).json({ order });
  } catch (err) { if (!transaction.finished) await transaction.rollback(); next(err); }
});

router.patch('/purchase-orders/:id', authenticate, allow('ADMIN', 'COMMITTEE'), [param('id').isInt({ min: 1 }), body('status').optional().isIn(['DRAFT', 'ORDERED', 'RECEIVED', 'CANCELLED']), body('notes').optional({ nullable: true }).isString().isLength({ max: 2000 })], allowOnly('body', ['status', 'notes']), validate, async (req, res, next) => {
  const transaction = await sequelize.transaction();
  try {
    const order = await PurchaseOrder.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!order) { await transaction.rollback(); return res.status(404).json({ error: 'Purchase order not found.' }); }
    if (req.user.role !== 'ADMIN' && Number(order.communityId) !== Number(req.user.communityId)) { recordDenied(req, 'COMMUNITY_SCOPE_DENIED'); await transaction.rollback(); return res.status(403).json({ error: 'Not your community.' }); }
    const changes = {};
    if (req.body.status !== undefined) changes.status = req.body.status;
    if (req.body.notes !== undefined) changes.notes = req.body.notes;
    if (req.body.status === 'ORDERED') changes.orderedAt = new Date();
    if (req.body.status === 'RECEIVED') { changes.receivedAt = new Date(); for (const item of (order.items || [])) { const part = await SparePart.findOne({ where: { communityId: order.communityId, name: item.name }, transaction }); if (part) await part.update({ quantity: Number(part.quantity) + Number(item.quantity), unitCost: Number(item.unitCost) }, { transaction }); } }
    await order.update(changes, { transaction });
    await audit(req, 'UPDATE', 'PurchaseOrder', order.id, { status: order.status }, { transaction });
    await transaction.commit();
    res.json({ order });
  } catch (err) { if (!transaction.finished) await transaction.rollback(); next(err); }
});

module.exports = router;