const router = require('express').Router();
const { body, query, param } = require('express-validator');
const { Op } = require('sequelize');
const { sequelize, LabReport, WaterPoint, Community, User } = require('../models');
const { authenticate, allow, recordDenied } = require('../middleware/auth');
const { communityScope } = require('../middleware/scope');
const validate = require('../middleware/validate');
const audit = require('../utils/audit');
const notifyUser = require('../utils/notify');
const { allowOnly } = require('../middleware/requestShape');

function validParamMap(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) return false;
  const entries = Object.entries(value);
  return entries.length > 0 && entries.length <= 40 && entries.every(([k, v]) => k.trim().length > 0 && k.length <= 80 && (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean'));
}

router.get('/', authenticate, communityScope, [query('waterPointId').optional().isInt({ min: 1 }), query('verificationStatus').optional().isIn(['PENDING', 'VERIFIED', 'REJECTED']), query('limit').optional().isInt({ min: 1, max: 200 }), query('offset').optional().isInt({ min: 0, max: 100000 })], allowOnly('query', ['waterPointId', 'verificationStatus', 'limit', 'offset']), validate, async (req, res, next) => {
  try {
    const where = req.user.role === 'ADMIN' ? {} : { communityId: req.communityId };
    if (req.query.waterPointId) where.waterPointId = Number(req.query.waterPointId);
    if (req.query.verificationStatus) where.verificationStatus = req.query.verificationStatus;
    const limit = Number(req.query.limit || 100), offset = Number(req.query.offset || 0);
    const { rows: reports, count } = await LabReport.findAndCountAll({ where, include: [{ model: WaterPoint, as: 'waterPoint', attributes: ['id', 'name'] }, { model: User, as: 'verifiedBy', attributes: ['id', 'fullName'] }, { model: User, as: 'recordedBy', attributes: ['id', 'fullName'] }], order: [['createdAt', 'DESC']], limit, offset });
    res.json({ reports, pagination: { limit, offset, total: count } });
  } catch (err) { next(err); }
});

// Record a laboratory result. The system records results supplied by qualified
// personnel and does NOT independently certify water safety. Clearing a DO NOT
// USE restriction still requires the separate qualified-reviewer workflow.
router.post('/', authenticate, allow('ADMIN', 'COMMITTEE'), [
  body('waterPointId').isInt({ min: 1 }), body('sampleId').trim().isLength({ min: 3, max: 64 }),
  body('labName').trim().isLength({ min: 2, max: 160 }), body('labAccreditation').optional({ nullable: true }).isString().isLength({ max: 160 }),
  body('collectedAt').isISO8601(), body('collectedLocation').optional({ nullable: true }).isString().isLength({ max: 255 }),
  body('equipment').optional({ nullable: true }).isString().isLength({ max: 200 }), body('method').optional({ nullable: true }).isString().isLength({ max: 200 }),
  body('parameters').custom(validParamMap), body('results').custom(validParamMap),
  body('assessment').isIn(['SAFE', 'UNSAFE', 'INCONCLUSIVE']), body('assessorQualification').trim().isLength({ min: 3, max: 200 }),
  body('attachmentUrl').optional({ nullable: true }).isURL({ require_protocol: true }), body('followUpDueAt').optional({ nullable: true }).isISO8601(),
  body('notes').optional({ nullable: true }).isString().isLength({ max: 5000 })
], allowOnly('body', ['waterPointId', 'sampleId', 'labName', 'labAccreditation', 'collectedAt', 'collectedLocation', 'equipment', 'method', 'parameters', 'results', 'assessment', 'assessorQualification', 'attachmentUrl', 'followUpDueAt', 'notes']), validate, async (req, res, next) => {
  const transaction = await sequelize.transaction();
  try {
    const point = await WaterPoint.findByPk(req.body.waterPointId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!point) { await transaction.rollback(); return res.status(404).json({ error: 'Water point not found.' }); }
    if (req.user.role !== 'ADMIN' && Number(point.communityId) !== Number(req.user.communityId)) { recordDenied(req, 'COMMUNITY_SCOPE_DENIED'); await transaction.rollback(); return res.status(403).json({ error: 'You can only record lab reports for your community.' }); }
    const collectedAt = new Date(req.body.collectedAt);
    if (collectedAt > new Date(Date.now() + 5 * 60 * 1000)) { await transaction.rollback(); return res.status(400).json({ error: 'Collection time cannot be in the future.' }); }
    const dup = await LabReport.findOne({ where: { sampleId: req.body.sampleId }, transaction });
    if (dup) { await transaction.rollback(); return res.status(409).json({ error: 'A lab report with this sample ID already exists.' }); }
    const report = await LabReport.create({ waterPointId: point.id, communityId: point.communityId, sampleId: req.body.sampleId.trim(), labName: req.body.labName.trim(), labAccreditation: req.body.labAccreditation || null, collectedAt, collectedLocation: req.body.collectedLocation || null, equipment: req.body.equipment || null, method: req.body.method || null, parameters: req.body.parameters, results: req.body.results, assessment: req.body.assessment, assessorQualification: req.body.assessorQualification.trim(), verificationStatus: 'PENDING', attachmentUrl: req.body.attachmentUrl || null, followUpDueAt: req.body.followUpDueAt ? new Date(req.body.followUpDueAt) : null, recordedById: req.user.id, notes: req.body.notes || null }, { transaction });
    await audit(req, 'LAB_REPORT_RECORDED', 'LabReport', report.id, { sampleId: report.sampleId, assessment: report.assessment, waterPointId: point.id }, { transaction });
    await transaction.commit();
    res.status(201).json({ report, note: 'Recorded as supplied by qualified personnel. This does not certify water safety; independent review is still required.' });
  } catch (err) { if (!transaction.finished) await transaction.rollback(); next(err); }
});

// Review/verify a lab report (independent qualified reviewer).
router.post('/:id/review', authenticate, allow('ADMIN', 'COMMITTEE'), [param('id').isInt({ min: 1 }), body('decision').isIn(['VERIFY', 'REJECT']), body('reviewerQualification').trim().isLength({ min: 3, max: 200 }), body('verificationNotes').trim().isLength({ min: 10, max: 5000 })], allowOnly('body', ['decision', 'reviewerQualification', 'verificationNotes']), validate, async (req, res, next) => {
  const transaction = await sequelize.transaction();
  try {
    const report = await LabReport.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!report) { await transaction.rollback(); return res.status(404).json({ error: 'Lab report not found.' }); }
    if (req.user.role !== 'ADMIN' && Number(report.communityId) !== Number(req.user.communityId)) { recordDenied(req, 'COMMUNITY_SCOPE_DENIED'); await transaction.rollback(); return res.status(403).json({ error: 'You can only review your community lab reports.' }); }
    if (report.verificationStatus !== 'PENDING') { await transaction.rollback(); return res.status(409).json({ error: 'This report has already been reviewed.' }); }
    if (Number(report.recordedById) === Number(req.user.id)) { await transaction.rollback(); return res.status(400).json({ error: 'A different qualified reviewer must review this report.' }); }
    await report.update({ verificationStatus: req.body.decision === 'VERIFY' ? 'VERIFIED' : 'REJECTED', reviewerQualification: req.body.reviewerQualification.trim(), verifiedById: req.user.id, verifiedAt: new Date(), verificationNotes: req.body.verificationNotes.trim() }, { transaction });
    await audit(req, 'LAB_REPORT_REVIEWED', 'LabReport', report.id, { decision: req.body.decision, assessment: report.assessment }, { transaction });
    await transaction.commit();
    res.json({ report, note: 'Review recorded. Water safety status is not changed by this review; use the water-quality verification workflow to clear restrictions.' });
  } catch (err) { if (!transaction.finished) await transaction.rollback(); next(err); }
});

