const router=require('express').Router();
const {Op}=require('sequelize');
const {WaterPoint,WaterLevelMeasurement,WaterQualityInspection,DistributionSchedule,DistributionRecord,CommunityReport,MaintenanceRequest,MaintenanceRecord,Announcement}=require('../models');
const {authenticate}=require('../middleware/auth');
const {communityScope}=require('../middleware/scope');
const {query}=require('express-validator');
const validate=require('../middleware/validate');
const {allowOnly}=require('../middleware/requestShape');
const {buildWaterForecast}=require('../utils/waterForecast');

router.get('/forecast',authenticate,communityScope,allowOnly('query',[]),async(req,res,next)=>{
  try{
    const scope=req.user.role==='ADMIN'?{}:{communityId:req.communityId};
    const points=await WaterPoint.findAll({where:scope,attributes:['id','name','status','lowWaterThresholdPercent','communityId'],include:[{model:require('../models').Community,as:'community',attributes:['name']}]});
    const ids=points.map(point=>point.id);
    const since=new Date(Date.now()-365*86400000);
    const measurements=ids.length?await WaterLevelMeasurement.findAll({where:{waterPointId:{[Op.in]:ids},measuredAt:{[Op.gte]:since}},attributes:['waterPointId','waterLevelPercent','measuredAt'],order:[['measuredAt','ASC']]}):[];
    const grouped=new Map();for(const row of measurements){const id=Number(row.waterPointId);if(!grouped.has(id))grouped.set(id,[]);grouped.get(id).push(row);}
    const forecasts=points.map(point=>{
      const rows=grouped.get(Number(point.id))||[];
      return {id:point.id,name:point.name,community:point.community?.name,status:point.status,thresholdPercent:point.lowWaterThresholdPercent,...buildWaterForecast(rows,point.lowWaterThresholdPercent)};
    });
    res.json({method:'Linear regression on manual measurements from the last 365 days. Historical accuracy uses rolling-origin evaluation: each later reading is predicted using only earlier readings. MAE/RMSE are percentage points. The 95% prediction interval is an approximate individual-reading interval under independent, normally distributed residuals; it is not a probability of shortage or a safety assessment.',generatedAt:new Date(),forecasts});
  }catch(error){next(error);}
});

