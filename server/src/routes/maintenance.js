const router = require('express').Router();
const { Op } = require('sequelize');
const { body, query, param } = require('express-validator');
const { sequelize, MaintenanceRequest, MaintenanceRecord, SparePart, SparePartUsage, WaterPoint, Community, User } = require('../models');
const { authenticate, allow, recordDenied } = require('../middleware/auth');
const { communityScope } = require('../middleware/scope');
const validate = require('../middleware/validate');
const audit = require('../utils/audit');
const notifyUser = require('../utils/notify');
const { allowOnly } = require('../middleware/requestShape');

const include = [
  { model: WaterPoint, as: 'waterPoint', attributes: ['id', 'name', 'status'] },
  { model: Community, as: 'community', attributes: ['id', 'name'] },
  { model: User, as: 'requestedBy', attributes: ['id', 'fullName'] },
  { model: User, as: 'assignedTo', attributes: ['id', 'fullName'] }
];
function scoped(req, item, res) {
  if (!item) { res.status(404).json({ error: 'Maintenance request not found.' }); return false; }
  if (req.user.role !== 'ADMIN' && Number(item.communityId) !== Number(req.user.communityId)) { recordDenied(req,'COMMUNITY_SCOPE_DENIED'); res.status(403).json({ error: 'You can only access requests in your community.' }); return false; }
  if (req.user.role === 'TECHNICIAN' && Number(item.assignedToId) !== Number(req.user.id)) { recordDenied(req,'OBJECT_PERMISSION_DENIED'); res.status(403).json({ error: 'This request is not assigned to you.' }); return false; }
  return true;
}
async function notifyCreator(item, title, message) {
  if (item.requestedById) await notifyUser(item.requestedById, title, message, `/maintenance/${item.id}`);
}
async function notifyCommunityStaff(communityId, title, message, link = '/maintenance') {
  const staff = await User.findAll({ where: { communityId, role: 'COMMITTEE', active: true, approvalStatus: 'APPROVED' }, attributes: ['id'] });
  for (const member of staff) await notifyUser(member.id, title, message, link);
}

function inventoryScope(req,part,res){
  if(req.user.role!=='ADMIN'&&Number(part.communityId)!==Number(req.communityId)){recordDenied(req,'COMMUNITY_SCOPE_DENIED');res.status(403).json({error:'You can only manage parts in your community.'});return false;}
  return true;
}

router.get('/inventory',authenticate,communityScope,allow('ADMIN','COMMITTEE','TECHNICIAN'),[query('lowStock').optional().isBoolean()],allowOnly('query',['lowStock']),validate,async(req,res,next)=>{
  try{
    const where=req.user.role==='ADMIN'?{}:{communityId:req.communityId};
    const parts=await SparePart.findAll({where,include:[{model:WaterPoint,as:'waterPoint',attributes:['id','name']}],order:[['name','ASC']]});
    const visible=parts.filter(part=>req.query.lowStock!=='true'||Number(part.quantity)<=Number(part.reorderLevel));
    res.json({parts:visible.map(part=>({...part.toJSON(),lowStock:Number(part.quantity)<=Number(part.reorderLevel)}))});
  }catch(error){next(error);}
});

router.post('/inventory',authenticate,communityScope,allow('ADMIN','COMMITTEE'),[body('name').trim().isLength({min:1,max:160}),body('sku').optional({nullable:true}).isString().isLength({max:80}),body('unit').optional().isString().isLength({min:1,max:30}),body('quantity').optional().isFloat({min:0,max:9999999999}),body('reorderLevel').optional().isFloat({min:0,max:9999999999}),body('unitCost').optional().isFloat({min:0,max:9999999999}),body('communityId').optional().isInt({min:1}),body('waterPointId').optional({nullable:true}).isInt({min:1})],allowOnly('body',['name','sku','unit','quantity','reorderLevel','unitCost','communityId','waterPointId']),validate,async(req,res,next)=>{
  let transaction;
  try{
    transaction=await sequelize.transaction();
    const communityId=req.user.role==='ADMIN'?Number(req.body.communityId):Number(req.communityId);
    if(!communityId){await transaction.rollback();return res.status(400).json({error:'Choose a community for this inventory item.'});}
    if(!await Community.findByPk(communityId,{transaction})){await transaction.rollback();return res.status(400).json({error:'Community not found.'});}
    let point=null;if(req.body.waterPointId){point=await WaterPoint.findByPk(req.body.waterPointId,{transaction,lock:transaction.LOCK.UPDATE});if(!point||Number(point.communityId)!==communityId){await transaction.rollback();return res.status(400).json({error:'The water point must belong to the selected inventory community.'});}}
    const part=await SparePart.create({name:req.body.name,sku:req.body.sku||null,unit:req.body.unit||'piece',quantity:req.body.quantity??0,reorderLevel:req.body.reorderLevel??0,unitCost:req.body.unitCost??0,communityId,waterPointId:point?.id||null},{transaction});
    await audit(req,'SPARE_PART_CREATED','SparePart',part.id,{communityId,quantity:part.quantity},{transaction});await transaction.commit();res.status(201).json({part});
  }catch(error){if(!transaction.finished)await transaction.rollback();next(error);}
});