// Follow-up testing reminders (due reports).
router.get('/follow-ups', authenticate, communityScope, allowOnly('query', []), async (req, res, next) => {
  try {
    const where = { followUpDueAt: { [Op.lte]: new Date() }, verificationStatus: { [Op.ne]: 'REJECTED' } };
    if (req.user.role !== 'ADMIN') where.communityId = req.communityId;
    const reports = await LabReport.findAll({ where, include: [{ model: WaterPoint, as: 'waterPoint', attributes: ['id', 'name'] }], order: [['followUpDueAt', 'ASC']] });
    res.json({ followUps: reports });
  } catch (err) { next(err); }
});

// Escalate to responsible public-health authorities.
router.post('/:id/escalate', authenticate, allow('ADMIN'), [param('id').isInt({ min: 1 }), body('escalatedTo').trim().isLength({ min: 2, max: 200 }), body('notes').optional({ nullable: true }).isString().isLength({ max: 2000 })], allowOnly('body', ['escalatedTo', 'notes']), validate, async (req, res, next) => {
  try {
    const report = await LabReport.findByPk(req.params.id);
    if (!report) return res.status(404).json({ error: 'Lab report not found.' });
    if (report.escalatedAt) return res.status(409).json({ error: 'This report has already been escalated.' });
    await report.update({ escalatedAt: new Date(), escalatedTo: req.body.escalatedTo.trim() });
    await audit(req, 'LAB_REPORT_ESCALATED', 'LabReport', report.id, { escalatedTo: report.escalatedTo, notes: req.body.notes || null });
    const members = await User.findAll({ where: { communityId: report.communityId, active: true, approvalStatus: 'APPROVED' }, attributes: ['id'] });
    for (const m of members) await notifyUser(m.id, 'Water quality escalated', `Lab report ${report.sampleId} was escalated to ${report.escalatedTo}.`, `/water-points/${report.waterPointId}`);
    res.json({ report, message: `Escalated to ${report.escalatedTo}.` });
  } catch (err) { next(err); }
});

module.exports = router;