router.get('/analytics',authenticate,communityScope,[query('from').optional().isISO8601(),query('to').optional().isISO8601(),query('communityId').optional().isInt({min:1})],allowOnly('query',['from','to','communityId']),validate,async(req,res,next)=>{
  try{
    const start=req.query.from?new Date(req.query.from):new Date(new Date().getFullYear(),new Date().getMonth()-5,1);
    const end=req.query.to?new Date(req.query.to):new Date();end.setHours(23,59,59,999);
    if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||start>end)return res.status(400).json({error:'Choose a valid report date range.'});
    const scope=req.user.role==='ADMIN'?{}:{communityId:req.communityId};
    if(req.user.role==='ADMIN'&&req.query.communityId)scope.communityId=Number(req.query.communityId);
    const date={ [Op.gte]:start,[Op.lte]:end };
    const [points,reports,requests,measurements,inspections,schedules]=await Promise.all([
      WaterPoint.findAll({where:scope,attributes:['id','status','communityId']}),
      CommunityReport.findAll({where:{...scope,createdAt:date},attributes:['status','priority','createdAt']}),
      MaintenanceRequest.findAll({where:{...scope,createdAt:date},attributes:['id','status','priority','createdAt','resolvedAt']}),
      WaterLevelMeasurement.findAll({where:{measuredAt:date,...(scope.communityId?{waterPointId:{[Op.in]:await WaterPoint.findAll({where:scope,attributes:['id'],raw:true}).then(rows=>rows.map(p=>p.id))}}:{})},attributes:['waterPointId','waterLevelPercent','measuredAt']}),
      WaterQualityInspection.findAll({where:{...scope,testDate:date},attributes:['assessment','testDate']}),
      DistributionSchedule.findAll({where:{...scope,startsAt:date},include:[{association:'records',attributes:['distributedLitres','householdCount']},{association:'waterPoint',attributes:['name']}],attributes:['id','groupName','startsAt','status','householdCount']})
    ]);
    const byMonth=new Map();const monthKey=d=>{const x=new Date(d);return `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}`};
    for(const schedule of schedules){const key=monthKey(schedule.startsAt);if(!byMonth.has(key))byMonth.set(key,{month:key,plannedHouseholds:0,householdsServed:0,litres:0,completed:0});const row=byMonth.get(key);row.plannedHouseholds+=Number(schedule.householdCount||0);row.householdsServed+=schedule.records.reduce((n,r)=>n+Number(r.householdCount||0),0);row.litres+=schedule.records.reduce((n,r)=>n+Number(r.distributedLitres||0),0);if(schedule.status==='COMPLETED')row.completed++;}
    const levelMonths=new Map();for(const measurement of measurements){const key=monthKey(measurement.measuredAt);if(!levelMonths.has(key))levelMonths.set(key,{month:key,sum:0,count:0});const row=levelMonths.get(key);row.sum+=Number(measurement.waterLevelPercent);row.count++;}
    const waterLevelsByMonth=[...levelMonths.values()].map(row=>({month:row.month,averagePercent:Math.round(row.sum/row.count)})).sort((a,b)=>a.month.localeCompare(b.month));
    const coverage={plannedHouseholds:schedules.reduce((n,s)=>n+Number(s.householdCount||0),0),householdsServed:schedules.reduce((n,s)=>n+s.records.reduce((x,r)=>x+Number(r.householdCount||0),0),0)};
    coverage.completionPercentage=coverage.plannedHouseholds?Math.round(coverage.householdsServed/coverage.plannedHouseholds*100):null;
    const repairRecords=requests.length?await MaintenanceRecord.findAll({where:{requestId:requests.map(r=>r.id)},attributes:['cost','completedAt']}):[];
    res.json({range:{from:start,to:end},summary:{waterPoints:points.length,operational:points.filter(p=>p.status==='OPERATIONAL').length,maintenancePoints:points.filter(p=>p.status==='MAINTENANCE').length,inactive:points.filter(p=>p.status==='INACTIVE').length,complaints:reports.length,openComplaints:reports.filter(r=>r.status!=='RESOLVED').length,urgentMaintenance:requests.filter(r=>r.priority==='URGENT'&&r.status!=='RESOLVED').length,maintenanceRequests:requests.length,repairCost:repairRecords.reduce((n,r)=>n+Number(r.cost||0),0),waterQualityTests:inspections.length,unsafeWaterTests:inspections.filter(i=>i.assessment==='UNSAFE').length,householdCoverage:coverage},distributionByMonth:[...byMonth.values()].sort((a,b)=>a.month.localeCompare(b.month)),waterLevels:measurements.map(m=>({waterPointId:m.waterPointId,date:m.measuredAt,value:m.waterLevelPercent})),waterLevelsByMonth,waterPointStatus:{operational:points.filter(p=>p.status==='OPERATIONAL').length,maintenance:points.filter(p=>p.status==='MAINTENANCE').length,inactive:points.filter(p=>p.status==='INACTIVE').length},complaintsByStatus:{open:reports.filter(r=>r.status==='OPEN').length,underReview:reports.filter(r=>r.status==='UNDER_REVIEW').length,assigned:reports.filter(r=>r.status==='ASSIGNED').length,resolved:reports.filter(r=>r.status==='RESOLVED').length},maintenanceByStatus:{open:requests.filter(r=>r.status==='OPEN').length,assigned:requests.filter(r=>r.status==='ASSIGNED').length,inProgress:requests.filter(r=>r.status==='IN_PROGRESS').length,resolved:requests.filter(r=>r.status==='RESOLVED').length}});
  }catch(e){next(e)}
});

