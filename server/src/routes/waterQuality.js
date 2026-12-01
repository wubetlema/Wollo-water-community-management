const router = require('express').Router();
const { Op } = require('sequelize');
const { body, query } = require('express-validator');
const { sequelize, WaterQualityInspection, WaterPoint, Community, User, QualifiedReviewer, AppSetting } = require('../models');
const { authenticate, allow } = require('../middleware/auth');
const { communityScope } = require('../middleware/scope');
const validate = require('../middleware/validate');
const audit = require('../utils/audit');
const notifyUser = require('../utils/notify');
const { allowOnly } = require('../middleware/requestShape');

function validResultMap(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) return false;
  const entries = Object.entries(value);
  return entries.length > 0 && entries.length <= 40 && entries.every(([key, item]) => key.trim().length > 0 && key.length <= 80 && (
    typeof item === 'boolean' || (typeof item === 'number' && Number.isFinite(item)) || (typeof item === 'string' && item.length <= 256)
  ));
}

// Source authority: a laboratory-confirmed result outranks a field test, which
// outranks a sensor reading. They must never be presented as equally authoritative.
const AUTHORITY_RANK = { SENSOR: 1, FIELD_TEST: 2, LAB: 3 };
const AUTHORITY_LABEL = { SENSOR: 'sensor-reading', FIELD_TEST: 'field-test', LAB: 'laboratory-confirmed' };
function authority(testType) {
  const rank = AUTHORITY_RANK[testType] || AUTHORITY_RANK.FIELD_TEST;
  return { authorityRank: rank, sourceAuthority: AUTHORITY_LABEL[testType] || AUTHORITY_LABEL.FIELD_TEST };
}

const STANDARDS_KEY = 'water_quality_standards';
const DEFAULT_STANDARDS = {
  ph: { min: 6.5, max: 8.5, unit: 'pH' },
  turbidity: { max: 5, unit: 'NTU' },
  residualChlorine: { min: 0.2, max: 4, unit: 'mg/L' },
  eColi: { max: 0, unit: 'CFU/100mL' },
};
async function loadStandards(communityId) {
  try {
    const row = await AppSetting.findOne({ where: { key: STANDARDS_KEY } });
    const stored = row?.value || {};
    const merged = { ...DEFAULT_STANDARDS, ...(stored.default || {}) };
    const override = communityId != null ? (stored.communities || {})[String(communityId)] : null;
    return override ? { ...merged, ...override } : merged;
  } catch (_) {
    return { ...DEFAULT_STANDARDS };
  }
}

// Compare numeric results against configured standards; returns out-of-range flags.
function evaluateOutOfRange(results, standards, units) {
  const warnings = [];
  for (const [key, value] of Object.entries(results || {})) {
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    const standard = standards[key] || standards[key.toLowerCase()];
    if (!standard) continue;
    const unit = (units && (units[key] || units[key.toLowerCase()])) || standard.unit || '';
    const belowMin = standard.min != null && value < standard.min;
    const aboveMax = standard.max != null && value > standard.max;
    if (belowMin || aboveMax) {
      warnings.push({ parameter: key, value, unit, min: standard.min ?? null, max: standard.max ?? null, direction: belowMin ? 'below-min' : 'above-max' });
    }
  }
  return warnings;
}