router.patch('/inventory/:partId',authenticate,communityScope,allow('ADMIN','COMMITTEE'),[param('partId').isInt({min:1}),body('name').optional().trim().isLength({min:1,max:160}),body('sku').optional({nullable:true}).isString().isLength({max:80}),body('unit').optional().isString().isLength({min:1,max:30}),body('reorderLevel').optional().isFloat({min:0,max:9999999999}),body('unitCost').optional().isFloat({min:0,max:9999999999})],allowOnly('body',['name','sku','unit','reorderLevel','unitCost']),validate,async(req,res,next)=>{
  try{const part=await SparePart.findByPk(req.params.partId);if(!part)return res.status(404).json({error:'Spare part not found.'});if(!inventoryScope(req,part,res))return;const changes=Object.fromEntries(Object.entries(req.body));await part.update(changes);await audit(req,'SPARE_PART_UPDATED','SparePart',part.id,{fields:Object.keys(changes)});res.json({part});}
  catch(error){next(error);}
});

router.post('/inventory/:partId/adjust',authenticate,communityScope,allow('ADMIN','COMMITTEE'),[param('partId').isInt({min:1}),body('change').isFloat({min:-999999,max:999999}).custom(value=>Number(value)!==0),body('reason').trim().isLength({min:3,max:500})],allowOnly('body',['change','reason']),validate,async(req,res,next)=>{
  let transaction;try{transaction=await sequelize.transaction();const part=await SparePart.findByPk(req.params.partId,{transaction,lock:transaction.LOCK.UPDATE});if(!part){await transaction.rollback();return res.status(404).json({error:'Spare part not found.'});}if(!inventoryScope(req,part,res)){await transaction.rollback();return;}const nextQuantity=Number(part.quantity)+Number(req.body.change);if(nextQuantity<0){await transaction.rollback();return res.status(409).json({error:'Stock adjustment cannot make inventory quantity negative.'});}await part.update({quantity:nextQuantity},{transaction});await audit(req,'SPARE_PART_STOCK_ADJUSTED','SparePart',part.id,{change:Number(req.body.change),reason:req.body.reason,quantity:nextQuantity},{transaction});await transaction.commit();res.json({part});}
  catch(error){if(transaction&&!transaction.finished)await transaction.rollback();next(error);}
});

router.get('/', authenticate, communityScope, [query('status').optional().isIn(['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED','REJECTED','CANCELLED']),query('overdue').optional().isBoolean(),query('limit').optional().isInt({min:1,max:200}),query('offset').optional().isInt({min:0,max:100000})], allowOnly('query',['status','overdue','limit','offset']), validate, async (req, res, next) => {
  try {
    const where = req.user.role === 'ADMIN' ? {} : { communityId: req.communityId };
    if (req.user.role === 'TECHNICIAN') where.assignedToId = req.user.id;
    if (req.query.status) where.status = req.query.status;
    if (req.query.overdue === 'true') { where.dueAt = { [Op.lt]: new Date() }; where.status = { [Op.notIn]: ['RESOLVED','REJECTED','CANCELLED'] }; }
    const limit=Number(req.query.limit||100),offset=Number(req.query.offset||0);
    const {rows:requests,count}=await MaintenanceRequest.findAndCountAll({ where, include, order: [['createdAt', 'DESC']],limit,offset });
    res.json({ requests,pagination:{limit,offset,total:count} });
  } catch (error) { next(error); }
});

