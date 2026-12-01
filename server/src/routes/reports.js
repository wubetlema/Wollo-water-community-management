const router = require('express').Router();
const crypto = require('crypto');
const { Op } = require('sequelize');
const { body, query, param } = require('express-validator');
const { sequelize, CommunityReport, ReportHistory, WaterPoint, Community, User } = require('../models');
const { authenticate, allow, recordDenied } = require('../middleware/auth');
const { communityScope } = require('../middleware/scope');
const validate = require('../middleware/validate');
const audit = require('../utils/audit');
const notifyUser = require('../utils/notify');
const sendSms = require('../utils/sendSms');
const { allowOnly } = require('../middleware/requestShape');
const include = [
  { model: WaterPoint, as: 'waterPoint', attributes: ['id','name'] },
  { model: Community, as: 'community', attributes: ['id','name'] },
  { model: User, as: 'reporter', attributes: ['id','fullName'] },
  { model: User, as: 'reviewedBy', attributes: ['id','fullName'] },
  { model: User, as: 'assignedTo', attributes: ['id','fullName','role'] }
];
function scoped(req, report, res) {
  if (!report) { res.status(404).json({ error: 'Report not found.' }); return false; }
  if (req.user.role !== 'ADMIN' && Number(report.communityId) !== Number(req.user.communityId)) { recordDenied(req,'COMMUNITY_SCOPE_DENIED'); res.status(403).json({ error: 'You can only access your community reports.' }); return false; }
  return true;
}
function responseTimeMinutes(report) {
  return report.reviewedAt ? Math.max(0, Math.round((new Date(report.reviewedAt) - new Date(report.createdAt)) / 60000)) : null;
}

