const router = require('express').Router();
const { Op } = require('sequelize');
const { body, query, param } = require('express-validator');
const { DistributionSchedule, DistributionRecord, WaterPoint, Community, User, sequelize } = require('../models');
const { authenticate, allow, recordDenied } = require('../middleware/auth');
const { communityScope } = require('../middleware/scope');
const validate = require('../middleware/validate');
const audit = require('../utils/audit');
const notifyUser = require('../utils/notify');
const { allowOnly } = require('../middleware/requestShape');
const include = [{ model: WaterPoint, as: 'waterPoint', attributes: ['id', 'name', 'location'] }, { model: Community, as: 'community', attributes: ['id', 'name'] }, { model: User, as: 'createdBy', attributes: ['id', 'fullName'] }];

async function findSchedule(req, res) {
  const schedule = await DistributionSchedule.findByPk(req.params.id, { include });
  if (!schedule) { res.status(404).json({ error: 'Schedule not found.' }); return null; }
  if (req.user.role !== 'ADMIN' && schedule.communityId !== req.user.communityId) { recordDenied(req,'COMMUNITY_SCOPE_DENIED'); res.status(403).json({ error: 'You can only access schedules in your community.' }); return null; }
  return schedule;
}
async function findConflict(point, startsAt, endsAt, groupName, communityId, excludeId, transaction) {
  const where = { status: { [Op.notIn]: ['CANCELLED', 'COMPLETED'] }, startsAt: { [Op.lt]: endsAt }, endsAt: { [Op.gt]: startsAt } };
  if (excludeId) where.id = { [Op.ne]: excludeId };
  const pointConflict = await DistributionSchedule.findOne({ where: { ...where, waterPointId: point.id }, transaction });
  if (pointConflict) return 'This water point already has an overlapping distribution schedule.';
  const groupConflict = await DistributionSchedule.findOne({ where: { ...where, communityId, groupName }, transaction });
  if (groupConflict) return 'This community group already has an overlapping distribution schedule.';
  return null;
}
async function notifyCommunity(communityId,title,body,link='/schedule') { const members=await User.findAll({where:{communityId,active:true,approvalStatus:'APPROVED'},attributes:['id']}); for(const member of members) await notifyUser(member.id,title,body,link); }

router.get('/', authenticate, communityScope, [query('limit').optional().isInt({min:1,max:200}),query('offset').optional().isInt({min:0,max:100000})], allowOnly('query',['limit','offset']), validate, async (req, res, next) => {
  try { const where = req.user.role === 'ADMIN' ? {} : { communityId: req.communityId }; const limit=Number(req.query.limit||100),offset=Number(req.query.offset||0); const {rows:schedules,count}=await DistributionSchedule.findAndCountAll({ where, include, order: [['startsAt', 'ASC']],limit,offset }); res.json({ schedules,pagination:{limit,offset,total:count} }); }
  catch (err) { next(err); }
});
router.get('/report', authenticate, communityScope, allowOnly('query',[]), async(req,res,next)=>{try{const where=req.user.role==='ADMIN'?{}:{communityId:req.communityId};const schedules=await DistributionSchedule.findAll({where,include:[{model:WaterPoint,as:'waterPoint',attributes:['name']},{model:DistributionRecord,as:'records',attributes:['distributedLitres','householdCount']},{model:Community,as:'community',attributes:['name']}],order:[['startsAt','DESC']]});const rows=schedules.map(s=>{const actualHouseholds=s.records.reduce((n,r)=>n+Number(r.householdCount||0),0);return{id:s.id,community:s.community?.name,groupName:s.groupName,waterPoint:s.waterPoint?.name,startsAt:s.startsAt,status:s.status,plannedHouseholds:s.householdCount,actualHouseholds,distributedLitres:s.records.reduce((n,r)=>n+Number(r.distributedLitres||0),0),completionPercentage:s.householdCount?Math.round(actualHouseholds/s.householdCount*100):null}});res.json({report:rows})}catch(e){next(e)}});
router.get('/stats', authenticate, communityScope, allowOnly('query',[]), async (req, res, next) => {
  try {
    const where = req.user.role === 'ADMIN' ? {} : { communityId: req.communityId };
    const schedules = await DistributionSchedule.findAll({ where, include: [{ model: DistributionRecord, as: 'records', attributes: ['distributedLitres', 'householdCount'] }] });
    const stats = schedules.reduce((a, s) => { a.plannedHouseholds += Number(s.householdCount || 0); a.actualHouseholds += s.records.reduce((n, r) => n + Number(r.householdCount || 0), 0); a.distributedLitres += s.records.reduce((n, r) => n + Number(r.distributedLitres || 0), 0); a.completedSchedules += s.status === 'COMPLETED' ? 1 : 0; a.schedules += 1; return a; }, { schedules: 0, completedSchedules: 0, plannedHouseholds: 0, actualHouseholds: 0, distributedLitres: 0 });
    stats.completionPercentage = stats.plannedHouseholds ? Math.min(100, Math.round(stats.actualHouseholds / stats.plannedHouseholds * 100)) : null;
    res.json({ stats });
  } catch (err) { next(err); }
});
router.get('/:id/records', authenticate, communityScope, [param('id').isInt({min:1})], allowOnly('query',[]), validate, async (req, res, next) => {
  try {
    const schedule = await findSchedule(req, res); if (!schedule) return;
    const records = await DistributionRecord.findAll({ where: { scheduleId: schedule.id }, include: [{ model: User, as: 'responsibleOperator', attributes: ['id', 'fullName'] }], order: [['recordedAt', 'ASC']] });
    const actualHouseholds = records.reduce((n, r) => n + Number(r.householdCount || 0), 0);
    const distributedLitres = records.reduce((n, r) => n + Number(r.distributedLitres || 0), 0);
    res.json({ schedule: { id: schedule.id, plannedHouseholds: schedule.householdCount, status: schedule.status, startsAt: schedule.startsAt, endsAt: schedule.endsAt, startedAt: schedule.startedAt, completedAt: schedule.completedAt, plannedDurationMinutes: Math.round((new Date(schedule.endsAt) - new Date(schedule.startsAt)) / 60000) }, records, summary: { plannedHouseholds: schedule.householdCount, actualHouseholds, distributedLitres, completionPercentage: schedule.householdCount ? Math.min(100, Math.round(actualHouseholds / schedule.householdCount * 100)) : null, distributionMinutes: schedule.startedAt && schedule.completedAt ? Math.max(0, Math.round((new Date(schedule.completedAt) - new Date(schedule.startedAt)) / 60000)) : null, responsibleOperator: records.at(-1)?.responsibleOperator || null } });
  } catch (err) { next(err); }
});

