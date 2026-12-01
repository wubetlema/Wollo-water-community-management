const router = require('express').Router();
const crypto = require('node:crypto');
const { Op } = require('sequelize');
const { body } = require('express-validator');
const { User, WaterPoint, CommunityReport, sequelize } = require('../models');
const validate = require('../middleware/validate');
const { allowOnly } = require('../middleware/requestShape');
const ipRateLimit = require('../middleware/ipRateLimit');
const audit = require('../utils/audit');
const notifyUser = require('../utils/notify');
const sendSms = require('../utils/sendSms');

const inboundLimit = ipRateLimit({ windowMs: 60 * 60 * 1000, max: 120, namespace: 'sms-inbound', message: 'Too many incoming SMS requests.' });

function secureTokenMatches(req) {
  const configured = process.env.SMS_WEBHOOK_TOKEN || '';
  const supplied = String(req.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const a = Buffer.from(configured);
  const b = Buffer.from(supplied);
  return configured.length >= 32 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

function digits(value) { return String(value || '').replace(/\D/g, ''); }

async function resolveReporter(phone) {
  const phoneDigits = digits(phone);
  if (phoneDigits.length < 9) return null;
  const normalizedPhone = sequelize.fn('REPLACE',sequelize.fn('REPLACE',sequelize.fn('REPLACE',sequelize.fn('REPLACE',sequelize.fn('REPLACE',sequelize.col('phone'),' ',''),'-',''),'(',''),')',''),'+','');
  return User.findOne({where:{active:true,approvalStatus:'APPROVED',[Op.and]:sequelize.where(normalizedPhone,phoneDigits)},attributes:['id','fullName','phone','communityId']});
}

async function createReportFromMessage({ phone, message, req }) {
  const user = await resolveReporter(phone);
  if (!user?.communityId) return { status: 403, error: 'The phone number is not linked to an approved community account.' };
  const match = String(message || '').trim().match(/^REPORT(?:\s+(\d+))?\s+([\s\S]{4,1000})$/i);
  if (!match) return { status: 400, error: 'Use: REPORT [water-point-id] short description of the problem.' };
  const waterPointId = match[1] ? Number(match[1]) : null;
  const description = match[2].trim();
  let point = null;
  if (waterPointId) {
    point = await WaterPoint.findByPk(waterPointId);
    if (!point || Number(point.communityId) !== Number(user.communityId)) return { status: 400, error: 'The water point was not found in your community.' };
  }
  const transaction = await sequelize.transaction();
  let report;
  const type=/shortage|dry|no water/i.test(description)?'SHORTAGE':'OTHER';
  const title=description.slice(0,180);
  const duplicateKey=crypto.createHash('sha256').update([user.communityId,type,waterPointId||'',title.toLowerCase(),new Date().toISOString().slice(0,10)].join('|')).digest('hex');
  try {
    const duplicate=await CommunityReport.findOne({where:{duplicateKey},transaction,lock:transaction.LOCK.UPDATE});
    if(duplicate){await transaction.rollback();return{status:200,reportId:duplicate.id,duplicate:true,replyMessage:`Wollo Water: report ${duplicate.id} was already received today.`};}
    report = await CommunityReport.create({
      title, description, type,
      priority: /urgent|emergency|danger/i.test(description) ? 'URGENT' : 'NORMAL',
      communityId: user.communityId, reporterId: user.id, reporterName: user.fullName, reporterPhone: user.phone,
      waterPointId: point?.id || null,duplicateKey
    }, { transaction });
    await audit({ ...req, user }, 'REPORT_RECEIVED_BY_SMS', 'CommunityReport', report.id, { channel: 'SMS', waterPointId: point?.id || null }, { transaction });
    await transaction.commit();
  } catch (error) {
    if (!transaction.finished) await transaction.rollback();
    if(error.name==='SequelizeUniqueConstraintError'){const prior=await CommunityReport.findOne({where:{duplicateKey}});if(prior)return{status:200,reportId:prior.id,duplicate:true,replyMessage:`Wollo Water: report ${prior.id} was already received today.`};}
    throw error;
  }
  const staff = await User.findAll({ where: { communityId: user.communityId, role: 'COMMITTEE', active: true, approvalStatus: 'APPROVED' }, attributes: ['id'] });
  for (const member of staff) await notifyUser(member.id, 'New community SMS report', `Report #${report.id}: ${report.title}`, '/reports');
  const replyMessage=`Wollo Water: report ${report.id} received. Thank you.`;
  await sendSms(user.phone,replyMessage);
  return { status: 201, reportId: report.id, replyMessage };
}

router.post('/sms/inbound', inboundLimit, [body('from').isString().isLength({ min: 8, max: 40 }), body('text').isString().isLength({ min: 1, max: 1200 })], allowOnly('body', ['from', 'text']), validate, async (req, res, next) => {
  if (!secureTokenMatches(req)) return res.status(401).json({ error: 'Invalid SMS gateway credentials.' });
  try {
    const result = await createReportFromMessage({ phone: req.body.from, message: req.body.text, req });
    res.status(result.status).json(result);
  } catch (error) { next(error); }
});

router.post('/ussd', inboundLimit, [body('phoneNumber').isString().isLength({ min: 8, max: 40 }), body('text').optional({ nullable: true }).isString().isLength({ max: 1200 })], allowOnly('body', ['phoneNumber', 'text', 'sessionId', 'serviceCode']), validate, async (req, res, next) => {
  if (!secureTokenMatches(req)) return res.status(401).type('text/plain').send('END Invalid gateway credentials.');
  const text = String(req.body.text || '').trim();
  if (!text) return res.type('text/plain').send('CON Wollo Water\n1. Report a water problem');
  if (text === '1') return res.type('text/plain').send('CON Enter the water point ID and issue separated by *\nExample: 4*Pump is broken');
  const match = text.match(/^1\*(\d+)\*([\s\S]{4,1000})$/);
  if (!match) return res.type('text/plain').send('END Invalid choice. Dial again to submit a report.');
  try {
    const result = await createReportFromMessage({ phone: req.body.phoneNumber, message: `REPORT ${match[1]} ${match[2]}`, req });
    res.type('text/plain').send(result.status === 201 ? `END ${result.replyMessage}` : `END ${result.error}`);
  } catch (error) { next(error); }
});

module.exports = router;