router.get('/stats', authenticate, communityScope, allow('ADMIN', 'COMMITTEE'), allowOnly('query',[]), async (req, res, next) => {
  try {
    const where = req.user.role === 'ADMIN' ? {} : { communityId: req.communityId };
    const requests = await MaintenanceRequest.findAll({ where, attributes: ['id', 'status', 'priority', 'createdAt', 'resolvedAt','assignedToId','communityId'] });
    const ids = requests.map(item => item.id);
    const records = ids.length ? await MaintenanceRecord.findAll({ where: { requestId: ids }, attributes: ['requestId','cost', 'completedAt', 'partsUsed','technicianId','createdAt'] }) : [];
    const resolved = requests.filter(item => item.resolvedAt);
    const communities=await Community.findAll({where:req.user.role==='ADMIN'?{}:{id:req.communityId},attributes:['id','name','annualMaintenanceBudget']});
    const yearStart=new Date(new Date().getFullYear(),0,1);
    const budgetByCommunity=communities.map(community=>{const communityRequestIds=new Set(requests.filter(item=>Number(item.communityId)===Number(community.id)).map(item=>Number(item.id)));const spent=records.filter(record=>communityRequestIds.has(Number(record.requestId))&&new Date(record.completedAt||record.createdAt)>=yearStart).reduce((sum,record)=>sum+Number(record.cost||0),0);return{communityId:community.id,community:community.name,budget:community.annualMaintenanceBudget==null?null:Number(community.annualMaintenanceBudget),spent:Number(spent.toFixed(2)),remaining:community.annualMaintenanceBudget==null?null:Number((Number(community.annualMaintenanceBudget)-spent).toFixed(2))};});
    const technicianIds=[...new Set(requests.filter(item=>item.assignedToId).map(item=>Number(item.assignedToId)))];
    const technicians=technicianIds.length?await User.findAll({where:{id:technicianIds},attributes:['id','fullName']}):[];
    const technicianNames=new Map(technicians.map(user=>[Number(user.id),user.fullName]));
    const technicianWorkload=[...requests.reduce((map,item)=>{if(item.assignedToId){const key=Number(item.assignedToId);map.set(key,(map.get(key)||0)+(['RESOLVED','REJECTED','CANCELLED'].includes(item.status)?0:1));}return map;},new Map())].map(([userId,openRequests])=>({userId,name:technicianNames.get(userId)||'Former technician',openRequests})).sort((a,b)=>b.openRequests-a.openRequests);
    res.json({ stats: {
      total: requests.length, open: requests.filter(item => item.status === 'OPEN').length,
      assigned: requests.filter(item => item.status === 'ASSIGNED').length,
      inProgress: requests.filter(item => item.status === 'IN_PROGRESS').length,
      resolved: requests.filter(item => item.status === 'RESOLVED').length,
      urgent: requests.filter(item => item.priority === 'URGENT' && item.status !== 'RESOLVED').length,
      totalRepairCost: records.reduce((sum, record) => sum + Number(record.cost || 0), 0),
      completedRecords: records.filter(record => record.completedAt).length,
      partsRecorded: records.filter(record => record.partsUsed).length,
      averageRepairMinutes: resolved.length ? Math.round(resolved.reduce((sum, item) => sum + (new Date(item.resolvedAt) - new Date(item.createdAt)) / 60000, 0) / resolved.length) : null,
      technicianWorkload,
      repairCostByMonth: [...records.reduce((map,record)=>{const month=new Date(record.completedAt||record.createdAt).toISOString().slice(0,7);map.set(month,(map.get(month)||0)+Number(record.cost||0));return map;},new Map())].sort(([a],[b])=>a.localeCompare(b)).map(([month,cost])=>({month,cost:Number(cost.toFixed(2))})),
      budgetByCommunity
    } });
  } catch (error) { next(error); }
});

router.get('/:id/records', authenticate, communityScope, [param('id').isInt({ min: 1 })], allowOnly('query',[]), validate, async (req, res, next) => {
  try {
    const item = await MaintenanceRequest.findByPk(req.params.id);
    if (!scoped(req, item, res)) return;
    const records = await MaintenanceRecord.findAll({ where: { requestId: item.id }, include: [{ model: User, as: 'technician', attributes: ['id', 'fullName'] },{model:SparePartUsage,as:'inventoryParts',include:[{model:SparePart,as:'sparePart',attributes:['id','name','unit']}]}], order: [['createdAt', 'ASC']] });
    res.json({ records });
  } catch (error) { next(error); }
});