router.post('/', authenticate, allow('ADMIN','COMMITTEE'), [body('waterPointId').isInt({ min: 1 }), body('startsAt').isISO8601(), body('endsAt').isISO8601(), body('groupName').trim().isLength({ min: 1, max: 160 }), body('householdCount').optional({ nullable: true }).isInt({ min: 1 })], allowOnly('body',['waterPointId','startsAt','endsAt','groupName','householdCount']), validate, async (req, res, next) => {
  let transaction;
  try {
    transaction = await sequelize.transaction();
    const point = await WaterPoint.findByPk(req.body.waterPointId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!point) { await transaction.rollback(); return res.status(400).json({ error: 'Water point not found.' }); }
    if (req.user.role !== 'ADMIN' && Number(point.communityId) !== Number(req.user.communityId)) { recordDenied(req,'COMMUNITY_SCOPE_DENIED'); await transaction.rollback(); return res.status(403).json({ error: 'You can only schedule your community water points.' }); }
    if (point.status !== 'OPERATIONAL') { await transaction.rollback(); return res.status(400).json({ error: 'Schedules require an operational water point.' }); }
    await Community.findByPk(point.communityId, { transaction, lock: transaction.LOCK.UPDATE });
    const startsAt = new Date(req.body.startsAt), endsAt = new Date(req.body.endsAt);
    if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) || endsAt <= startsAt) { await transaction.rollback(); return res.status(400).json({ error: 'End time must be after start time.' }); }
    const households = req.body.householdCount == null ? null : Number(req.body.householdCount);
    if (point.householdCapacity && households != null && households > point.householdCapacity) { await transaction.rollback(); return res.status(400).json({ error: `Household count exceeds this water point capacity (${point.householdCapacity}).` }); }
    const conflict = await findConflict(point, startsAt, endsAt, req.body.groupName, point.communityId, null, transaction);
    if (conflict) { await transaction.rollback(); return res.status(409).json({ error: conflict }); }
    const schedule = await DistributionSchedule.create({ waterPointId: point.id, startsAt, endsAt, groupName: req.body.groupName.trim(), householdCount: households, communityId: point.communityId, createdById: req.user.id }, { transaction });
    await audit(req, 'CREATE', 'DistributionSchedule', schedule.id, undefined, { transaction });
    await transaction.commit();
    await notifyCommunity(schedule.communityId,'Distribution schedule added',`${schedule.groupName} is scheduled for ${schedule.startsAt.toLocaleString()}.`);
    res.status(201).json({ schedule });
  } catch (err) { if (transaction && !transaction.finished) await transaction.rollback(); next(err); }
});