router.get('/', authenticate, communityScope, [query('communityId').optional().isInt({min:1}),query('waterPointId').optional().isInt({min:1}),query('from').optional().isISO8601(),query('to').optional().isISO8601(),query('limit').optional().isInt({min:1,max:200}),query('offset').optional().isInt({min:0,max:100000})], allowOnly('query',['communityId','waterPointId','from','to','limit','offset']), validate, async (req,res,next)=>{
  try {
    const where = req.user.role==='ADMIN' ? {} : { communityId:req.communityId };
    if(req.query.communityId&&req.user.role==='ADMIN')where.communityId=Number(req.query.communityId);
    if(req.query.waterPointId)where.waterPointId=Number(req.query.waterPointId);
    if(req.query.from&&!Number.isFinite(new Date(req.query.from).getTime()))return res.status(400).json({error:'Invalid start date.'});
    if(req.query.to&&!Number.isFinite(new Date(req.query.to).getTime()))return res.status(400).json({error:'Invalid end date.'});
    if(req.query.from||req.query.to)where.testDate={};
    if(req.query.from)where.testDate[Op.gte]=new Date(req.query.from);
    if(req.query.to){const end=new Date(req.query.to);end.setHours(23,59,59,999);where.testDate[Op.lte]=end;}
    if(req.query.from&&req.query.to&&new Date(req.query.from)>new Date(req.query.to))return res.status(400).json({error:'Start date must be on or before end date.'});
    const limit=Number(req.query.limit||100),offset=Number(req.query.offset||0);
    const {rows:inspections,count}=await WaterQualityInspection.findAndCountAll({where,include:[{model:WaterPoint,as:'waterPoint',attributes:['id','name','waterSafetyStatus']},{model:Community,as:'community',attributes:['id','name']},{model:User,as:'recordedBy',attributes:['id','fullName']},{model:User,as:'verifiedBy',attributes:['id','fullName']}],order:[['testDate','DESC']],limit,offset});
    res.json({inspections:inspections.map(i=>({...i.toJSON(),...authority(i.testType)})),pagination:{limit,offset,total:count}});
  }catch(e){next(e)}
});

// Configurable local water-quality standards (administrator-managed).
router.get('/standards', authenticate, allow('ADMIN', 'COMMITTEE'), allowOnly('query', []), async (req, res, next) => {
  try {
    const standards = await loadStandards(req.user.role === 'ADMIN' ? null : req.user.communityId);
    res.json({ standards });
  } catch (e) { next(e); }
});

router.put('/standards', authenticate, allow('ADMIN'), [
  body('default').optional().custom(v => v === undefined || (v && typeof v === 'object' && !Array.isArray(v))),
  body('communities').optional().custom(v => v === undefined || (v && typeof v === 'object' && !Array.isArray(v)))
], allowOnly('body', ['default', 'communities']), validate, async (req, res, next) => {
  try {
    const existing = (await AppSetting.findOne({ where: { key: STANDARDS_KEY } }))?.value || {};
    const value = {
      default: req.body.default !== undefined ? req.body.default : (existing.default || DEFAULT_STANDARDS),
      communities: req.body.communities !== undefined ? req.body.communities : (existing.communities || {}),
    };
    await AppSetting.upsert({ key: STANDARDS_KEY, value });
    await audit(req, 'WATER_QUALITY_STANDARDS_UPDATED', 'AppSetting', null, { communities: Object.keys(value.communities) });
    res.json({ message: 'Water-quality standards updated.', standards: value });
  } catch (e) { next(e); }
});