router.get('/',authenticate,communityScope,allowOnly('query',[]),async(req,res,next)=>{
  try{
    const scope=req.user.role==='ADMIN'?{}:{communityId:req.communityId};
    const now=new Date(),dayStart=new Date(now);dayStart.setHours(0,0,0,0);const dayEnd=new Date(dayStart);dayEnd.setDate(dayEnd.getDate()+1);
    const monthStart=new Date(now.getFullYear(),now.getMonth(),1);
    const scopedPointIds=(await WaterPoint.findAll({where:scope,attributes:['id'],raw:true})).map(point=>point.id);
    const [points,measured,openReports,maintenanceRows,todaySchedules,completedDistributions,allRecords,monthlyRecords,announcements]=await Promise.all([
      WaterPoint.findAll({where:scope,attributes:['id','status','waterLevelPercent','lowWaterThresholdPercent']}),
      WaterLevelMeasurement.findAll({where:{waterPointId:{[Op.in]:scopedPointIds}},attributes:['waterPointId'],group:['waterPointId'],raw:true}),
      CommunityReport.count({where:{...scope,status:{[Op.ne]:'RESOLVED'}}}),
      MaintenanceRequest.findAll({where:scope,attributes:['id','priority','status','createdAt','resolvedAt']}),
      DistributionSchedule.count({where:{...scope,status:{[Op.ne]:'CANCELLED'},startsAt:{[Op.lt]:dayEnd},endsAt:{[Op.gt]:dayStart}}}),
      DistributionSchedule.count({where:{...scope,status:'COMPLETED'}}),
      DistributionRecord.findAll({attributes:['distributedLitres','householdCount'],include:[{association:'schedule',where:scope,attributes:[]}]}),
      DistributionRecord.findAll({attributes:['distributedLitres','householdCount'],where:{recordedAt:{[Op.gte]:monthStart,[Op.lte]:now}},include:[{association:'schedule',where:scope,attributes:[]}]}),
      Announcement.count({where:{...scope,publishedAt:{[Op.lte]:now}}})
    ]);
    const measuredIds=new Set(measured.map(m=>Number(m.waterPointId)));
    const operationalPoints=points.filter(p=>p.status==='OPERATIONAL').length;
    const maintenancePoints=points.filter(p=>p.status==='MAINTENANCE').length;
    const lowWaterPoints=points.filter(p=>measuredIds.has(Number(p.id))&&p.waterLevelPercent!=null&&Number(p.waterLevelPercent)<=Number(p.lowWaterThresholdPercent)).length;
    const urgentMaintenance=maintenanceRows.filter(m=>m.priority==='URGENT'&&m.status!=='RESOLVED').length;
    const resolved=maintenanceRows.filter(m=>m.status==='RESOLVED'&&m.resolvedAt);
    const averageRepairMinutes=resolved.length?Math.round(resolved.reduce((sum,m)=>sum+(new Date(m.resolvedAt)-new Date(m.createdAt))/60000,0)/resolved.length):null;
    const totals=records=>records.reduce((sum,r)=>({litres:sum.litres+Number(r.distributedLitres||0),households:sum.households+Number(r.householdCount||0),records:sum.records+1}),{litres:0,households:0,records:0});
    const allTotals=totals(allRecords),monthlyTotals=totals(monthlyRecords);
    res.json({summary:{waterPoints:points.length,operationalPoints,nonOperationalPoints:points.length-operationalPoints,maintenancePoints,lowWaterPoints,openReports,maintenanceRequests:maintenanceRows.filter(m=>m.status!=='RESOLVED').length,urgentMaintenance,todaySchedules,completedDistributions,householdsServed:allTotals.households,averageRepairMinutes,monthlyDistribution:{litres:monthlyTotals.litres,households:monthlyTotals.households,records:monthlyTotals.records},announcements}});
  }catch(e){next(e)}
});
module.exports=router;
