const router = require('express').Router();
const { body, query, param } = require('express-validator');
const { sequelize, WaterPointInspection, WaterPoint, Community, User } = require('../models');
const { authenticate, allow } = require('../middleware/auth');
const { communityScope } = require('../middleware/scope');
const validate = require('../middleware/validate');
const audit = require('../utils/audit');
const notifyUser = require('../utils/notify');
const { allowOnly } = require('../middleware/requestShape');

router.get('/', authenticate, communityScope, [
  query('communityId').optional().isInt({ min: 1 }),
  query('waterPointId').optional().isInt({ min: 1 }),
  query('limit').optional().isInt({ min: 1, max: 200 }),
  query('offset').optional().isInt({ min: 0, max: 100000 })
], allowOnly('query', ['communityId', 'waterPointId', 'limit', 'offset']), validate, async (req, res, next) => {
  try {
    const where = req.user.role === 'ADMIN' ? {} : { communityId: req.communityId };
    if (req.user.role === 'ADMIN' && req.query.communityId) where.communityId = Number(req.query.communityId);
    if (req.query.waterPointId) where.waterPointId = Number(req.query.waterPointId);
    const limit = Number(req.query.limit || 100), offset = Number(req.query.offset || 0);
    const { rows: inspections, count } = await WaterPointInspection.findAndCountAll({
      where,
      include: [
        { model: WaterPoint, as: 'waterPoint', attributes: ['id', 'name'] },
        { model: Community, as: 'community', attributes: ['id', 'name'] },
        { model: User, as: 'inspector', attributes: ['id', 'fullName'] }
      ],
      order: [['inspectedAt', 'DESC']],
      limit, offset
    });
    res.json({ inspections, pagination: { limit, offset, total: count } });
  } catch (e) { next(e); }
});

router.post('/', authenticate, allow('ADMIN', 'COMMITTEE'), [
  body('waterPointId').isInt({ min: 1 }),
  body('inspectedAt').optional().isISO8601(),
  body('clientOperationId').optional().isUUID(),
  body('overallCondition').isIn(['GOOD', 'FAIR', 'POOR']),
  body('functionality').isIn(['OPERATIONAL', 'LIMITED', 'NON_FUNCTIONAL']),
  body('cleanliness').isIn(['GOOD', 'FAIR', 'POOR']),
  body('accessibility').isIn(['GOOD', 'FAIR', 'POOR']),
  body('sanitation').isIn(['GOOD', 'FAIR', 'POOR']),
  body('followUpDueAt').optional({ nullable: true }).isISO8601(),
  body('notes').optional({ nullable: true }).isString().isLength({ max: 5000 })
], allowOnly('body', ['waterPointId', 'inspectedAt', 'clientOperationId', 'overallCondition', 'functionality', 'cleanliness', 'accessibility', 'sanitation', 'followUpDueAt', 'notes']), validate, async (req, res, next) => {
  let transaction;
  try {
    transaction = await sequelize.transaction();

    // Fix L6: use a locked transaction for the idempotency check to prevent two
    // concurrent offline syncs with the same clientOperationId from creating duplicates.
    if (req.body.clientOperationId) {
      const prior = await WaterPointInspection.findOne({
        where: { clientOperationId: req.body.clientOperationId },
        transaction,
        lock: transaction.LOCK.UPDATE
      });
      if (prior) {
        await transaction.rollback();
        const point = await WaterPoint.findByPk(req.body.waterPointId);
        if (point && Number(prior.waterPointId) !== Number(point.id)) {
          return res.status(409).json({ error: 'This offline operation ID belongs to another water point.' });
        }
        return res.status(200).json({ inspection: prior, replayed: true });
      }
    }

    const point = await WaterPoint.findByPk(req.body.waterPointId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!point) { await transaction.rollback(); return res.status(404).json({ error: 'Water point not found.' }); }
    if (req.user.role !== 'ADMIN' && Number(point.communityId) !== Number(req.user.communityId)) {
      await transaction.rollback();
      return res.status(403).json({ error: 'You can only inspect water points in your community.' });
    }

    const inspectedAt = req.body.inspectedAt ? new Date(req.body.inspectedAt) : new Date();
    const followUpDueAt = req.body.followUpDueAt ? new Date(req.body.followUpDueAt) : null;
    if (inspectedAt > new Date(Date.now() + 5 * 60 * 1000)) {
      await transaction.rollback();
      return res.status(400).json({ error: 'Inspection date cannot be in the future.' });
    }
    if (followUpDueAt && followUpDueAt < inspectedAt) {
      await transaction.rollback();
      return res.status(400).json({ error: 'Follow-up due date must be on or after the inspection date.' });
    }

    const inspection = await WaterPointInspection.create({
      waterPointId: point.id,
      communityId: point.communityId,
      inspectorId: req.user.id,
      clientOperationId: req.body.clientOperationId || null,
      inspectedAt,
      followUpDueAt,
      overallCondition: req.body.overallCondition,
      functionality: req.body.functionality,
      cleanliness: req.body.cleanliness,
      accessibility: req.body.accessibility,
      sanitation: req.body.sanitation,
      notes: req.body.notes || null
    }, { transaction });

    await audit(req, 'WATER_POINT_INSPECTED', 'WaterPointInspection', inspection.id, {
      waterPointId: point.id,
      overallCondition: inspection.overallCondition,
      functionality: inspection.functionality
    }, { transaction });

    await transaction.commit();

    // Notify committee members after commit (outside the transaction).
    if (inspection.overallCondition === 'POOR' || inspection.functionality === 'NON_FUNCTIONAL') {
      const committees = await User.findAll({
        where: { communityId: point.communityId, role: 'COMMITTEE', active: true, approvalStatus: 'APPROVED' },
        attributes: ['id']
      });
      for (const member of committees) {
        await notifyUser(
          member.id,
          'Water point inspection needs follow-up',
          `${point.name} was marked ${inspection.overallCondition.toLowerCase()} with ${inspection.functionality.toLowerCase().replace('_', ' ')} functionality. Review the inspection and schedule follow-up.`,
          `/water-points`
        );
      }
    }

    res.status(201).json({ inspection });
  } catch (e) {
    if (transaction && !transaction.finished) await transaction.rollback();
    next(e);
  }
});

module.exports = router;