router.post('/', authenticate, allow('ADMIN','COMMITTEE'), [
  body('waterPointId').isInt({min:1}), body('testDate').isISO8601(),
  body('performedBy').trim().isLength({min:2,max:160}), body('assessorQualification').trim().isLength({min:3,max:200}),
  body('parameters').custom(validResultMap).withMessage('Parameters must be a non-empty object of up to 40 scalar results.'), body('results').custom(validResultMap).withMessage('Results must be a non-empty object of up to 40 scalar results.'),
  body('assessment').isIn(['SAFE','UNSAFE','INCONCLUSIVE']), body('notes').optional({nullable:true}).isString().isLength({max:5000}),
  body('testType').optional().isIn(['SENSOR','FIELD_TEST','LAB']),
  body('collectedAt').optional({nullable:true}).isISO8601(),
  body('labName').optional({nullable:true}).isString().isLength({max:160}),
  body('labReference').optional({nullable:true}).isString().isLength({max:120}),
  body('units').optional().custom(v => v === undefined || (v && typeof v === 'object' && !Array.isArray(v))),
  body('attachments').optional().isArray({max:10}),
  body('followUpDueAt').optional({nullable:true}).isISO8601()
], allowOnly('body',['waterPointId','testDate','performedBy','assessorQualification','parameters','results','assessment','notes','testType','collectedAt','labName','labReference','units','attachments','followUpDueAt']), validate, async(req,res,next)=>{
  let transaction;
  try{
    transaction=await sequelize.transaction();
    const point=await WaterPoint.findByPk(req.body.waterPointId,{transaction,lock:transaction.LOCK.UPDATE});
    if(!point){await transaction.rollback();return res.status(404).json({error:'Water point not found.'});}
    if(req.user.role!=='ADMIN'&&Number(point.communityId)!==Number(req.user.communityId)){await transaction.rollback();return res.status(403).json({error:'You can only record water tests for your community.'});}
    const testDate=new Date(req.body.testDate);
    if(testDate>new Date(Date.now()+5*60*1000)){await transaction.rollback();return res.status(400).json({error:'Test date cannot be in the future.'});}
    const collectedAt=req.body.collectedAt?new Date(req.body.collectedAt):null;
    if(collectedAt&&collectedAt>testDate){await transaction.rollback();return res.status(400).json({error:'Sample collection time cannot be after the test date.'});}
    const testType=req.body.testType||'FIELD_TEST';
    const standards=await loadStandards(point.communityId);
    const outOfRange=evaluateOutOfRange(req.body.results,standards,req.body.units);
    const inspection=await WaterQualityInspection.create({waterPointId:point.id,communityId:point.communityId,testDate,performedBy:req.body.performedBy.trim(),assessorQualification:req.body.assessorQualification.trim(),parameters:req.body.parameters,results:req.body.results,assessment:req.body.assessment,notes:req.body.notes||null,recordedById:req.user.id,verificationStatus:'PENDING',testType,collectedAt,labName:req.body.labName||null,labReference:req.body.labReference||null,units:req.body.units||null,attachments:req.body.attachments||null,followUpDueAt:req.body.followUpDueAt?new Date(req.body.followUpDueAt):null,outOfRange},{transaction});
    if(inspection.assessment==='UNSAFE') await point.update({waterSafetyStatus:'DO_NOT_USE',waterSafetyReason:`Reported unsafe result awaits independent review. Test ${inspection.id} dated ${testDate.toISOString()}.`,waterSafetyChangedAt:new Date(),waterSafetyChangedById:req.user.id},{transaction});
    if(inspection.assessment==='INCONCLUSIVE'&&point.waterSafetyStatus!=='DO_NOT_USE') await point.update({waterSafetyStatus:'RETEST_REQUIRED',waterSafetyReason:`An inconclusive test awaits independent review. Test ${inspection.id} dated ${testDate.toISOString()}.`,waterSafetyChangedAt:new Date(),waterSafetyChangedById:req.user.id},{transaction});
    await audit(req,'WATER_QUALITY_TEST_RECORDED','WaterQualityInspection',inspection.id,{assessment:inspection.assessment,waterPointId:point.id,verificationStatus:'PENDING',testType,authorityRank:authority(testType).authorityRank,outOfRangeCount:outOfRange.length},{transaction});
    if(inspection.assessment==='UNSAFE')await audit(req,'WATER_POINT_DO_NOT_USE','WaterPoint',point.id,{reason:'An unsafe test was recorded; precautionary restriction applied.'},{transaction});
    if(inspection.assessment==='INCONCLUSIVE')await audit(req,'WATER_POINT_RETEST_REQUIRED','WaterPoint',point.id,{reason:'An inconclusive test was recorded; retesting is required.'},{transaction});
    if(inspection.assessment==='UNSAFE')await notifyCommunity(point.communityId,'Unsafe water precaution',`${point.name} has a reported unsafe test. Do not use this source while the result is reviewed and follow local public health guidance. A qualified reviewer must verify the result and clearance requires a later verified safe test.`, `/water-points/${point.id}`,transaction);
    if(inspection.assessment==='INCONCLUSIVE')await notifyCommunity(point.communityId,'Water retest required',`${point.name} has an inconclusive water test. Safety has not been established; arrange follow-up testing and wait for independent review.`, `/water-points/${point.id}`,transaction);
    await transaction.commit();
    res.status(201).json({inspection,publicHealthWarning:inspection.assessment==='UNSAFE',...authority(testType),outOfRangeWarnings:outOfRange,message:inspection.assessment==='SAFE'?'Test recorded as reported SAFE, pending independent verification. It does not establish that this source is safe.':undefined});
  }catch(e){if(transaction&&!transaction.finished)await transaction.rollback();next(e)}
});

// Administrator-managed qualified reviewer registry.
router.get('/reviewers',authenticate,allow('ADMIN','COMMITTEE'),allowOnly('query',[]),async(req,res,next)=>{
  try{
    const where=req.user.role==='ADMIN'?{}:{active:true};
    const reviewers=await QualifiedReviewer.findAll({where,include:[{model:User,as:'reviewer',attributes:['id','fullName','email','role']},{model:User,as:'approvedBy',attributes:['id','fullName']}],order:[['createdAt','DESC']]});
    res.json({reviewers});
  }catch(e){next(e)}
});