router.post('/', authenticate, [
  body('title').trim().isLength({ min: 1, max: 180 }), body('description').trim().isLength({ min: 1, max: 10000 }),
  body('waterPointId').isInt({ min: 1 }), body('priority').optional().isIn(['LOW', 'NORMAL', 'HIGH', 'URGENT']),
  body('clientOperationId').optional().isString().isLength({ min: 8, max: 100 })
], allowOnly('body', ['title', 'description', 'waterPointId', 'priority', 'clientOperationId']), validate, async (req, res, next) => {
  let transaction;
  try {
    transaction = await sequelize.transaction();
    if (req.body.clientOperationId) { const existing = await MaintenanceRequest.findOne({ where: { clientOperationId: req.body.clientOperationId }, transaction, lock: transaction.LOCK.UPDATE }); if (existing) { await transaction.rollback(); if (req.user.role !== 'ADMIN' && Number(existing.communityId) !== Number(req.user.communityId)) return res.status(409).json({ error: 'This operation ID was already used in another community.' }); return res.status(200).json({ request: existing, replayed: true }); } }
    const point = await WaterPoint.findByPk(req.body.waterPointId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!point) { await transaction.rollback(); return res.status(400).json({ error: 'Water point not found.' }); }
    if (req.user.role !== 'ADMIN' && Number(point.communityId) !== Number(req.user.communityId)) { await transaction.rollback(); return res.status(403).json({ error: 'You can only request maintenance for your community.' }); }
    const priority=req.body.priority || 'NORMAL';
    const slaHours={LOW:168,NORMAL:72,HIGH:24,URGENT:8}[priority];
    const item = await MaintenanceRequest.create({ title: req.body.title, description: req.body.description, waterPointId: point.id, priority, dueAt:new Date(Date.now()+slaHours*3600000), communityId: point.communityId, requestedById: req.user.id, clientOperationId: req.body.clientOperationId || null }, { transaction });
    await audit(req, 'CREATE', 'MaintenanceRequest', item.id, { priority: item.priority, communityId: item.communityId }, { transaction });
    await transaction.commit();
    await notifyCommunityStaff(item.communityId, item.priority === 'URGENT' ? 'Urgent maintenance request' : 'New maintenance request', `${item.title} was submitted for ${point.name}.`, `/maintenance/${item.id}`);
    res.status(201).json({ request: item });
  } catch (error) { if (transaction && !transaction.finished) await transaction.rollback(); if (error.name === 'SequelizeUniqueConstraintError' && req.body.clientOperationId) { const existing = await MaintenanceRequest.findOne({ where: { clientOperationId: req.body.clientOperationId } }); if (existing) return res.status(200).json({ request: existing, replayed: true }); } next(error); }
});

