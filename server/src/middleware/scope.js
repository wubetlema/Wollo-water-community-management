const { Community } = require('../models');
async function communityScope(req, res, next) {
  if (req.user.role === 'ADMIN') return next();
  if (!req.user.communityId) return res.status(403).json({ error: 'This account is not assigned to a community.' });
  req.communityId = req.user.communityId;
  next();
}
async function checkCommunity(req, res, next) {
  try {
    const requestedCommunityId = req.params.communityId || req.body.communityId;
    if (requestedCommunityId && req.user.role !== 'ADMIN' && Number(requestedCommunityId) !== Number(req.user.communityId)) return res.status(403).json({ error: 'You can only access your assigned community.' });
    if (req.body.communityId && !(await Community.findByPk(req.body.communityId))) return res.status(400).json({ error: 'Community not found.' });
    next();
  } catch (error) { next(error); }
}
module.exports = { communityScope, checkCommunity };