router.post('/reviewers',authenticate,allow('ADMIN'),[
  body('userId').isInt({min:1}),body('qualificationType').isIn(['PUBLIC_HEALTH_OFFICER','ENVIRONMENTAL_HEALTH_SPECIALIST','WATER_QUALITY_ANALYST','LAB_TECHNICIAN','OTHER']),body('qualificationReference').trim().isLength({min:3,max:120}),body('publicHealthAuthority').optional().isBoolean(),body('notes').optional({nullable:true}).isString().isLength({max:2000})
],allowOnly('body',['userId','qualificationType','qualificationReference','publicHealthAuthority','notes']),validate,async(req,res,next)=>{
  let transaction;
  try{
    transaction=await sequelize.transaction();
    const user=await User.findByPk(req.body.userId,{transaction,lock:transaction.LOCK.UPDATE});
    if(!user||!user.active||user.approvalStatus!=='APPROVED'){await transaction.rollback();return res.status(400).json({error:'Select an active, approved user to register as a reviewer.'});}
    const existing=await QualifiedReviewer.findOne({where:{userId:user.id},transaction,lock:transaction.LOCK.UPDATE});
    if(existing){await transaction.rollback();return res.status(409).json({error:'This user is already registered. Update the existing record instead.'});}
    const reviewer=await QualifiedReviewer.create({userId:user.id,qualificationType:req.body.qualificationType,qualificationReference:req.body.qualificationReference.trim(),publicHealthAuthority:req.body.publicHealthAuthority===true,active:true,approvedById:req.user.id,approvedAt:new Date(),notes:req.body.notes||null},{transaction});
    await audit(req,'QUALIFIED_REVIEWER_REGISTERED','QualifiedReviewer',reviewer.id,{userId:user.id,qualificationType:reviewer.qualificationType,publicHealthAuthority:reviewer.publicHealthAuthority},{transaction});
    await transaction.commit();
    res.status(201).json({reviewer});
  }catch(e){if(transaction&&!transaction.finished)await transaction.rollback();next(e)}
});

router.patch('/reviewers/:id',authenticate,allow('ADMIN'),[
  require('express-validator').param('id').isInt({min:1}),body('qualificationType').optional().isIn(['PUBLIC_HEALTH_OFFICER','ENVIRONMENTAL_HEALTH_SPECIALIST','WATER_QUALITY_ANALYST','LAB_TECHNICIAN','OTHER']),body('qualificationReference').optional().trim().isLength({min:3,max:120}),body('publicHealthAuthority').optional().isBoolean(),body('active').optional().isBoolean(),body('notes').optional({nullable:true}).isString().isLength({max:2000})
],allowOnly('body',['qualificationType','qualificationReference','publicHealthAuthority','active','notes']),validate,async(req,res,next)=>{
  let transaction;
  try{
    transaction=await sequelize.transaction();
    const reviewer=await QualifiedReviewer.findByPk(req.params.id,{transaction,lock:transaction.LOCK.UPDATE});
    if(!reviewer){await transaction.rollback();return res.status(404).json({error:'Reviewer registration not found.'});}
    const changes={};
    if(req.body.qualificationType!==undefined)changes.qualificationType=req.body.qualificationType;
    if(req.body.qualificationReference!==undefined)changes.qualificationReference=req.body.qualificationReference.trim();
    if(req.body.publicHealthAuthority!==undefined)changes.publicHealthAuthority=req.body.publicHealthAuthority===true;
    if(req.body.active!==undefined)changes.active=req.body.active===true;
    if(req.body.notes!==undefined)changes.notes=req.body.notes;
    await reviewer.update(changes,{transaction});
    await audit(req,'QUALIFIED_REVIEWER_UPDATED','QualifiedReviewer',reviewer.id,{fields:Object.keys(changes)},{transaction});
    await transaction.commit();
    res.json({reviewer});
  }catch(e){if(transaction&&!transaction.finished)await transaction.rollback();next(e)}
});