router.patch('/:id', authenticate, allow('ADMIN', 'COMMITTEE', 'TECHNICIAN'), [
  param('id').isInt({ min: 1 }), body('status').optional().isIn(['ASSIGNED', 'IN_PROGRESS', 'RESOLVED','REJECTED','CANCELLED']),
  body('assignedToId').optional().isInt({ min: 1 }), body('resolutionNotes').optional({ nullable: true }).isString().isLength({ max: 5000 })
  , body('reason').optional().trim().isLength({min:3,max:1000})
], allowOnly('body', ['status', 'assignedToId', 'resolutionNotes','reason']), validate, async (req, res, next) => {
  let transaction;
  let item, previous, previousAssigneeId, assignedUserId;
  try {
    transaction = await sequelize.transaction();
    item = await MaintenanceRequest.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!scoped(req, item, res)) { await transaction.rollback(); return; }
    previous = item.status; previousAssigneeId=item.assignedToId;
    const changes = {};
    if (req.body.assignedToId !== undefined) {
      if (req.user.role === 'TECHNICIAN') { await transaction.rollback(); return res.status(403).json({ error: 'Technicians cannot assign maintenance requests.' }); }
      if (!['OPEN','ASSIGNED'].includes(previous)) { await transaction.rollback(); return res.status(409).json({ error: 'Only open or assigned requests can be assigned or reassigned.' }); }
      const assignee = await User.findByPk(req.body.assignedToId, { transaction, lock: transaction.LOCK.UPDATE });
      if (!assignee || assignee.role !== 'TECHNICIAN' || !assignee.active || assignee.approvalStatus !== 'APPROVED' || Number(assignee.communityId) !== Number(item.communityId)) { await transaction.rollback(); return res.status(400).json({ error: 'Select an active, approved technician assigned to this community.' }); }
      changes.assignedToId = assignee.id;
      changes.status = 'ASSIGNED';
      assignedUserId = assignee.id;
    }
    if (req.body.status !== undefined) {
      if (req.body.status === 'ASSIGNED') { await transaction.rollback(); return res.status(400).json({ error: 'Assign a technician using assignedToId to move a request to ASSIGNED.' }); }
      const allowed = { OPEN: ['REJECTED','CANCELLED'], ASSIGNED: ['IN_PROGRESS','REJECTED','CANCELLED'], IN_PROGRESS: ['RESOLVED','CANCELLED'], RESOLVED: [] };
      if (!allowed[previous]?.includes(req.body.status)) { await transaction.rollback(); return res.status(409).json({ error: `Invalid maintenance transition: ${previous} to ${req.body.status}.` }); }
      if (['REJECTED','CANCELLED'].includes(req.body.status) && !req.body.reason) { await transaction.rollback(); return res.status(400).json({error:'Provide a reason for rejecting or cancelling this request.'}); }
      if (req.body.status === 'RESOLVED') {
        if (!((req.body.resolutionNotes || '').trim() || (item.resolutionNotes || '').trim())) { await transaction.rollback(); return res.status(400).json({ error: 'Meaningful resolution notes are required before resolving this request.' }); }
        changes.resolvedAt = new Date();
      }
      if (req.body.status === 'REJECTED') changes.rejectionReason=req.body.reason;
      if (req.body.status === 'CANCELLED') changes.cancellationReason=req.body.reason;
      changes.status = req.body.status;
    }
    if (req.body.resolutionNotes !== undefined) changes.resolutionNotes = req.body.resolutionNotes;
    if (!Object.keys(changes).length) { await transaction.rollback(); return res.status(400).json({ error: 'Provide a valid maintenance update.' }); }
    await item.update(changes, { transaction });
    if (item.status === 'IN_PROGRESS') {
      const point=await WaterPoint.findByPk(item.waterPointId,{transaction,lock:transaction.LOCK.UPDATE});
      if(point&&point.status==='OPERATIONAL'){await point.update({status:'MAINTENANCE',statusReason:`Maintenance request #${item.id} in progress`,statusChangedAt:new Date(),statusChangedById:req.user.id},{transaction});await audit(req,'WATER_POINT_STATUS_CHANGED','WaterPoint',point.id,{fromStatus:'OPERATIONAL',toStatus:'MAINTENANCE',maintenanceRequestId:item.id},{transaction});}
    }
    if (item.status === 'RESOLVED' || (item.status === 'CANCELLED' && previous === 'IN_PROGRESS')) {
      const point = await WaterPoint.findByPk(item.waterPointId, { transaction, lock: transaction.LOCK.UPDATE });
      const otherActive=await MaintenanceRequest.count({where:{waterPointId:item.waterPointId,id:{[Op.ne]:item.id},status:{[Op.notIn]:['RESOLVED','REJECTED','CANCELLED']}},transaction});
      if (point?.status === 'MAINTENANCE' && !otherActive) { const reason=item.status==='RESOLVED'?(item.resolutionNotes||'Maintenance request resolved'):(req.body.reason||'Maintenance request cancelled');await point.update({ status: 'OPERATIONAL',statusReason:reason,statusChangedAt:new Date(),statusChangedById:req.user.id,restorationConfirmedAt:new Date(),restorationConfirmedById:req.user.id }, { transaction }); await audit(req,'WATER_POINT_STATUS_CHANGED','WaterPoint',point.id,{fromStatus:'MAINTENANCE',toStatus:'OPERATIONAL',reason,maintenanceRequestId:item.id},{transaction}); }
    }
    const action = item.status === 'RESOLVED' ? 'MAINTENANCE_COMPLETED' : assignedUserId ? 'MAINTENANCE_ASSIGNED' : item.status !== previous ? 'UPDATE' : 'UPDATE';
    await audit(req, action, 'MaintenanceRequest', item.id, { fromStatus: previous, toStatus: item.status, previousAssigneeId, assignedToId: item.assignedToId }, { transaction });
    await transaction.commit();
  } catch (error) { if (transaction && !transaction.finished) await transaction.rollback(); return next(error); }

  try {
    if (item.status !== previous) {
      await notifyCreator(item, 'Maintenance request updated', `Your request “${item.title}” is now ${item.status.toLowerCase().replace('_', ' ')}.`);
      if (assignedUserId) await notifyUser(assignedUserId, 'Maintenance request assigned', `You have been assigned “${item.title}”.`, `/maintenance/${item.id}`);
    }
    res.json({ request: item });
  } catch (error) { next(error); }
});

