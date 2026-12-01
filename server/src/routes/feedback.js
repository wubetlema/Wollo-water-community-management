const router = require('express').Router();
const { body, query, param } = require('express-validator');
const { Op } = require('sequelize');
const { sequelize, CommunityFeedback, WaterPoint, Community, User } = require('../models');
const { authenticate, allow, recordDenied } = require('../middleware/auth');
const { communityScope } = require('../middleware/scope');
const validate = require('../middleware/validate');
const audit = require('../utils/audit');
const notifyUser = require('../utils/notify');
const { allowOnly } = require('../middleware/requestShape');

const include = [
  { model: WaterPoint, as: 'waterPoint', attributes: ['id', 'name'] },
  { model: Community, as: 'community', attributes: ['id', 'name'] },
  { model: User, as: 'submittedBy', attributes: ['id', 'fullName', 'role'] },
  { model: User, as: 'resolvedBy', attributes: ['id', 'fullName'] }
];

function scoped(req, item, res) {
  if (!item) { res.status(404).json({ error: 'Feedback not found.' }); return false; }
  if (req.user.role !== 'ADMIN' && Number(item.communityId) !== Number(req.user.communityId)) { recordDenied(req, 'COMMUNITY_SCOPE_DENIED'); res.status(403).json({ error: 'You can only access feedback from your community.' }); return false; }
  return true;
}

// GET /api/feedback — list feedback (community-scoped)
router.get('/', authenticate, communityScope, [
  query('type').optional().isIn(['SATISFACTION_SURVEY', 'COMPLAINT', 'SERVICE_RATING', 'PARTICIPATION', 'OTHER']),
  query('status').optional().isIn(['OPEN', 'UNDER_REVIEW', 'RESOLVED', 'CLOSED']),
  query('priority').optional().isIn(['LOW', 'NORMAL', 'HIGH', 'URGENT']),
  query('isAnonymous').optional().isBoolean(),
  query('from').optional().isISO8601(),
  query('to').optional().isISO8601(),
  query('limit').optional().isInt({ min: 1, max: 200 }),
  query('offset').optional().isInt({ min: 0, max: 100000 })
], allowOnly('query', ['type', 'status', 'priority', 'isAnonymous', 'from', 'to', 'limit', 'offset']), validate, async (req, res, next) => {
  try {
    const where = req.user.role === 'ADMIN' ? {} : { communityId: req.communityId };
    if (req.query.type) where.type = req.query.type;
    if (req.query.status) where.status = req.query.status;
    if (req.query.priority) where.priority = req.query.priority;
    if (req.query.isAnonymous !== undefined) where.isAnonymous = req.query.isAnonymous === 'true';
    if (req.query.from || req.query.to) {
      where.createdAt = {};
      if (req.query.from) where.createdAt[Op.gte] = new Date(req.query.from);
      if (req.query.to) { const end = new Date(req.query.to); end.setHours(23, 59, 59, 999); where.createdAt[Op.lte] = end; }
    }
    const limit = Number(req.query.limit || 100), offset = Number(req.query.offset || 0);
    const { rows: feedback, count } = await CommunityFeedback.findAndCountAll({ where, include, order: [['createdAt', 'DESC']], limit, offset });
    res.json({ feedback, pagination: { limit, offset, total: count } });
  } catch (e) { next(e); }
});