router.post('/:id/review',authenticate,allow('ADMIN','COMMITTEE'),[
  require('express-validator').param('id').isInt({min:1}),body('decision').isIn(['VERIFY','REJECT']),body('reviewerQualification').trim().isLength({min:3,max:200}),body('verificationNotes').trim().isLength({min:10,max:5000})
],allowOnly('body',['decision','reviewerQualification','verificationNotes']),validate,async(req,res,next)=>{
  let transaction,inspection,point,notifyType=null;
  try{
    transaction=await sequelize.transaction();
    const reviewerRecord=await QualifiedReviewer.findOne({where:{userId:req.user.id,active:true},transaction,lock:transaction.LOCK.UPDATE});
    if(!reviewerRecord){await transaction.rollback();return res.status(403).json({error:'Only an active, administrator-registered qualified reviewer may verify water-quality results. Ask an administrator to register your qualification.'});}
    inspection=await WaterQualityInspection.findByPk(req.params.id,{transaction,lock:transaction.LOCK.UPDATE});
    if(!inspection){await transaction.rollback();return res.status(404).json({error:'Water quality test not found.'});}
    point=await WaterPoint.findByPk(inspection.waterPointId,{transaction,lock:transaction.LOCK.UPDATE});
    if(req.user.role!=='ADMIN'&&Number(point.communityId)!==Number(req.user.communityId)){await transaction.rollback();return res.status(403).json({error:'You can only review tests from your community.'});}
    if(inspection.verificationStatus!=='PENDING'){await transaction.rollback();return res.status(409).json({error:'This test has already been reviewed.'});}
    if(Number(inspection.recordedById)===Number(req.user.id)){await transaction.rollback();return res.status(400).json({error:'A different qualified reviewer must review the recorded test.'});}
    const now=new Date(),decision=req.body.decision;
    await inspection.update({verificationStatus:decision==='VERIFY'?'VERIFIED':'REJECTED',verifiedById:req.user.id,verifiedAt:now,verificationNotes:req.body.verificationNotes.trim(),reviewerQualification:req.body.reviewerQualification.trim()},{transaction});
    if(decision==='VERIFY'&&inspection.assessment==='SAFE'){
      const latestConcern=await WaterQualityInspection.findOne({where:{waterPointId:point.id,assessment:{[Op.in]:['UNSAFE','INCONCLUSIVE']}},order:[['testDate','DESC']],transaction});
      if(latestConcern&&new Date(inspection.testDate)<=new Date(latestConcern.testDate)){await transaction.rollback();return res.status(409).json({error:'A verified safe test must be later than the latest unsafe or inconclusive test before the source can be cleared.'});}
      if(point.waterSafetyStatus==='DO_NOT_USE'&&!reviewerRecord.publicHealthAuthority){await transaction.rollback();return res.status(403).json({error:'Clearing a DO NOT USE restriction requires a reviewer registered with public-health authority. Ask an administrator to grant this authority.'});}
      await point.update({waterSafetyStatus:'VERIFIED_SAFE',waterSafetyReason:`Verified safe result from test ${inspection.id}; ${req.body.verificationNotes.trim()}`,waterSafetyChangedAt:now,waterSafetyChangedById:req.user.id},{transaction});notifyType='clear';
    }else if(decision==='VERIFY'&&inspection.assessment==='UNSAFE'){
      await point.update({waterSafetyStatus:'DO_NOT_USE',waterSafetyReason:`Verified unsafe result from test ${inspection.id}; ${req.body.verificationNotes.trim()}`,waterSafetyChangedAt:now,waterSafetyChangedById:req.user.id},{transaction});notifyType='unsafe';
    }else if(decision==='VERIFY'&&inspection.assessment==='INCONCLUSIVE'&&point.waterSafetyStatus!=='DO_NOT_USE'){
      await point.update({waterSafetyStatus:'RETEST_REQUIRED',waterSafetyReason:`Inconclusive test ${inspection.id}; follow-up test required. ${req.body.verificationNotes.trim()}`,waterSafetyChangedAt:now,waterSafetyChangedById:req.user.id},{transaction});notifyType='retest';
    }else if(decision==='REJECT'){
      notifyType='retest';
    }
    await audit(req,'WATER_QUALITY_TEST_REVIEWED','WaterQualityInspection',inspection.id,{decision,assessment:inspection.assessment,waterPointId:point.id},{transaction});
    if(notifyType)await audit(req,`WATER_POINT_SAFETY_${notifyType.toUpperCase()}`,'WaterPoint',point.id,{testId:inspection.id,reason:req.body.verificationNotes.trim()},{transaction});
    if(notifyType){
      const messages={clear:['Water source clearance verified',`${point.name} has a SAFE test independently verified by a qualified reviewer. Continue routine monitoring and follow local public health guidance.`],unsafe:['Unsafe water confirmed',`${point.name} has a verified unsafe test. Do not use this source; follow local public health guidance. Retesting and a verified safe result are required before clearance.`],retest:['Water retest required',`${point.name} test was rejected or inconclusive during review. Arrange follow-up testing; safety has not been established.`]};
      await notifyCommunity(point.communityId,messages[notifyType][0],messages[notifyType][1],`/water-points/${point.id}`,transaction);
    }
    await transaction.commit();
    res.json({inspection,waterSafetyStatus:point.waterSafetyStatus});
  }catch(e){if(transaction&&!transaction.finished)await transaction.rollback();next(e)}
});