router.get('/', authenticate, communityScope, [query('status').optional().isIn(['OPEN','UNDER_REVIEW','ASSIGNED','RESOLVED']),query('type').optional().isIn(['SHORTAGE','SUPPLY_ISSUE','LEAK','DAMAGE','WATER_QUALITY_CONCERN','OTHER']),query('priority').optional().isIn(['LOW','NORMAL','HIGH','URGENT']),query('communityId').optional().isInt({min:1}),query('from').optional().isISO8601(),query('to').optional().isISO8601(),query('limit').optional().isInt({min:1,max:200}),query('offset').optional().isInt({min:0,max:100000})], allowOnly('query',['status','type','priority','communityId','from','to','limit','offset']), validate, async (req,res,next)=>{
  try {
    const where=req.user.role==='ADMIN'?{}:{communityId:req.communityId}; if(req.query.status)where.status=req.query.status;if(req.query.type)where.type=req.query.type;if(req.query.priority)where.priority=req.query.priority;
    if(req.query.communityId&&req.user.role==='ADMIN')where.communityId=Number(req.query.communityId);
    if(req.query.from||req.query.to){const from=req.query.from?new Date(req.query.from):new Date(0),to=req.query.to?new Date(req.query.to):new Date();if(from>to)return res.status(400).json({error:'The from date must be earlier than or equal to the to date.'});where.createdAt={[Op.between]:[from,to]};}
    const limit=Number(req.query.limit||100),offset=Number(req.query.offset||0);
    const {rows:reports,count}=await CommunityReport.findAndCountAll({where,include,order:[['createdAt','DESC']],limit,offset});
    res.json({reports:reports.map(report=>({...report.toJSON(),responseTimeMinutes:responseTimeMinutes(report)})),pagination:{limit,offset,total:count}});
  } catch(e){next(e)}
});
router.get('/stats', authenticate, communityScope, allowOnly('query',[]), async(req,res,next)=>{try{const where=req.user.role==='ADMIN'?{}:{communityId:req.communityId};const reports=await CommunityReport.findAll({where,attributes:['status','priority','createdAt','reviewedAt','resolvedAt']});const stats={total:reports.length,open:reports.filter(r=>r.status==='OPEN').length,underReview:reports.filter(r=>r.status==='UNDER_REVIEW').length,assigned:reports.filter(r=>r.status==='ASSIGNED').length,resolved:reports.filter(r=>r.status==='RESOLVED').length,urgent:reports.filter(r=>r.priority==='URGENT').length,averageResponseMinutes:null};const responded=reports.filter(r=>r.reviewedAt);if(responded.length)stats.averageResponseMinutes=Math.round(responded.reduce((n,r)=>n+(new Date(r.reviewedAt)-new Date(r.createdAt))/60000,0)/responded.length);res.json({stats})}catch(e){next(e)}});
router.get('/:id/history', authenticate, communityScope, [param('id').isInt({min:1})], allowOnly('query',[]), validate, async (req,res,next)=>{
  try {
    const report=await CommunityReport.findByPk(req.params.id); if(!scoped(req,report,res))return;
    const history=await ReportHistory.findAll({where:{reportId:report.id},include:[{model:User,as:'actor',attributes:['id','fullName','role']}],order:[['createdAt','ASC']]});
    res.json({history,responseTimeMinutes:responseTimeMinutes(report)});
  } catch(e){next(e)}
});
router.post('/', authenticate, [body('title').trim().isLength({min:1,max:180}),body('description').trim().isLength({min:1,max:10000}),body('type').isIn(['SHORTAGE','SUPPLY_ISSUE','LEAK','DAMAGE','WATER_QUALITY_CONCERN','OTHER']),body('priority').optional().isIn(['LOW','NORMAL','HIGH','URGENT']),body('waterPointId').optional({nullable:true}).isInt({min:1}),body('communityId').optional().isInt({min:1}),body('reporterName').optional({nullable:true}).isString().isLength({max:120}),body('reporterPhone').optional({nullable:true}).matches(/^\+?[0-9\s()-]{7,30}$/),body('latitude').optional({nullable:true}).isFloat({min:-90,max:90}),body('longitude').optional({nullable:true}).isFloat({min:-180,max:180}),body('attachments').optional().isArray({max:10}),body('attachments.*.url').optional().isURL({require_protocol:true}),body('attachments.*.name').optional().isString().isLength({max:255}),body('clientOperationId').optional().isString().isLength({min:8,max:100})], allowOnly('body',['title','description','type','priority','waterPointId','communityId','reporterName','reporterPhone','latitude','longitude','attachments','clientOperationId']), validate, async (req,res,next)=>{
  let transaction;
  let report;
  try {
    transaction=await sequelize.transaction();
    const communityId=req.user.role==='ADMIN'?req.body.communityId:req.user.communityId;
    if(!communityId){await transaction.rollback();return res.status(400).json({error:'Assign a community before submitting a report.'});}
    if(req.body.clientOperationId){const existing=await CommunityReport.findOne({where:{clientOperationId:req.body.clientOperationId},transaction,lock:transaction.LOCK.UPDATE});if(existing){await transaction.rollback();if(Number(existing.communityId)!==Number(communityId))return res.status(409).json({error:'This operation ID was already used for a report in another community.'});return res.status(200).json({report:existing,replayed:true});}}
    if(req.body.waterPointId){const point=await WaterPoint.findByPk(req.body.waterPointId,{transaction,lock:transaction.LOCK.UPDATE});if(!point||Number(point.communityId)!==Number(communityId)){await transaction.rollback();return res.status(400).json({error:'Water point does not belong to this community.'});}}
    const duplicateKey=crypto.createHash('sha256').update([communityId,req.body.type,req.body.waterPointId||'',req.body.title.trim().toLowerCase(),new Date().toISOString().slice(0,10)].join('|')).digest('hex');
    const duplicate=await CommunityReport.findOne({where:{duplicateKey},transaction,lock:transaction.LOCK.UPDATE});if(duplicate){await transaction.rollback();return res.status(409).json({error:'A similar report was already submitted today.',duplicateReportId:duplicate.id});}
    const referenceNumber=`WR-${String(communityId).padStart(3,'0')}-${Date.now().toString(36).toUpperCase()}`;
    report=await CommunityReport.create({title:req.body.title,description:req.body.description,type:req.body.type,priority:req.body.priority||'NORMAL',waterPointId:req.body.waterPointId||null,reporterName:req.body.reporterName||req.user.fullName,reporterPhone:req.body.reporterPhone||req.user.phone,latitude:req.body.latitude??null,longitude:req.body.longitude??null,attachments:req.body.attachments||null,duplicateKey,clientOperationId:req.body.clientOperationId||null,responseDueAt:new Date(Date.now()+24*3600000),resolutionDueAt:new Date(Date.now()+72*3600000),communityId,reporterId:req.user.id,referenceNumber},{transaction});
    await ReportHistory.create({reportId:report.id,actorId:req.user.id,action:'CREATED',toStatus:'OPEN',notes:'Report submitted.'},{transaction});
    await audit(req,'CREATE','CommunityReport',report.id,{priority:report.priority,communityId},{transaction});
    await transaction.commit();
  } catch(e){if(transaction&&!transaction.finished)await transaction.rollback();if(e.name==='SequelizeUniqueConstraintError'){if(req.body.clientOperationId){const existing=await CommunityReport.findOne({where:{clientOperationId:req.body.clientOperationId}});if(existing)return res.status(200).json({report:existing,replayed:true});}return res.status(409).json({error:'A similar report was submitted at the same time. Review existing reports before submitting again.'});}return next(e)}
  try {
    if(['SHORTAGE','SUPPLY_ISSUE'].includes(report.type)){const members=await User.findAll({where:{communityId,active:true,approvalStatus:'APPROVED'},attributes:['id']});for(const member of members)await notifyUser(member.id,'Community water shortage reported',`${report.title} was reported in your community.`,`/reports/${report.id}`)}
    res.status(201).json({report});
  } catch(e){next(e)}
});
router.patch('/:id', authenticate, allow('ADMIN','COMMITTEE'), [param('id').isInt({min:1}),body('status').optional().isIn(['UNDER_REVIEW','ASSIGNED','RESOLVED','OPEN']),body('priority').optional().isIn(['LOW','NORMAL','HIGH','URGENT']),body('assignedToId').optional({nullable:true}).isInt({min:1}),body('reviewNotes').optional({nullable:true}).isString().isLength({max:5000}),body('resolutionNotes').optional({nullable:true}).isString().isLength({max:5000}),body('resolutionEvidence').optional({nullable:true}).isString().isLength({max:5000}),body('reopenReason').optional().trim().isLength({min:3,max:2000})], allowOnly('body',['status','priority','assignedToId','reviewNotes','resolutionNotes','resolutionEvidence','reopenReason']), validate, async(req,res,next)=>{
  let transaction;
  let report, previous, nextStatus, changes, notification;
  try {
    transaction=await sequelize.transaction();
    report=await CommunityReport.findByPk(req.params.id,{transaction,lock:transaction.LOCK.UPDATE}); if(!scoped(req,report,res)){await transaction.rollback();return;}
    previous=report.status; changes={}; nextStatus=req.body.status;
    if(req.body.priority!==undefined)changes.priority=req.body.priority;
    if(req.body.reviewNotes!==undefined)changes.reviewNotes=req.body.reviewNotes;
    if(req.body.resolutionNotes!==undefined)changes.resolutionNotes=req.body.resolutionNotes;
    if(req.body.resolutionEvidence!==undefined)changes.resolutionEvidence=req.body.resolutionEvidence;
    if(req.body.assignedToId!==undefined){
      if(previous!=='UNDER_REVIEW'){await transaction.rollback();return res.status(409).json({error:'Move the report to UNDER_REVIEW before assigning it.'});}
      const assignee=await User.findByPk(req.body.assignedToId,{transaction,lock:transaction.LOCK.UPDATE});
      if(!assignee||!['COMMITTEE','TECHNICIAN'].includes(assignee.role)||!assignee.active||assignee.approvalStatus!=='APPROVED'||Number(assignee.communityId)!==Number(report.communityId)){await transaction.rollback();return res.status(400).json({error:'Choose an active, approved team member from this report community.'});}
      changes.assignedToId=assignee.id; nextStatus='ASSIGNED';
    }
    if(nextStatus!==undefined&&nextStatus!==previous){
      const allowed={OPEN:['UNDER_REVIEW'],UNDER_REVIEW:['ASSIGNED'],ASSIGNED:['RESOLVED'],RESOLVED:['OPEN']};
      if(!allowed[previous]?.includes(nextStatus)){await transaction.rollback();return res.status(409).json({error:`Invalid report transition: ${previous} to ${nextStatus}.`});}
      if(nextStatus==='UNDER_REVIEW'){if(!report.reviewedAt)changes.reviewedAt=new Date();changes.reviewedById=req.user.id;}
      if(nextStatus==='ASSIGNED'&&!changes.assignedToId){await transaction.rollback();return res.status(400).json({error:'Assign a team member when moving the report to ASSIGNED.'});}
      if(nextStatus==='RESOLVED'&&!((req.body.resolutionNotes||report.resolutionNotes||'').trim())){await transaction.rollback();return res.status(400).json({error:'Meaningful resolution notes are required to resolve a report.'});}
      if(nextStatus==='RESOLVED')changes.resolvedAt=new Date();
      if(nextStatus==='OPEN'){
        if(!req.body.reopenReason){await transaction.rollback();return res.status(400).json({error:'Add a reason when reopening a resolved report.'});}
        changes.resolvedAt=null; changes.assignedToId=null; changes.resolutionNotes=null; changes.resolutionEvidence=null;changes.resolutionVerifiedAt=null;changes.resolutionVerifiedById=null;
      }
      changes.status=nextStatus;
    }
    if(!Object.keys(changes).length){await transaction.rollback();return res.status(400).json({error:'Provide a valid report update.'});}
    await report.update(changes,{transaction});
    if(report.status!==previous){
      const action=report.status==='RESOLVED'?'RESOLVED':report.status==='OPEN'?'REOPENED':report.status;
      const notes=req.body.reopenReason||req.body.resolutionNotes||req.body.resolutionEvidence||req.body.reviewNotes||null;
      await ReportHistory.create({reportId:report.id,actorId:req.user.id,action,fromStatus:previous,toStatus:report.status,notes,details:{assignedToId:report.assignedToId,priority:report.priority,resolutionEvidenceProvided:Boolean(report.resolutionEvidence)}},{transaction});
      notification={reporterId:report.reporterId,assignedToId:changes.assignedToId,title:'Community report updated',body:`Your report “${report.title}” is now ${report.status.toLowerCase().replace('_',' ')}.`};
      await audit(req,report.status==='RESOLVED'?'RESOLVE':report.status==='OPEN'?'REOPEN':'UPDATE','CommunityReport',report.id,{fromStatus:previous,toStatus:report.status,assignedToId:report.assignedToId,priority:report.priority},{transaction});
    } else {
      await ReportHistory.create({reportId:report.id,actorId:req.user.id,action:req.body.priority!==undefined?'PRIORITY_UPDATED':'NOTES_UPDATED',fromStatus:previous,toStatus:previous,notes:req.body.reviewNotes||null,details:{priority:report.priority}},{transaction});
      await audit(req,'UPDATE','CommunityReport',report.id,{priority:report.priority,reviewNotesChanged:req.body.reviewNotes!==undefined},{transaction});
    }
    await transaction.commit();
  } catch(e){if(transaction&&!transaction.finished)await transaction.rollback();return next(e)}
  try {
    if(notification?.reporterId)await notifyUser(notification.reporterId,notification.title,notification.body,`/reports/${report.id}`);
    if(notification?.reporterId&&report.reporterPhone)await sendSms(report.reporterPhone,`Wollo Water report ${report.id} update: ${report.status}. ${report.resolutionNotes||''}`);
    if(notification?.assignedToId)await notifyUser(notification.assignedToId,'Community report assigned',`You have been assigned “${report.title}”.`,`/reports/${report.id}`);
    res.json({report});
  } catch(e){next(e)}
});
router.post('/:id/escalate', authenticate, allow('ADMIN','COMMITTEE'), [param('id').isInt({min:1}),body('reason').trim().isLength({min:3,max:1000})], allowOnly('body',['reason']), validate, async(req,res,next)=>{
  let transaction,report;
  try{transaction=await sequelize.transaction();report=await CommunityReport.findByPk(req.params.id,{transaction,lock:transaction.LOCK.UPDATE});if(!scoped(req,report,res)){await transaction.rollback();return;}if(report.status==='RESOLVED'){await transaction.rollback();return res.status(409).json({error:'Resolved reports cannot be escalated.'});}await report.update({escalatedAt:new Date(),escalatedById:req.user.id,escalationReason:req.body.reason,priority:'URGENT'},{transaction});await ReportHistory.create({reportId:report.id,actorId:req.user.id,action:'ESCALATED',fromStatus:report.status,toStatus:report.status,notes:req.body.reason},{transaction});await audit(req,'ESCALATE','CommunityReport',report.id,{reason:req.body.reason,priority:'URGENT'},{transaction});await transaction.commit();}catch(e){if(transaction&&!transaction.finished)await transaction.rollback();return next(e)}
  try{if(report.reporterId)await notifyUser(report.reporterId,'Report escalated',`Your report “${report.title}” has been escalated.`,`/reports/${report.id}`);res.json({report})}catch(e){next(e)}
});
router.post('/:id/verify-resolution', authenticate, allow('ADMIN','COMMITTEE'), [param('id').isInt({min:1}),body('notes').trim().isLength({min:3,max:2000})], allowOnly('body',['notes']), validate, async(req,res,next)=>{
  let transaction,report;
  try{transaction=await sequelize.transaction();report=await CommunityReport.findByPk(req.params.id,{transaction,lock:transaction.LOCK.UPDATE});if(!scoped(req,report,res)){await transaction.rollback();return;}if(report.status!=='RESOLVED'){await transaction.rollback();return res.status(409).json({error:'Only resolved reports can have their resolution verified.'});}const now=new Date();await report.update({resolutionVerifiedAt:now,resolutionVerifiedById:req.user.id},{transaction});await ReportHistory.create({reportId:report.id,actorId:req.user.id,action:'RESOLUTION_VERIFIED',fromStatus:'RESOLVED',toStatus:'RESOLVED',notes:req.body.notes},{transaction});await audit(req,'VERIFY_RESOLUTION','CommunityReport',report.id,{notes:req.body.notes},{transaction});await transaction.commit();res.json({report})}catch(e){if(transaction&&!transaction.finished)await transaction.rollback();next(e)}
});
router.delete('/:id', authenticate, allow('ADMIN','COMMITTEE'), [param('id').isInt({min:1})], validate, async(req,res,next)=>{
  let transaction;
  try{transaction=await sequelize.transaction();const report=await CommunityReport.findByPk(req.params.id,{transaction,lock:transaction.LOCK.UPDATE});if(!scoped(req,report,res)){await transaction.rollback();return;}await audit(req,'DELETE','CommunityReport',report.id,undefined,{transaction});await report.destroy({transaction});await transaction.commit();res.status(204).end()}catch(e){if(transaction&&!transaction.finished)await transaction.rollback();next(e)}
});
// POST /api/reports/:id/satisfaction — reporter rates a resolved report (1-5)
router.post('/:id/satisfaction', authenticate, [param('id').isInt({min:1}),body('rating').isInt({min:1,max:5})], allowOnly('body',['rating']), validate, async(req,res,next)=>{
  let transaction,report;
  try{transaction=await sequelize.transaction();report=await CommunityReport.findByPk(req.params.id,{transaction,lock:transaction.LOCK.UPDATE});if(!report){await transaction.rollback();return res.status(404).json({error:'Report not found.'});}if(Number(report.reporterId)!==Number(req.user.id)&&req.user.role!=='ADMIN'){await transaction.rollback();return res.status(403).json({error:'Only the reporter can rate this report.'});}if(report.status!=='RESOLVED'){await transaction.rollback();return res.status(409).json({error:'Only resolved reports can be rated.'});}await report.update({satisfactionRating:req.body.rating,satisfactionAt:new Date()},{transaction});await ReportHistory.create({reportId:report.id,actorId:req.user.id,action:'SATISFACTION_RATED',fromStatus:'RESOLVED',toStatus:'RESOLVED',notes:`Rating: ${req.body.rating}/5`},{transaction});await audit(req,'SATISFACTION','CommunityReport',report.id,{rating:req.body.rating},{transaction});await transaction.commit();res.json({report})}catch(e){if(transaction&&!transaction.finished)await transaction.rollback();next(e)}
});

// GET /api/reports/track/:reference — public tracking by reference number (no auth)
router.get('/track/:reference', [param('reference').isString().isLength({min:4,max:32})], validate, async(req,res,next)=>{
  try{
    const report=await CommunityReport.findOne({where:{referenceNumber:req.params.reference.toUpperCase()},attributes:['referenceNumber','title','type','status','priority','createdAt','reviewedAt','resolvedAt','satisfactionRating']});
    if(!report)return res.status(404).json({error:'No report found for that reference number.'});
    res.json({report});
  }catch(e){next(e)}
});
module.exports=router;