router.post('/:id/records', authenticate, allow('ADMIN', 'COMMITTEE', 'TECHNICIAN'), [
  param('id').isInt({ min: 1 }), body('workDescription').trim().isLength({ min: 1, max: 10000 }),
  body('partsUsed').optional({ nullable: true }).isString().isLength({ max: 5000 }), body('cost').optional().isFloat({ min: 0 }),body('partsCost').optional().isFloat({min:0}),body('laborCost').optional().isFloat({min:0}),body('beforeStatus').optional().isIn(['OPERATIONAL','MAINTENANCE','INACTIVE','PERMANENTLY_CLOSED']),body('afterStatus').optional().isIn(['OPERATIONAL','MAINTENANCE','INACTIVE','PERMANENTLY_CLOSED']),
  body('notes').optional({ nullable: true }).isString().isLength({ max: 5000 }), body('completedAt').optional().isISO8601(), body('complete').optional().isBoolean(),body('inventoryUses').optional().isArray({max:20}),body('inventoryUses.*.sparePartId').if(body('inventoryUses').exists()).isInt({min:1}),body('inventoryUses.*.quantity').if(body('inventoryUses').exists()).isFloat({min:0.01,max:999999}),
  body('reportedProblem').optional({nullable:true}).isString().isLength({max:5000}),body('diagnosis').optional({nullable:true}).isString().isLength({max:5000}),body('requiredMaterials').optional({nullable:true}).isString().isLength({max:5000}),body('repairProcedure').optional({nullable:true}).isString().isLength({max:5000}),
  body('beforePhotos').optional().isArray({max:10}),body('beforePhotos.*').optional().isURL({require_protocol:true}),body('afterPhotos').optional().isArray({max:10}),body('afterPhotos.*').optional().isURL({require_protocol:true}),
  body('completionSignature').optional({nullable:true}).isString().isLength({max:2000}),body('downtimeMinutes').optional().isInt({min:0,max:1000000}),
  body('startLatitude').optional({nullable:true}).isFloat({min:-90,max:90}),body('startLongitude').optional({nullable:true}).isFloat({min:-180,max:180}),body('endLatitude').optional({nullable:true}).isFloat({min:-90,max:90}),body('endLongitude').optional({nullable:true}).isFloat({min:-180,max:180})
], allowOnly('body', ['workDescription', 'partsUsed', 'cost','partsCost','laborCost','beforeStatus','afterStatus', 'notes', 'completedAt', 'complete','inventoryUses','reportedProblem','diagnosis','requiredMaterials','repairProcedure','beforePhotos','afterPhotos','completionSignature','downtimeMinutes','startLatitude','startLongitude','endLatitude','endLongitude']), validate, async (req, res, next) => {
  let transaction;
  let item, record, completed = false;
  try {
    transaction = await sequelize.transaction();
    item = await MaintenanceRequest.findByPk(req.params.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!scoped(req, item, res)) { await transaction.rollback(); return; }
    if (item.status !== 'IN_PROGRESS') { await transaction.rollback(); return res.status(409).json({ error: 'Work records can only be added while the request is in progress.' }); }
    const completedAt = req.body.completedAt ? new Date(req.body.completedAt) : req.body.complete === true || req.body.complete === 'true' ? new Date() : null;
    if(completedAt && item.completionRecorded){await transaction.rollback();return res.status(409).json({error:'A completion record already exists for this request.'});}
    if(completedAt && !(req.body.notes||'').trim()){await transaction.rollback();return res.status(400).json({error:'Completion notes are required to complete repair work.'});}
    if (completedAt && (!Number.isFinite(completedAt.getTime()) || completedAt > new Date(Date.now() + 5 * 60 * 1000))) { await transaction.rollback(); return res.status(400).json({ error: 'Repair completion time must be valid and cannot be in the future.' }); }
    const uses=req.body.inventoryUses||[];
    const ids=uses.map(use=>Number(use.sparePartId));
    if(new Set(ids).size!==ids.length){await transaction.rollback();return res.status(400).json({error:'List each inventory item only once per repair record.'});}
    const lockedParts=[];
    for(const use of [...uses].sort((a,b)=>Number(a.sparePartId)-Number(b.sparePartId))){const part=await SparePart.findByPk(use.sparePartId,{transaction,lock:transaction.LOCK.UPDATE});if(!part||Number(part.communityId)!==Number(item.communityId)){await transaction.rollback();return res.status(400).json({error:'Every inventory part must belong to this maintenance request community.'});}if(Number(part.quantity)<Number(use.quantity)){await transaction.rollback();return res.status(409).json({error:`Not enough stock for ${part.name}.`});}lockedParts.push({part,quantity:Number(use.quantity),unitCost:Number(part.unitCost)});}
    const inventoryPartsCost=lockedParts.reduce((sum,use)=>sum+use.quantity*use.unitCost,0);
    const partsCost=Number(req.body.partsCost||0)+inventoryPartsCost,laborCost=Number(req.body.laborCost||0),splitCostsProvided=req.body.partsCost!==undefined||req.body.laborCost!==undefined||uses.length>0;
    if(req.body.cost!==undefined&&Number(req.body.cost)>0&&splitCostsProvided&&Math.abs(Number(req.body.cost)-(partsCost+laborCost))>0.005){await transaction.rollback();return res.status(400).json({error:'Total repair cost must equal parts cost plus labor cost.'});}
    const cost=uses.length?partsCost+laborCost:req.body.cost==null?partsCost+laborCost:Number(req.body.cost);
    const jobCardNumber=`JC-${String(item.id).padStart(4,'0')}-${Date.now().toString(36).toUpperCase()}`;
    record = await MaintenanceRecord.create({ workDescription: req.body.workDescription, partsUsed: req.body.partsUsed || null, cost,partsCost,laborCost,beforeStatus:req.body.beforeStatus||null,afterStatus:req.body.afterStatus||null, notes: req.body.notes || null, completedAt, requestId: item.id, technicianId: req.user.id,
      jobCardNumber, reportedProblem:req.body.reportedProblem||null, diagnosis:req.body.diagnosis||null, requiredMaterials:req.body.requiredMaterials||null, repairProcedure:req.body.repairProcedure||null,
      beforePhotos:req.body.beforePhotos||null, afterPhotos:req.body.afterPhotos||null, completionSignature:req.body.completionSignature||null, downtimeMinutes:req.body.downtimeMinutes??null,
      startLatitude:req.body.startLatitude??null, startLongitude:req.body.startLongitude??null, endLatitude:req.body.endLatitude??null, endLongitude:req.body.endLongitude??null
    }, { transaction });
    for(const use of lockedParts){await use.part.update({quantity:Number(use.part.quantity)-use.quantity},{transaction});await SparePartUsage.create({maintenanceRecordId:record.id,sparePartId:use.part.id,quantity:use.quantity,unitCost:use.unitCost,totalCost:Number((use.quantity*use.unitCost).toFixed(2))},{transaction});await audit(req,'SPARE_PART_USED','SparePart',use.part.id,{maintenanceRecordId:record.id,quantity:use.quantity,remaining:Number(use.part.quantity)-use.quantity},{transaction});}
    completed = Boolean(completedAt);
    if (completed) {
      await item.update({ status: 'RESOLVED', resolvedAt: completedAt, completionRecorded:true,resolutionNotes: req.body.notes }, { transaction });
      const point = await WaterPoint.findByPk(item.waterPointId, { transaction, lock: transaction.LOCK.UPDATE });
      const otherActive=await MaintenanceRequest.count({where:{waterPointId:item.waterPointId,id:{[Op.ne]:item.id},status:{[Op.notIn]:['RESOLVED','REJECTED','CANCELLED']}},transaction});
      if (point?.status === 'MAINTENANCE' && !otherActive) { await point.update({ status: 'OPERATIONAL',statusReason:req.body.notes,statusChangedAt:completedAt,statusChangedById:req.user.id,restorationConfirmedAt:completedAt,restorationConfirmedById:req.user.id }, { transaction }); await audit(req,'WATER_POINT_STATUS_CHANGED','WaterPoint',point.id,{fromStatus:'MAINTENANCE',toStatus:'OPERATIONAL',reason:req.body.notes,maintenanceRequestId:item.id},{transaction}); }
    }
    await audit(req, completed ? 'MAINTENANCE_COMPLETED' : 'MAINTENANCE_WORK_RECORDED', completed ? 'MaintenanceRequest' : 'MaintenanceRecord', completed ? item.id : record.id, { recordId: record.id, requestId: item.id, cost: record.cost, partsRecorded: Boolean(record.partsUsed), completed }, { transaction });
    await transaction.commit();
  } catch (error) { if (transaction && !transaction.finished) await transaction.rollback(); return next(error); }

  try {
    if (completed) await notifyCreator(item, 'Maintenance completed', `Repair work for “${item.title}” has been completed.`);
    res.status(201).json({ record, request: item });
  } catch (error) { next(error); }
});