// GET /api/feedback/stats — feedback summary statistics
router.get('/stats', authenticate, communityScope, allowOnly('query', []), validate, async (req, res, next) => {
  try {
    const where = req.user.role === 'ADMIN' ? {} : { communityId: req.communityId };
    const feedback = await CommunityFeedback.findAll({ where, attributes: ['id', 'type', 'rating', 'status', 'priority', 'isAnonymous', 'createdAt', 'resolvedAt', 'communityId', 'waterPointId'] });
    const total = feedback.length;
    const byType = {};
    for (const f of feedback) { byType[f.type] = (byType[f.type] || 0) + 1; }
    const byStatus = {};
    for (const f of feedback) { byStatus[f.status] = (byStatus[f.status] || 0) + 1; }
    const ratings = feedback.filter(f => f.rating !== null).map(f => f.rating);
    const avgRating = ratings.length ? (ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(2) : null;
    const openCount = feedback.filter(f => f.status === 'OPEN').length;
    const resolvedCount = feedback.filter(f => f.status === 'RESOLVED').length;
    const anonymousCount = feedback.filter(f => f.isAnonymous).length;
    const complaints = feedback.filter(f => f.type === 'COMPLAINT');
    const urgentComplaints = complaints.filter(f => f.priority === 'URGENT' || f.priority === 'HIGH').length;
    res.json({ stats: { total, byType, byStatus, averageRating: avgRating, openCount, resolvedCount, anonymousCount, urgentComplaints } });
  } catch (e) { next(e); }
});

// POST /api/feedback — submit feedback (any authenticated role; anonymous allowed)
router.post('/', authenticate, [
  body('title').trim().isLength({ min: 1, max: 180 }),
  body('description').trim().isLength({ min: 1, max: 10000 }),
  body('type').optional().isIn(['SATISFACTION_SURVEY', 'COMPLAINT', 'SERVICE_RATING', 'PARTICIPATION', 'OTHER']),
  body('rating').optional().isInt({ min: 1, max: 5 }),
  body('isAnonymous').optional().isBoolean(),
  body('priority').optional().isIn(['LOW', 'NORMAL', 'HIGH', 'URGENT']),
  body('communityId').optional().isInt({ min: 1 }),
  body('waterPointId').optional({ nullable: true }).isInt({ min: 1 }),
  body('submittedByName').optional({ nullable: true }).trim().isLength({ max: 120 }),
  body('submittedByPhone').optional({ nullable: true }).matches(/^\+?[0-9\s()-]{7,30}$/),
  body('latitude').optional({ nullable: true }).isFloat({ min: -90, max: 90 }),
  body('longitude').optional({ nullable: true }).isFloat({ min: -180, max: 180 })
], allowOnly('body', ['title', 'description', 'type', 'rating', 'isAnonymous', 'priority', 'communityId', 'waterPointId', 'submittedByName', 'submittedByPhone', 'latitude', 'longitude']), validate, async (req, res, next) => {
  let transaction;
  try {
    transaction = await sequelize.transaction();
    const communityId = req.user.role === 'ADMIN' ? (req.body.communityId || req.user.communityId) : req.user.communityId;
    if (!communityId) { await transaction.rollback(); return res.status(400).json({ error: 'Assign a community before submitting feedback.' }); }
    if (req.body.waterPointId) {
      const point = await WaterPoint.findByPk(req.body.waterPointId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!point || Number(point.communityId) !== Number(communityId)) { await transaction.rollback(); return res.status(400).json({ error: 'Water point does not belong to this community.' }); }
    }
    const isAnonymous = req.body.isAnonymous === true;
    const feedback = await CommunityFeedback.create({
      title: req.body.title,
      description: req.body.description,
      type: req.body.type || 'SATISFACTION_SURVEY',
      rating: req.body.rating ?? null,
      isAnonymous,
      priority: req.body.priority || 'NORMAL',
      communityId,
      waterPointId: req.body.waterPointId || null,
      submittedById: isAnonymous ? null : req.user.id,
      submittedByName: isAnonymous ? (req.body.submittedByName || 'Anonymous') : req.user.fullName,
      submittedByPhone: isAnonymous ? (req.body.submittedByPhone || null) : req.user.phone,
      latitude: req.body.latitude ?? null,
      longitude: req.body.longitude ?? null,
      followUpDueAt: new Date(Date.now() + 7 * 24 * 3600000)
    }, { transaction });
    await audit(req, 'CREATE', 'CommunityFeedback', feedback.id, { type: feedback.type, isAnonymous, communityId }, { transaction });
    await transaction.commit();
    // Notify community staff for complaints and urgent feedback
    if (feedback.type === 'COMPLAINT' || feedback.priority === 'URGENT') {
      const staff = await User.findAll({ where: { communityId, role: 'COMMITTEE', active: true, approvalStatus: 'APPROVED' }, attributes: ['id'] });
      for (const member of staff) await notifyUser(member.id, 'New community feedback', `${feedback.title} (${feedback.type})`, `/feedback/${feedback.id}`);
    }
    res.status(201).json({ feedback });
  } catch (e) { if (transaction && !transaction.finished) await transaction.rollback(); next(e); }
});

// PATCH /api/feedback/:id — update/resolve feedback (ADMIN, COMMITTEE)
router.patch('/:id', authenticate, allow('ADMIN', 'COMMITTEE'), [
  param('id').isInt({ min: 1 }),
  body('status').optional().isIn(['OPEN', 'UNDER_REVIEW', 'RESOLVED', 'CLOSED']),
  body('priority').optional().isIn(['LOW', 'NORMAL', 'HIGH', 'URGENT']),
  body('responseNotes').optional({ nullable: true }).isString().isLength({ max: 5000 })
], allowOnly('body', ['status', 'priority', 'responseNotes']), validate, async (req, res, next) => {
  let transaction;
  try {
    transaction = await sequelize.transaction();
    const feedback = await CommunityFeedback.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!scoped(req, feedback, res)) { await transaction.rollback(); return; }
    const changes = {};
    if (req.body.status !== undefined) changes.status = req.body.status;
    if (req.body.priority !== undefined) changes.priority = req.body.priority;
    if (req.body.responseNotes !== undefined) changes.responseNotes = req.body.responseNotes;
    if (changes.status === 'RESOLVED' || changes.status === 'CLOSED') { changes.resolvedAt = new Date(); changes.resolvedById = req.user.id; }
    if (!Object.keys(changes).length) { await transaction.rollback(); return res.status(400).json({ error: 'Provide at least one field to update.' }); }
    await feedback.update(changes, { transaction });
    await audit(req, 'UPDATE', 'CommunityFeedback', feedback.id, { fromStatus: feedback.status, toStatus: changes.status || feedback.status }, { transaction });
    await transaction.commit();
    res.json({ feedback });
  } catch (e) { if (transaction && !transaction.finished) await transaction.rollback(); next(e); }
});

