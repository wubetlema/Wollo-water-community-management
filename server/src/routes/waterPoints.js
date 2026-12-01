const router = require('express').Router();
const { body, query, param } = require('express-validator');
const { Op } = require('sequelize');
const { sequelize, WaterPoint, WaterLevelMeasurement, WaterQualityInspection, MaintenanceRequest, MaintenanceRecord, AuditLog, Community, User } = require('../models');
const { authenticate, allow, recordDenied } = require('../middleware/auth');
const { communityScope, checkCommunity } = require('../middleware/scope');
const validate = require('../middleware/validate');
const audit = require('../utils/audit');
const notifyUser = require('../utils/notify');
const { allowOnly } = require('../middleware/requestShape');
const include = [{ model: Community, as: 'community', attributes: ['id', 'name'] }, { model: User, as: 'createdBy', attributes: ['id', 'fullName'] }];

async function generateReferenceNumber(communityId, transaction) {
  const prefix = `WP-${String(communityId).padStart(3, '0')}-`;
  const last = await WaterPoint.findOne({ where: { referenceNumber: { [Op.like]: `${prefix}%` } }, order: [['referenceNumber', 'DESC']], transaction });
  const seq = last ? Number(String(last.referenceNumber).slice(prefix.length)) + 1 : 1;
  return `${prefix}${String(seq).padStart(5, '0')}`;
}

router.get('/map', authenticate, communityScope, [query('status').optional().isIn(['OPERATIONAL','MAINTENANCE','INACTIVE','PERMANENTLY_CLOSED']),query('woreda').optional().isString().isLength({max:120}),query('kebele').optional().isString().isLength({max:120})], allowOnly('query',['status','woreda','kebele']), validate, async(req,res,next)=>{
  try{
    const where=req.user.role==='ADMIN'?{}:{communityId:req.communityId};
    if(req.query.status)where.status=req.query.status;
    const communityWhere={};if(req.query.woreda)communityWhere.woreda=req.query.woreda;if(req.query.kebele)communityWhere.kebele=req.query.kebele;
    const points=await WaterPoint.findAll({where,include:[{model:Community,as:'community',attributes:['id','name','woreda','kebele'],where:Object.keys(communityWhere).length?communityWhere:undefined},{model:WaterQualityInspection,as:'qualityInspections',attributes:['assessment','verificationStatus','testDate'],separate:true,limit:1,order:[['testDate','DESC']]}],order:[['name','ASC']]});
    const ids=points.map(point=>point.id);
    const measurements=ids.length?await WaterLevelMeasurement.findAll({attributes:['waterPointId'],where:{waterPointId:{[Op.in]:ids}},group:['waterPointId'],raw:true}):[];
    const measuredIds=new Set(measurements.map(item=>Number(item.waterPointId)));
    res.json({waterPoints:points.map(point=>({id:point.id,name:point.name,type:point.type,latitude:point.latitude,longitude:point.longitude,status:point.status,waterSafetyStatus:point.waterSafetyStatus,waterSafetyReason:point.waterSafetyReason,waterLevelPercent:measuredIds.has(Number(point.id))?point.waterLevelPercent:null,lowWaterThresholdPercent:point.lowWaterThresholdPercent,lowWater:measuredIds.has(Number(point.id))&&point.waterLevelPercent!==null&&Number(point.waterLevelPercent)<=Number(point.lowWaterThresholdPercent),latestWaterQuality:point.qualityInspections?.[0]?.assessment||null,latestWaterQualityVerification:point.qualityInspections?.[0]?.verificationStatus||null,lastTestedAt:point.qualityInspections?.[0]?.testDate||null,community:point.community}))});
  }catch(error){next(error);}
});

