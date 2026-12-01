const router=require('express').Router();
const {body,param}=require('express-validator');
const {Op}=require('sequelize');
const {sequelize,Announcement,Community,User}=require('../models');
const {authenticate,allow}=require('../middleware/auth');
const {communityScope}=require('../middleware/scope');
const validate=require('../middleware/validate');
const audit=require('../utils/audit');
const notifyUser=require('../utils/notify');
const {allowOnly}=require('../middleware/requestShape');

async function notifyCommunity(communityId,title,message,link='/announcements'){
  const users=await User.findAll({where:{communityId,active:true,approvalStatus:'APPROVED'},attributes:['id']});
  for(const user of users)await notifyUser(user.id,title,message,link);
}

router.get('/',authenticate,communityScope,allowOnly('query',[]),async(req,res,next)=>{
  try{
    const where=req.user.role==='ADMIN'?{}:{communityId:req.communityId};
    const now=new Date();
    where.publishedAt={[Op.lte]:now};
    where[Op.or]=[{expiresAt:null},{expiresAt:{[Op.gt]:now}}];
    res.json({announcements:await Announcement.findAll({where,include:[{model:Community,as:'community',attributes:['id','name']},{model:User,as:'author',attributes:['id','fullName']}],order:[['publishedAt','DESC']]})});
  }catch(error){next(error)}
});

router.post('/',authenticate,allow('ADMIN','COMMITTEE'),[
  body('title').trim().isLength({min:1,max:180}),body('body').trim().isLength({min:1,max:10000}),
  body('category').optional().isIn(['SERVICE_UPDATE','COMMUNITY_UPDATE','REMINDER']),body('communityId').optional().isInt({min:1})
],allowOnly('body',['title','body','category','communityId']),validate,async(req,res,next)=>{
  let transaction,item;
  try{
    transaction=await sequelize.transaction();
    const communityId=req.user.role==='ADMIN'?req.body.communityId:req.user.communityId;
    if(!communityId){await transaction.rollback();return res.status(400).json({error:'communityId is required for an administrator.'});}
    const community=await Community.findByPk(communityId,{transaction});
    if(!community){await transaction.rollback();return res.status(400).json({error:'Community not found.'});}
    item=await Announcement.create({title:req.body.title,body:req.body.body,category:req.body.category||'COMMUNITY_UPDATE',communityId,authorId:req.user.id},{transaction});
    await audit(req,'ANNOUNCEMENT_PUBLISHED','Announcement',item.id,{communityId,category:item.category},{transaction});
    await transaction.commit();
  }catch(error){if(transaction&&!transaction.finished)await transaction.rollback();return next(error)}
  try{await notifyCommunity(item.communityId,'Community announcement',item.title);res.status(201).json({announcement:item});}
  catch(error){next(error)}
});

router.patch('/:id',authenticate,allow('ADMIN','COMMITTEE'),[
  param('id').isInt({min:1}),body('title').optional().trim().isLength({min:1,max:180}),body('body').optional().trim().isLength({min:1,max:10000}),
  body('category').optional().isIn(['SERVICE_UPDATE','COMMUNITY_UPDATE','REMINDER']),body('publishedAt').optional().isISO8601(),body('expiresAt').optional({nullable:true}).isISO8601()
],allowOnly('body',['title','body','category','publishedAt','expiresAt']),validate,async(req,res,next)=>{
  let transaction,item;
  try{
    transaction=await sequelize.transaction();
    item=await Announcement.findByPk(req.params.id,{transaction,lock:transaction.LOCK.UPDATE});
    if(!item){await transaction.rollback();return res.status(404).json({error:'Announcement not found.'});}
    if(req.user.role!=='ADMIN'&&Number(item.communityId)!==Number(req.user.communityId)){await transaction.rollback();return res.status(403).json({error:'You can only manage your community announcements.'});}
    const changes=Object.fromEntries(Object.entries(req.body).filter(([key])=>['title','body','category','publishedAt','expiresAt'].includes(key)));
    const publishedAt=changes.publishedAt?new Date(changes.publishedAt):new Date(item.publishedAt);
    const expiresAt=Object.hasOwn(changes,'expiresAt')?(changes.expiresAt?new Date(changes.expiresAt):null):item.expiresAt?new Date(item.expiresAt):null;
    if(expiresAt&&expiresAt<=publishedAt){await transaction.rollback();return res.status(400).json({error:'Announcement expiry must be after its publication time.'});}
    if(!Object.keys(changes).length){await transaction.rollback();return res.status(400).json({error:'Provide at least one announcement field to update.'});}
    await item.update(changes,{transaction});
    await audit(req,'ANNOUNCEMENT_UPDATED','Announcement',item.id,{fields:Object.keys(changes)},{transaction});
    await transaction.commit();
  }catch(error){if(transaction&&!transaction.finished)await transaction.rollback();return next(error)}
  try{await notifyCommunity(item.communityId,'Community announcement updated',item.title);res.json({announcement:item});}
  catch(error){next(error)}
});

module.exports=router;