// GET /api/feedback/:id/history — workflow history for a single feedback item
router.get('/:id/history', authenticate, communityScope, [param('id').isInt({ min: 1 })], allowOnly('query', []), validate, async (req, res, next) => {
  try {
    const feedback = await CommunityFeedback.findByPk(req.params.id);
    if (!scoped(req, feedback, res)) return;
    // CommunityFeedback does not have a separate history table; return audit-log
    // entries for this entity so the frontend history modal shows meaningful data.
    const { AuditLog, User } = require('../models');
    const history = await AuditLog.findAll({
      where: { entityType: 'CommunityFeedback', entityId: feedback.id },
      include: [{ model: User, as: 'user', attributes: ['id', 'fullName', 'role'] }],
      order: [['createdAt', 'ASC']],
    });
    // Map to the shape the frontend expects: action, fromStatus, toStatus, actor, notes
    const mapped = history.map(entry => ({
      id: entry.id,
      createdAt: entry.createdAt,
      action: entry.action,
      fromStatus: entry.details?.fromStatus || null,
      toStatus: entry.details?.toStatus || null,
      notes: entry.details?.notes || null,
      actor: entry.user ? { id: entry.user.id, fullName: entry.user.fullName, role: entry.user.role } : null,
    }));
    res.json({ history: mapped });
  } catch (e) { next(e); }
});

// DELETE /api/feedback/:id — delete feedback (ADMIN only)
router.delete('/:id', authenticate, allow('ADMIN'), [param('id').isInt({ min: 1 })], allowOnly('body', []), validate, async (req, res, next) => {
  let transaction;
  try {
    transaction = await sequelize.transaction();
    const feedback = await CommunityFeedback.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!scoped(req, feedback, res)) { await transaction.rollback(); return; }
    await audit(req, 'DELETE', 'CommunityFeedback', feedback.id, undefined, { transaction });
    await feedback.destroy({ transaction });
    await transaction.commit();
    res.status(204).end();
  } catch (e) { if (transaction && !transaction.finished) await transaction.rollback(); next(e); }
});

module.exports = router;