router.get('/', authenticate, communityScope, [query('status').optional().isIn(['OPERATIONAL','MAINTENANCE','INACTIVE','PERMANENTLY_CLOSED']),query('limit').optional().isInt({min:1,max:200}),query('offset').optional().isInt({min:0,max:100000})], allowOnly('query',['status','limit','offset']), validate, async (req, res, next) => {
  try { const where = req.user.role === 'ADMIN' ? {} : { communityId: req.communityId }; if (req.query.status) where.status = req.query.status; const limit=Number(req.query.limit||100),offset=Number(req.query.offset||0);const {rows:waterPoints,count}=await WaterPoint.findAndCountAll({ where, include, order: [['name', 'ASC']],limit,offset });res.json({ waterPoints,pagination:{limit,offset,total:count} }); }
  catch (err) { next(err); }
});
router.get('/monitoring-report', authenticate, communityScope, allowOnly('query',[]), async (req, res, next) => {
  try {
    const where = req.user.role === 'ADMIN' ? {} : { communityId: req.communityId };
    const points = await WaterPoint.findAll({ where, include: [{ model: Community, as: 'community', attributes: ['id', 'name'] }], order: [['name', 'ASC']] });
    const measurements = await WaterLevelMeasurement.findAll({ attributes: ['waterPointId'], where: { waterPointId: points.map(p => p.id) }, group: ['waterPointId'], raw: true });
    const measuredIds = new Set(measurements.map(m => Number(m.waterPointId)));
    const lowWaterPoints = points.filter(p => measuredIds.has(Number(p.id)) && p.waterLevelPercent != null && p.waterLevelPercent <= p.lowWaterThresholdPercent).map(p => ({ id: p.id, name: p.name, community: p.community?.name, waterLevelPercent: p.waterLevelPercent, thresholdPercent: p.lowWaterThresholdPercent, lastInspectedAt: p.lastInspectedAt }));
    res.json({ report: { measuredPoints: measuredIds.size, lowWaterPoints, points: points.map(p => { const measured = measuredIds.has(Number(p.id)); return { id: p.id, name: p.name, community: p.community?.name, waterLevelPercent: measured ? p.waterLevelPercent : null, legacyWaterLevelPercent: measured ? null : p.waterLevelPercent, thresholdPercent: p.lowWaterThresholdPercent, lowWater: measured && p.waterLevelPercent != null && p.waterLevelPercent <= p.lowWaterThresholdPercent, lastInspectedAt: measured ? p.lastInspectedAt : null }; }) } });
  } catch (err) { next(err); }
});
router.get('/:id/measurements', authenticate, communityScope, [param('id').isInt({min:1})], allowOnly('query',[]), validate, async (req, res, next) => {
  try {
    const point = await WaterPoint.findByPk(req.params.id);
    if (!point) return res.status(404).json({ error: 'Water point not found.' });
    if (req.user.role !== 'ADMIN' && Number(point.communityId) !== Number(req.communityId)) { recordDenied(req,'COMMUNITY_SCOPE_DENIED'); return res.status(403).json({ error: 'You can only view measurements in your community.' }); }
    const measurements = await WaterLevelMeasurement.findAll({ where: { waterPointId: point.id }, include: [{ model: User, as: 'recordedBy', attributes: ['id', 'fullName'] }], order: [['measuredAt', 'DESC']] });
    res.json({ waterPoint: point, measurements });
  } catch (err) { next(err); }
});
router.get('/:id/status-history', authenticate, communityScope, [param('id').isInt({min:1}),query('limit').optional().isInt({min:1,max:200}),query('offset').optional().isInt({min:0,max:100000})], allowOnly('query',['limit','offset']), validate, async(req,res,next)=>{
  try{const point=await WaterPoint.findByPk(req.params.id);if(!point)return res.status(404).json({error:'Water point not found.'});if(req.user.role!=='ADMIN'&&Number(point.communityId)!==Number(req.user.communityId))return res.status(403).json({error:'You can only view status history in your community.'});const limit=Number(req.query.limit||100),offset=Number(req.query.offset||0);const {rows:history,count}=await AuditLog.findAndCountAll({where:{entityType:'WaterPoint',entityId:point.id,action:{[Op.in]:['WATER_POINT_STATUS_CHANGED','CREATE']}},include:[{model:User,as:'user',attributes:['id','fullName','role']}],order:[['createdAt','DESC']],limit,offset});res.json({history,pagination:{limit,offset,total:count}})}catch(error){next(error)}
});
router.get('/:id/maintenance-history', authenticate, communityScope, [param('id').isInt({min:1}),query('limit').optional().isInt({min:1,max:200}),query('offset').optional().isInt({min:0,max:100000})], allowOnly('query',['limit','offset']), validate, async(req,res,next)=>{
  try{
    const point=await WaterPoint.findByPk(req.params.id);
    if(!point)return res.status(404).json({error:'Water point not found.'});
    if(req.user.role!=='ADMIN'&&Number(point.communityId)!==Number(req.user.communityId)){recordDenied(req,'COMMUNITY_SCOPE_DENIED');return res.status(403).json({error:'You can only view maintenance history in your community.'});}
    const limit=Number(req.query.limit||100),offset=Number(req.query.offset||0);
    const {rows:requests,count}=await MaintenanceRequest.findAndCountAll({where:{waterPointId:point.id},include:[{model:MaintenanceRecord,as:'records',include:[{model:User,as:'technician',attributes:['id','fullName']}]}],order:[['createdAt','DESC']],limit,offset});
    res.json({waterPoint:{id:point.id,name:point.name,status:point.status,communityId:point.communityId},requests,pagination:{limit,offset,total:count}});
  }catch(error){next(error);}
});
router.post('/:id/measurements', authenticate, allow('ADMIN', 'COMMITTEE'), [param('id').isInt({min:1}),body('waterLevelPercent').isInt({ min: 0, max: 100 }), body('measuredAt').optional().isISO8601(),body('clientOperationId').optional().isUUID(), body('notes').optional({ nullable: true }).isString().isLength({ max: 5000 })], allowOnly('body',['waterLevelPercent','measuredAt','notes','clientOperationId']), validate, async (req, res, next) => {
  let transaction, point, measurement;
  try {
    transaction=await sequelize.transaction();
    point = await WaterPoint.findByPk(req.params.id,{transaction,lock:transaction.LOCK.UPDATE});
    if (!point) {await transaction.rollback();return res.status(404).json({ error: 'Water point not found.' });}
    if (req.user.role !== 'ADMIN' && Number(point.communityId) !== Number(req.user.communityId)) {recordDenied(req,'COMMUNITY_SCOPE_DENIED');await transaction.rollback();return res.status(403).json({ error: 'You can only record measurements in your community.' });}
    if(req.body.clientOperationId){const prior=await WaterLevelMeasurement.findOne({where:{clientOperationId:req.body.clientOperationId},transaction});if(prior){await transaction.rollback();if(Number(prior.waterPointId)!==Number(point.id))return res.status(409).json({error:'This offline operation ID belongs to another water point.'});return res.status(200).json({measurement:prior,replayed:true});}}
    const measuredAt = req.body.measuredAt ? new Date(req.body.measuredAt) : new Date();
    if (measuredAt > new Date(Date.now() + 5 * 60 * 1000)) {await transaction.rollback();return res.status(400).json({ error: 'Measurement date cannot be in the future.' });}
    measurement = await WaterLevelMeasurement.create({ waterPointId: point.id, waterLevelPercent: Number(req.body.waterLevelPercent), measuredAt, notes: req.body.notes || null,clientOperationId:req.body.clientOperationId||null, recordedById: req.user.id },{transaction});
    if (!point.lastInspectedAt || measuredAt >= new Date(point.lastInspectedAt)) await point.update({ waterLevelPercent: measurement.waterLevelPercent, lastInspectedAt: measuredAt },{transaction});
    await audit(req, 'RECORD_WATER_LEVEL', 'WaterLevelMeasurement', measurement.id,undefined,{transaction});
    await transaction.commit();
    res.status(201).json({ measurement, lowWaterWarning: measurement.waterLevelPercent <= point.lowWaterThresholdPercent, thresholdPercent: point.lowWaterThresholdPercent });
  } catch (err) { if(transaction&&!transaction.finished)await transaction.rollback();next(err); }
});
router.post('/', authenticate, allow('ADMIN', 'COMMITTEE'), [body('name').trim().isLength({min:2,max:160}), body('type').isIn(['BOREHOLE','SPRING','HAND_PUMP','RESERVOIR','PUBLIC_TAP','OTHER']), body('location').trim().isLength({min:1,max:255}), body('communityId').optional().isInt({ min: 1 }), body('status').optional().isIn(['OPERATIONAL','MAINTENANCE','INACTIVE','PERMANENTLY_CLOSED']), body('statusReason').if(body('status').exists()).trim().isLength({min:3,max:1000}), body('notes').optional({nullable:true}).isString().isLength({max:5000}), body('manufacturer').optional({nullable:true}).isString().isLength({max:120}),body('modelName').optional({nullable:true}).isString().isLength({max:120}),body('serialNumber').optional({nullable:true}).isString().isLength({max:120}),body('installationDate').optional({nullable:true}).isISO8601(),body('warrantyExpiresAt').optional({nullable:true}).isISO8601(),body('maintenanceIntervalDays').optional({nullable:true}).isInt({min:1,max:3650}),body('nextMaintenanceAt').optional({nullable:true}).isISO8601(), body('lowWaterThresholdPercent').optional().isInt({ min: 0, max: 100 }), body('householdCapacity').optional({ nullable: true }).isInt({ min: 1 }), body('latitude').optional({ nullable: true }).isFloat({ min: -90, max: 90 }), body('longitude').optional({ nullable: true }).isFloat({ min: -180, max: 180 }), body('ownerName').optional({nullable:true}).isString().isLength({max:160}), body('responsibleOrganization').optional({nullable:true}).isString().isLength({max:160}), body('photos').optional().isArray({max:20}), body('photos.*').optional().isURL({require_protocol:true}), body('documents').optional().isArray({max:20}), body('documents.*.name').optional().isString().isLength({max:255}), body('documents.*.url').optional().isURL({require_protocol:true}), body('technicalSpecs').optional().custom(v=>v===undefined||(v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length<=40))], allowOnly('body',['name','type','location','latitude','longitude','communityId','status','statusReason','notes','manufacturer','modelName','serialNumber','installationDate','warrantyExpiresAt','maintenanceIntervalDays','nextMaintenanceAt','lowWaterThresholdPercent','householdCapacity','ownerName','responsibleOrganization','photos','documents','technicalSpecs']), validate, checkCommunity, async (req, res, next) => {
  let transaction;
  try {
    transaction=await sequelize.transaction();
    const communityId=req.user.role==='ADMIN'?req.body.communityId:req.user.communityId;
    if(!communityId){await transaction.rollback();return res.status(400).json({error:'communityId is required for an administrator.'});}
    if(req.body.serialNumber){const dup=await WaterPoint.findOne({where:{communityId,serialNumber:req.body.serialNumber},transaction});if(dup){await transaction.rollback();return res.status(409).json({error:'A water point with this serial number already exists in this community.'});}}
    if(req.body.latitude!=null&&req.body.longitude!=null){const near=await WaterPoint.findOne({where:{communityId,latitude:req.body.latitude,longitude:req.body.longitude},transaction});if(near){await transaction.rollback();return res.status(409).json({error:'A water point already exists at these GPS coordinates in this community.'});}}
    const referenceNumber=await generateReferenceNumber(communityId,transaction);
    const initialStatus=req.body.status||'OPERATIONAL';
    const point=await WaterPoint.create({name:req.body.name,type:req.body.type,location:req.body.location,latitude:req.body.latitude??null,longitude:req.body.longitude??null,manufacturer:req.body.manufacturer||null,modelName:req.body.modelName||null,serialNumber:req.body.serialNumber||null,installationDate:req.body.installationDate||null,warrantyExpiresAt:req.body.warrantyExpiresAt||null,maintenanceIntervalDays:req.body.maintenanceIntervalDays||null,nextMaintenanceAt:req.body.nextMaintenanceAt||null,status:initialStatus,statusReason:req.body.statusReason||'Initial registration',statusChangedAt:new Date(),statusChangedById:req.user.id,notes:req.body.notes||null,lowWaterThresholdPercent:req.body.lowWaterThresholdPercent,householdCapacity:req.body.householdCapacity,ownerName:req.body.ownerName||null,responsibleOrganization:req.body.responsibleOrganization||null,photos:req.body.photos||null,documents:req.body.documents||null,technicalSpecs:req.body.technicalSpecs||null,referenceNumber,communityId,createdById:req.user.id},{transaction});
    await audit(req,'CREATE','WaterPoint',point.id,{status:point.status,referenceNumber,statusReason:point.statusReason,statusChangedAt:point.statusChangedAt,statusChangedById:point.statusChangedById},{transaction});
    await transaction.commit();
    res.status(201).json({waterPoint:point});
  }catch(err){if(transaction&&!transaction.finished)await transaction.rollback();if(err.name==='SequelizeUniqueConstraintError')return res.status(409).json({error:'A water point with the same serial number or reference already exists.'});next(err);}
});
router.patch('/:id', authenticate, allow('ADMIN', 'COMMITTEE'), [param('id').isInt({min:1}),body('name').optional().trim().isLength({ min: 2, max: 160 }), body('type').optional().isIn(['BOREHOLE','SPRING','HAND_PUMP','RESERVOIR','PUBLIC_TAP','OTHER']), body('location').optional().trim().isLength({min:1,max:255}),body('notes').optional({nullable:true}).isString().isLength({max:5000}),body('manufacturer').optional({nullable:true}).isString().isLength({max:120}),body('modelName').optional({nullable:true}).isString().isLength({max:120}),body('serialNumber').optional({nullable:true}).isString().isLength({max:120}),body('installationDate').optional({nullable:true}).isISO8601(),body('warrantyExpiresAt').optional({nullable:true}).isISO8601(),body('maintenanceIntervalDays').optional({nullable:true}).isInt({min:1,max:3650}),body('nextMaintenanceAt').optional({nullable:true}).isISO8601(), body('status').optional().isIn(['OPERATIONAL','MAINTENANCE','INACTIVE','PERMANENTLY_CLOSED']), body('statusReason').if(body('status').exists()).trim().isLength({min:3,max:1000}),body('restorationConfirmed').optional().isBoolean(), body('lowWaterThresholdPercent').optional().isInt({ min: 0, max: 100 }), body('householdCapacity').optional({ nullable: true }).isInt({ min: 1 }), body('latitude').optional({ nullable: true }).isFloat({ min: -90, max: 90 }), body('longitude').optional({ nullable: true }).isFloat({ min: -180, max: 180 }), body('ownerName').optional({nullable:true}).isString().isLength({max:160}), body('responsibleOrganization').optional({nullable:true}).isString().isLength({max:160}), body('photos').optional().isArray({max:20}), body('photos.*').optional().isURL({require_protocol:true}), body('documents').optional().isArray({max:20}), body('documents.*.name').optional().isString().isLength({max:255}), body('documents.*.url').optional().isURL({require_protocol:true}), body('technicalSpecs').optional().custom(v=>v===undefined||(v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length<=40))], allowOnly('body',['name','type','location','latitude','longitude','manufacturer','modelName','serialNumber','installationDate','warrantyExpiresAt','maintenanceIntervalDays','nextMaintenanceAt','status','statusReason','restorationConfirmed','notes','lowWaterThresholdPercent','householdCapacity','ownerName','responsibleOrganization','photos','documents','technicalSpecs']), validate, async (req, res, next) => {
  let transaction, point, oldStatus;
  try {
    transaction=await sequelize.transaction();
    point=await WaterPoint.findByPk(req.params.id,{transaction,lock:transaction.LOCK.UPDATE});
    if(!point){await transaction.rollback();return res.status(404).json({error:'Water point not found.'});}
    if(req.user.role!=='ADMIN'&&Number(point.communityId)!==Number(req.user.communityId)){recordDenied(req,'COMMUNITY_SCOPE_DENIED');await transaction.rollback();return res.status(403).json({error:'You can only update your community water points.'});}
    if(req.body.serialNumber&&req.body.serialNumber!==point.serialNumber){const dup=await WaterPoint.findOne({where:{communityId:point.communityId,serialNumber:req.body.serialNumber,id:{[Op.ne]:point.id}},transaction});if(dup){await transaction.rollback();return res.status(409).json({error:'A water point with this serial number already exists in this community.'});}}
    if(req.body.latitude!=null&&req.body.longitude!=null&&(Number(req.body.latitude)!==Number(point.latitude)||Number(req.body.longitude)!==Number(point.longitude))){const near=await WaterPoint.findOne({where:{communityId:point.communityId,latitude:req.body.latitude,longitude:req.body.longitude,id:{[Op.ne]:point.id}},transaction});if(near){await transaction.rollback();return res.status(409).json({error:'A water point already exists at these GPS coordinates in this community.'});}}
    const allowed=['name','type','location','latitude','longitude','manufacturer','modelName','serialNumber','installationDate','warrantyExpiresAt','maintenanceIntervalDays','nextMaintenanceAt','status','lowWaterThresholdPercent','householdCapacity','notes','ownerName','responsibleOrganization','photos','documents','technicalSpecs'];
    const changes=Object.fromEntries(Object.entries(req.body).filter(([key])=>allowed.includes(key)));
    oldStatus=point.status;
    if (req.body.status !== undefined && req.body.status !== oldStatus) {
      if (oldStatus === 'PERMANENTLY_CLOSED') { await transaction.rollback(); return res.status(409).json({error:'A permanently closed water point cannot change status.'}); }
      if (!req.body.statusReason) { await transaction.rollback(); return res.status(400).json({error:'Provide a reason for the status change.'}); }
      if(req.body.status==='PERMANENTLY_CLOSED'){const unresolved=await MaintenanceRequest.count({where:{waterPointId:point.id,status:{[Op.notIn]:['RESOLVED','REJECTED','CANCELLED']}},transaction});if(unresolved){await transaction.rollback();return res.status(409).json({error:'Resolve or cancel outstanding maintenance requests before permanently closing this water point.'});}}
      if (req.body.status === 'OPERATIONAL' && oldStatus !== 'OPERATIONAL') {
        if (req.body.restorationConfirmed !== true && req.body.restorationConfirmed !== 'true') { await transaction.rollback(); return res.status(400).json({error:'Confirm restoration before returning this water point to operational status.'}); }
        const unresolved=await MaintenanceRequest.count({where:{waterPointId:point.id,status:{[Op.notIn]:['RESOLVED','REJECTED','CANCELLED']}},transaction});
        if (unresolved) { await transaction.rollback(); return res.status(409).json({error:'Resolve or cancel outstanding maintenance requests before restoring this water point.'}); }
        changes.restorationConfirmedAt=new Date(); changes.restorationConfirmedById=req.user.id;
      }
      changes.statusReason=req.body.statusReason; changes.statusChangedAt=new Date(); changes.statusChangedById=req.user.id;
    }
    await point.update(changes,{transaction});
    await audit(req,oldStatus!==point.status?'WATER_POINT_STATUS_CHANGED':'UPDATE','WaterPoint',point.id,{fromStatus:oldStatus,toStatus:point.status,reason:changes.statusReason||null,restorationConfirmed:Boolean(changes.restorationConfirmedAt)},{transaction});
    await transaction.commit();
  }catch(err){if(transaction&&!transaction.finished)await transaction.rollback();return next(err);}
  try {
    if(oldStatus!==point.status&&point.status==='MAINTENANCE'){
      const users=await User.findAll({where:{communityId:point.communityId,active:true,approvalStatus:'APPROVED'},attributes:['id']});
      for(const member of users)await notifyUser(member.id,'Water point under maintenance',`${point.name} is currently under maintenance.`,`/water-points`);
    }
    res.json({waterPoint:point});
  }catch(err){next(err);}
});
router.get('/:id/qr', authenticate, communityScope, [param('id').isInt({min:1})], allowOnly('query',[]), validate, async(req,res,next)=>{
  try{
    const point=await WaterPoint.findByPk(req.params.id);
    if(!point)return res.status(404).json({error:'Water point not found.'});
    if(req.user.role!=='ADMIN'&&Number(point.communityId)!==Number(req.user.communityId)){recordDenied(req,'COMMUNITY_SCOPE_DENIED');return res.status(403).json({error:'You can only view your community water points.'});}
    const appUrl=(process.env.CLIENT_ORIGIN||'http://localhost:4000').replace(/\/$/,'');
    const reference=point.referenceNumber||`WP-${point.id}`;
    res.json({ referenceNumber:reference, qrContent:`${appUrl}/?point=${point.id}`, deepLink:`${appUrl}/?point=${point.id}`, name:point.name });
  }catch(error){next(error);}
});
router.delete('/:id', authenticate, allow('ADMIN'), [param('id').isInt({min:1})], allowOnly('body',[]), validate, async (req, res) => {
  res.status(409).json({error:'Water points cannot be permanently deleted because operational and maintenance history must remain available. Set status to PERMANENTLY_CLOSED with a reason instead.'});
});
module.exports = router;