// Supervisor approval of a completed job card.
router.post('/records/:recordId/approve', authenticate, allow('ADMIN', 'COMMITTEE'), [param('recordId').isInt({ min: 1 }), body('notes').optional({ nullable: true }).isString().isLength({ max: 5000 }), body('qualityInspection').optional().custom(v => v === undefined || (v && typeof v === 'object' && !Array.isArray(v)))], allowOnly('body', ['notes', 'qualityInspection']), validate, async (req, res, next) => {
  const transaction = await sequelize.transaction();
  try {
    const record = await MaintenanceRecord.findByPk(req.params.recordId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!record) { await transaction.rollback(); return res.status(404).json({ error: 'Work record not found.' }); }
    const item = await MaintenanceRequest.findByPk(record.requestId, { transaction });
    if (!scoped(req, item, res)) { await transaction.rollback(); return; }
    if (!record.completedAt) { await transaction.rollback(); return res.status(409).json({ error: 'Only completed work can be approved.' }); }
    if (record.supervisorApprovedAt) { await transaction.rollback(); return res.status(409).json({ error: 'This job card is already approved.' }); }
    if (Number(record.technicianId) === Number(req.user.id)) { await transaction.rollback(); return res.status(400).json({ error: 'A different supervisor must approve this job card.' }); }
    await record.update({ supervisorApprovedById: req.user.id, supervisorApprovedAt: new Date(), supervisorNotes: req.body.notes || null, qualityInspection: req.body.qualityInspection || null }, { transaction });
    await audit(req, 'JOB_CARD_APPROVED', 'MaintenanceRecord', record.id, { requestId: record.requestId }, { transaction });
    await transaction.commit();
    res.json({ record });
  } catch (err) { if (!transaction.finished) await transaction.rollback(); next(err); }
});

