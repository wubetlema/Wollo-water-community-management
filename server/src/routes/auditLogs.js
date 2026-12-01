const router = require('express').Router();
const { query } = require('express-validator');
const { Op } = require('sequelize');
const { AuditLog, User } = require('../models');
const { authenticate, allow } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { allowOnly } = require('../middleware/requestShape');

router.get('/', authenticate, allow('ADMIN'), [
  query('action').optional().isString().isLength({min:1,max:100}),
  query('entityType').optional().isString().isLength({min:1,max:80}),
  query('userId').optional().isInt({min:1}),
  query('from').optional().isISO8601(), query('to').optional().isISO8601(),
  query('limit').optional().isInt({min:1,max:200}), query('offset').optional().isInt({min:0,max:100000})
], allowOnly('query',['action','entityType','userId','from','to','limit','offset']), validate, async (req,res,next) => {
  try {
    const where={};
    for(const key of ['action','entityType']) if(req.query[key]) where[key]=req.query[key];
    if(req.query.userId) where.userId=Number(req.query.userId);
    if(req.query.from||req.query.to){
      const from=req.query.from?new Date(req.query.from):new Date(0), to=req.query.to?new Date(req.query.to):new Date();
      if(from>to)return res.status(400).json({error:'The from date must be earlier than or equal to the to date.'});
      where.createdAt={[Op.between]:[from,to]};
    }
    const limit=Number(req.query.limit||100),offset=Number(req.query.offset||0);
    const {rows:logs,count}=await AuditLog.findAndCountAll({where,include:[{model:User,as:'user',attributes:['id','fullName','email','role']}],order:[['createdAt','DESC']],limit,offset});
    res.json({logs,pagination:{limit,offset,total:count}});
  }catch(error){next(error)}
});

// GET /api/audit-logs/dashboard — advanced audit dashboard statistics (ADMIN only)
router.get('/dashboard', authenticate, allow('ADMIN'), [
  query('from').optional().isISO8601(),
  query('to').optional().isISO8601()
], allowOnly('query', ['from', 'to']), validate, async (req, res, next) => {
  try {
    const from = req.query.from ? new Date(req.query.from) : new Date(Date.now() - 365 * 86400000);
    const to = req.query.to ? new Date(req.query.to) : new Date();
    to.setHours(23, 59, 59, 999);
    if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || from > to) {
      return res.status(400).json({ error: 'Choose a valid report date range.' });
    }
    const where = { createdAt: { [Op.between]: [from, to] } };
    const logs = await AuditLog.findAll({ where, attributes: ['id', 'action', 'entityType', 'entityId', 'userId', 'details', 'ipAddress', 'createdAt'], order: [['createdAt', 'DESC']] });
    const total = logs.length;
    const byAction = {};
    for (const log of logs) { byAction[log.action] = (byAction[log.action] || 0) + 1; }
    const byEntity = {};
    for (const log of logs) { byEntity[log.entityType] = (byEntity[log.entityType] || 0) + 1; }
    const byDay = {};
    for (const log of logs) {
      const day = new Date(log.createdAt).toISOString().slice(0, 10);
      byDay[day] = (byDay[day] || 0) + 1;
    }
    const topUsers = {};
    for (const log of logs) {
      if (!log.userId) continue;
      topUsers[log.userId] = (topUsers[log.userId] || 0) + 1;
    }
    const userIds = Object.keys(topUsers).map(Number);
    const users = userIds.length ? await User.findAll({ where: { id: { [Op.in]: userIds } }, attributes: ['id', 'fullName', 'email', 'role'] }) : [];
    const userMap = new Map(users.map(u => [Number(u.id), u]));
    const topUserList = Object.entries(topUsers).map(([uid, count]) => ({ userId: Number(uid), count, ...(userMap.get(Number(uid)) ? { fullName: userMap.get(Number(uid)).fullName, email: userMap.get(Number(uid)).email, role: userMap.get(Number(uid)).role } : {}) })).sort((a, b) => b.count - a.count).slice(0, 10);
    res.json({ range: { from, to }, stats: { total, byAction, byEntity, byDay, topUsers: topUserList } });
  } catch (error) { next(error); }
});

module.exports=router;