async function notifyCommunity(communityId,title,message,link,transaction){
  const members=await User.findAll({where:{communityId,active:true,approvalStatus:'APPROVED'},attributes:['id']});
  for(const member of members)await notifyUser(member.id,title,message,link,{transaction});
}

// GET /api/water-quality/trends — water quality trend analysis over time
router.get('/trends', authenticate, communityScope, [
  query('from').optional().isISO8601(),
  query('to').optional().isISO8601(),
  query('waterPointId').optional().isInt({ min: 1 })
], allowOnly('query', ['from', 'to', 'waterPointId']), validate, async (req, res, next) => {
  try {
    const where = req.user.role === 'ADMIN' ? {} : { communityId: req.communityId };
    if (req.query.waterPointId) where.waterPointId = Number(req.query.waterPointId);
    const from = req.query.from ? new Date(req.query.from) : new Date(Date.now() - 365 * 86400000);
    const to = req.query.to ? new Date(req.query.to) : new Date();
    to.setHours(23, 59, 59, 999);
    if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || from > to) {
      return res.status(400).json({ error: 'Choose a valid report date range.' });
    }
    where.testDate = { [Op.between]: [from, to] };
    const inspections = await WaterQualityInspection.findAll({
      where,
      include: [{ model: WaterPoint, as: 'waterPoint', attributes: ['id', 'name'] }],
      order: [['testDate', 'ASC']]
    });
    // Group by month
    const byMonth = {};
    const monthKey = d => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`; };
    for (const insp of inspections) {
      const key = monthKey(insp.testDate);
      if (!byMonth[key]) byMonth[key] = { month: key, total: 0, safe: 0, unsafe: 0, inconclusive: 0, verified: 0, pending: 0, rejected: 0, points: new Set() };
      const row = byMonth[key];
      row.total++;
      row.points.add(insp.waterPointId);
      if (insp.assessment === 'SAFE') row.safe++;
      if (insp.assessment === 'UNSAFE') row.unsafe++;
      if (insp.assessment === 'INCONCLUSIVE') row.inconclusive++;
      if (insp.verificationStatus === 'VERIFIED') row.verified++;
      if (insp.verificationStatus === 'PENDING') row.pending++;
      if (insp.verificationStatus === 'REJECTED') row.rejected++;
    }
    const trends = Object.values(byMonth).map(row => ({
      month: row.month,
      total: row.total,
      safe: row.safe,
      unsafe: row.unsafe,
      inconclusive: row.inconclusive,
      verified: row.verified,
      pending: row.pending,
      rejected: row.rejected,
      uniqueWaterPoints: row.points.size,
      safetyRate: row.total ? Math.round((row.safe / row.total) * 100) : null
    })).sort((a, b) => a.month.localeCompare(b.month));
    // Overall stats
    const total = inspections.length;
    const unsafeCount = inspections.filter(i => i.assessment === 'UNSAFE').length;
    const pendingReview = inspections.filter(i => i.verificationStatus === 'PENDING').length;
    res.json({ range: { from, to }, trends, summary: { total, unsafeCount, pendingReview, unsafeRate: total ? Math.round((unsafeCount / total) * 100) : null } });
  } catch (e) { next(e); }
});

module.exports=router;