// Technician availability calendar (assigned open work).
router.get('/technician-availability', authenticate, allow('ADMIN', 'COMMITTEE'), allowOnly('query', []), async (req, res, next) => {
  try {
    const where = { status: { [Op.in]: ['ASSIGNED', 'IN_PROGRESS'] } };
    if (req.user.role === 'COMMITTEE' && req.user.communityId) where.communityId = req.user.communityId;
    const requests = await MaintenanceRequest.findAll({ where, include: [{ model: User, as: 'assignedTo', attributes: ['id', 'fullName'] }, { model: WaterPoint, as: 'waterPoint', attributes: ['id', 'name'] }], order: [['dueAt', 'ASC']] });
    res.json({ availability: requests.map(r => ({ id: r.id, title: r.title, technician: r.assignedTo?.fullName || 'Unassigned', waterPoint: r.waterPoint?.name || '', status: r.status, dueAt: r.dueAt })) });
  } catch (err) { next(err); }
});

// Equipment downtime summary.
router.get('/downtime', authenticate, communityScope, allowOnly('query', []), async (req, res, next) => {
  try {
    const where = req.user.role === 'ADMIN' ? {} : { communityId: req.communityId };
    const records = await MaintenanceRecord.findAll({ where, attributes: ['downtimeMinutes', 'requestId', 'completedAt'] });
    const total = records.reduce((s, r) => s + Number(r.downtimeMinutes || 0), 0);
    res.json({ downtime: { totalMinutes: total, recordCount: records.length, averageMinutes: records.length ? Math.round(total / records.length) : 0 } });
  } catch (err) { next(err); }
});

// GET /api/maintenance/technician-performance — technician performance reports (ADMIN, COMMITTEE)
router.get('/technician-performance', authenticate, allow('ADMIN', 'COMMITTEE'), communityScope, [
  query('from').optional().isISO8601(),
  query('to').optional().isISO8601()
], allowOnly('query', ['from', 'to']), validate, async (req, res, next) => {
  try {
    const where = req.user.role === 'ADMIN' ? {} : { communityId: req.communityId };
    const from = req.query.from ? new Date(req.query.from) : new Date(Date.now() - 365 * 86400000);
    const to = req.query.to ? new Date(req.query.to) : new Date();
    to.setHours(23, 59, 59, 999);
    if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || from > to) {
      return res.status(400).json({ error: 'Choose a valid report date range.' });
    }
    const requests = await MaintenanceRequest.findAll({
      where: { ...where, createdAt: { [Op.between]: [from, to] } },
      attributes: ['id', 'status', 'priority', 'createdAt', 'resolvedAt', 'assignedToId', 'communityId'],
      include: [{ model: User, as: 'assignedTo', attributes: ['id', 'fullName', 'role'] }]
    });
    const records = await MaintenanceRecord.findAll({
      where: { ...where, completedAt: { [Op.between]: [from, to] } },
      attributes: ['id', 'requestId', 'cost', 'completedAt', 'technicianId', 'partsUsed'],
      include: [{ model: User, as: 'technician', attributes: ['id', 'fullName'] }]
    });
    // Aggregate by technician
    const byTech = new Map();
    for (const req of requests) {
      const tid = req.assignedToId;
      if (!tid) continue;
      const key = Number(tid);
      if (!byTech.has(key)) byTech.set(key, { technicianId: key, name: req.assignedTo?.fullName || 'Unassigned', assigned: 0, resolved: 0, inProgress: 0, open: 0, avgResolutionMinutes: null, totalCost: 0, records: 0 });
      const t = byTech.get(key);
      t.assigned++;
      if (req.status === 'RESOLVED') t.resolved++;
      else if (req.status === 'IN_PROGRESS') t.inProgress++;
      else if (req.status === 'OPEN') t.open++;
      if (req.resolvedAt && req.createdAt) {
        const mins = Math.round((new Date(req.resolvedAt) - new Date(req.createdAt)) / 60000);
        t.avgResolutionMinutes = t.avgResolutionMinutes === null ? mins : Math.round((t.avgResolutionMinutes + mins) / 2);
      }
    }
    for (const rec of records) {
      const tid = rec.technicianId;
      if (!tid || !byTech.has(Number(tid))) continue;
      const t = byTech.get(Number(tid));
      t.totalCost += Number(rec.cost || 0);
      t.records++;
    }
    const performance = Array.from(byTech.values()).sort((a, b) => b.assigned - a.assigned);
    res.json({ range: { from, to }, performance });
  } catch (e) { next(e); }
});

module.exports = router;