router.post('/:id/start', authenticate, allow('ADMIN','COMMITTEE'), [param('id').isInt({min:1})], allowOnly('body',[]), validate, async (req, res, next) => {
  let transaction;
  try {
    transaction = await sequelize.transaction();
    const schedule = await DistributionSchedule.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!schedule) { await transaction.rollback(); return res.status(404).json({ error: 'Schedule not found.' }); }
    if (req.user.role !== 'ADMIN' && Number(schedule.communityId) !== Number(req.user.communityId)) { recordDenied(req,'COMMUNITY_SCOPE_DENIED'); await transaction.rollback(); return res.status(403).json({ error: 'You can only access schedules in your community.' }); }
    if (schedule.status !== 'SCHEDULED') { await transaction.rollback(); return res.status(409).json({ error: 'Only scheduled distributions can be started.' }); }
    const point = await WaterPoint.findByPk(schedule.waterPointId, { transaction });
    if (!point || point.status !== 'OPERATIONAL') { await transaction.rollback(); return res.status(409).json({ error: 'The water point must be operational before distribution starts.' }); }
    await schedule.update({ status: 'IN_PROGRESS', startedAt: new Date() }, { transaction });
    await audit(req, 'START', 'DistributionSchedule', schedule.id, undefined, { transaction });
    await transaction.commit();
    res.json({ schedule });
  } catch (err) { if (transaction && !transaction.finished) await transaction.rollback(); next(err); }
});
router.post('/:id/records', authenticate, allow('ADMIN','COMMITTEE'), [param('id').isInt({min:1}),body('distributedLitres').isFloat({ min: 0.01 }), body('householdCount').isInt({ min: 1 }),body('idempotencyKey').optional().isString().isLength({min:8,max:100}), body('notes').optional({ nullable: true }).isString().isLength({ max: 5000 })], allowOnly('body',['distributedLitres','householdCount','notes','idempotencyKey']), validate, async (req, res, next) => {
  let transaction;
  try {
    transaction = await sequelize.transaction();
    const schedule = await DistributionSchedule.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!schedule) { await transaction.rollback(); return res.status(404).json({ error: 'Schedule not found.' }); }
    if (req.user.role !== 'ADMIN' && Number(schedule.communityId) !== Number(req.user.communityId)) { recordDenied(req,'COMMUNITY_SCOPE_DENIED'); await transaction.rollback(); return res.status(403).json({ error: 'You can only access schedules in your community.' }); }
    if(req.body.idempotencyKey){const priorRecord=await DistributionRecord.findOne({where:{idempotencyKey:req.body.idempotencyKey},transaction});if(priorRecord){await transaction.rollback();if(Number(priorRecord.scheduleId)!==Number(schedule.id))return res.status(409).json({error:'This idempotency key was already used for another schedule.'});return res.status(200).json({record:priorRecord,replayed:true});}}
    if (schedule.status !== 'IN_PROGRESS') { await transaction.rollback(); return res.status(409).json({ error: 'Records can only be added while a distribution is in progress.' }); }
    const point = await WaterPoint.findByPk(schedule.waterPointId, { transaction });
    const prior = await DistributionRecord.sum('householdCount', { where: { scheduleId: schedule.id }, transaction }) || 0;
    const households = Number(req.body.householdCount);
    if (schedule.householdCount != null && prior + households > schedule.householdCount) { await transaction.rollback(); return res.status(400).json({ error: 'Actual households served cannot exceed the planned household count.' }); }
    if (point?.householdCapacity && prior + households > point.householdCapacity) { await transaction.rollback(); return res.status(400).json({ error: `Households served cannot exceed water point capacity (${point.householdCapacity}).` }); }
    const record = await DistributionRecord.create({ scheduleId: schedule.id, distributedLitres: Number(req.body.distributedLitres), householdCount: households,idempotencyKey:req.body.idempotencyKey||null, notes: req.body.notes || null, responsibleOperatorId: req.user.id, recordedAt: new Date() }, { transaction });
    await audit(req, 'RECORD_DISTRIBUTION', 'DistributionRecord', record.id, undefined, { transaction });
    await transaction.commit();
    res.status(201).json({ record });
  } catch (err) { if (transaction && !transaction.finished) await transaction.rollback(); next(err); }
});
router.post('/:id/complete', authenticate, allow('ADMIN','COMMITTEE'), [param('id').isInt({min:1})], allowOnly('body',[]), validate, async (req, res, next) => {
  let transaction;
  try {
    transaction = await sequelize.transaction();
    const schedule = await DistributionSchedule.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!schedule) { await transaction.rollback(); return res.status(404).json({ error: 'Schedule not found.' }); }
    if (req.user.role !== 'ADMIN' && Number(schedule.communityId) !== Number(req.user.communityId)) { recordDenied(req,'COMMUNITY_SCOPE_DENIED'); await transaction.rollback(); return res.status(403).json({ error: 'You can only access schedules in your community.' }); }
    if (schedule.status !== 'IN_PROGRESS') { await transaction.rollback(); return res.status(409).json({ error: 'Only an in-progress distribution can be completed.' }); }
    const count = await DistributionRecord.count({ where: { scheduleId: schedule.id }, transaction });
    if (!count) { await transaction.rollback(); return res.status(400).json({ error: 'Record litres and households served before completing distribution.' }); }
    await schedule.update({ status: 'COMPLETED', completedAt: new Date() }, { transaction });
    await audit(req, 'COMPLETE', 'DistributionSchedule', schedule.id, undefined, { transaction });
    await transaction.commit();
    res.json({ schedule });
  } catch (err) { if (transaction && !transaction.finished) await transaction.rollback(); next(err); }
});
router.patch('/:id', authenticate, allow('ADMIN','COMMITTEE'), [param('id').isInt({min:1}),body('waterPointId').optional().isInt({ min: 1 }), body('startsAt').optional().isISO8601(), body('endsAt').optional().isISO8601(), body('groupName').optional().trim().isLength({ min: 1, max: 160 }), body('householdCount').optional({ nullable: true }).isInt({ min: 1 }), body('status').optional().isIn(['CANCELLED']), body('cancellationReason').if(body('status').equals('CANCELLED')).trim().isLength({min:3,max:1000})], allowOnly('body',['waterPointId','startsAt','endsAt','groupName','householdCount','status','cancellationReason']), validate, async (req,res,next)=>{
  let transaction;
  try {
    transaction = await sequelize.transaction();
    const schedule = await DistributionSchedule.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!schedule) { await transaction.rollback(); return res.status(404).json({ error: 'Schedule not found.' }); }
    if (req.user.role !== 'ADMIN' && Number(schedule.communityId) !== Number(req.user.communityId)) { recordDenied(req,'COMMUNITY_SCOPE_DENIED'); await transaction.rollback(); return res.status(403).json({ error: 'You can only edit your community schedules.' }); }
    if (schedule.status !== 'SCHEDULED') { await transaction.rollback(); return res.status(409).json({ error: 'Only scheduled distributions may be edited; use the distribution workflow for status changes.' }); }
    const changes = Object.fromEntries(Object.entries(req.body).filter(([key]) => ['startsAt','endsAt','groupName','householdCount','waterPointId'].includes(key)));
    const previousStatus = schedule.status;
    const point = await WaterPoint.findByPk(changes.waterPointId || schedule.waterPointId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!point || Number(point.communityId) !== Number(schedule.communityId)) { await transaction.rollback(); return res.status(400).json({ error: 'The selected water point must belong to this schedule community.' }); }
    await Community.findByPk(schedule.communityId, { transaction, lock: transaction.LOCK.UPDATE });
    if (point.status !== 'OPERATIONAL') { await transaction.rollback(); return res.status(400).json({ error: 'Schedules require an operational water point.' }); }
    const startsAt = new Date(changes.startsAt || schedule.startsAt), endsAt = new Date(changes.endsAt || schedule.endsAt);
    if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) || endsAt <= startsAt) { await transaction.rollback(); return res.status(400).json({ error: 'End time must be after start time.' }); }
    const households = changes.householdCount === undefined ? schedule.householdCount : changes.householdCount;
    if (point.householdCapacity && households != null && households > point.householdCapacity) { await transaction.rollback(); return res.status(400).json({ error: `Household count exceeds this water point capacity (${point.householdCapacity}).` }); }
    if (req.body.status === 'CANCELLED') {
      if (schedule.status !== 'SCHEDULED') { await transaction.rollback(); return res.status(409).json({error:'Only a scheduled distribution may be cancelled.'}); }
      changes.status = 'CANCELLED';
      changes.cancellationReason = req.body.cancellationReason;
      changes.cancelledAt = new Date();
      changes.cancelledById = req.user.id;
    }
    const conflict = req.body.status === 'CANCELLED' ? null : await findConflict(point, startsAt, endsAt, changes.groupName || schedule.groupName, schedule.communityId, schedule.id, transaction);
    if (conflict) { await transaction.rollback(); return res.status(409).json({ error: conflict }); }
    await schedule.update({ ...changes, startsAt, endsAt }, { transaction });
    await audit(req,changes.status==='CANCELLED'?'CANCEL':'UPDATE','DistributionSchedule',schedule.id,{fromStatus:previousStatus,toStatus:schedule.status,cancellationReason:schedule.cancellationReason,groupName:schedule.groupName},{transaction});
    await transaction.commit();
    await notifyCommunity(schedule.communityId,changes.status==='CANCELLED'?'Distribution schedule cancelled':'Distribution schedule changed',changes.status==='CANCELLED'?`${schedule.groupName} distribution was cancelled.`:`${schedule.groupName} distribution details have changed.`);
    res.json({schedule});
  } catch(e) { if (transaction && !transaction.finished) await transaction.rollback(); next(e); }
});
module.exports = router;
