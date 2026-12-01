const router = require('express').Router();
const { body, param, query } = require('express-validator');
const { Community } = require('../models');
const { authenticate, allow } = require('../middleware/auth');
const { communityScope } = require('../middleware/scope');
const validate = require('../middleware/validate');
const audit = require('../utils/audit');
const { allowOnly } = require('../middleware/requestShape');

// GET /api/communities — scoped to the caller's community for non-admins;
// paginated for admins who may manage many communities.
router.get('/', authenticate, communityScope, [
  query('limit').optional().isInt({ min: 1, max: 200 }),
  query('offset').optional().isInt({ min: 0, max: 100000 }),
  query('active').optional().isBoolean(),
], allowOnly('query', ['limit', 'offset', 'active']), validate, async (req, res, next) => {
  try {
    const where = req.user.role === 'ADMIN' ? {} : { id: req.communityId };
    if (req.query.active !== undefined) where.active = req.query.active === 'true';
    const limit = Number(req.query.limit || 100), offset = Number(req.query.offset || 0);
    const { rows: communities, count } = await Community.findAndCountAll({
      where, order: [['name', 'ASC']], limit, offset,
    });
    res.json({ communities, pagination: { limit, offset, total: count } });
  } catch (err) { next(err); }
});

// GET /api/communities/:id — single community (admin only).
router.get('/:id', authenticate, allow('ADMIN'), [param('id').isInt({ min: 1 })],
  allowOnly('query', []), validate, async (req, res, next) => {
    try {
      const community = await Community.findByPk(req.params.id);
      if (!community) return res.status(404).json({ error: 'Community not found.' });
      res.json({ community });
    } catch (err) { next(err); }
  }
);

// POST /api/communities — create (admin only).
router.post('/', authenticate, allow('ADMIN'), [
  body('name').trim().isLength({ min: 2, max: 120 }),
  body('region').trim().isLength({ min: 2, max: 120 }),
  body('zone').optional({ nullable: true }).trim().isLength({ max: 120 }),
  body('woreda').optional({ nullable: true }).trim().isLength({ max: 120 }),
  body('kebele').optional({ nullable: true }).trim().isLength({ max: 120 }),
  body('description').optional({ nullable: true }).isString().isLength({ max: 5000 }),
  body('annualMaintenanceBudget').optional({ nullable: true }).isFloat({ min: 0, max: 9999999999.99 }),
], allowOnly('body', ['name', 'region', 'zone', 'woreda', 'kebele', 'description', 'annualMaintenanceBudget']),
  validate, async (req, res, next) => {
    try {
      const community = await Community.create(req.body);
      await audit(req, 'CREATE', 'Community', community.id);
      res.status(201).json({ community });
    } catch (err) { next(err); }
  }
);

// PATCH /api/communities/:id — update (admin only).
router.patch('/:id', authenticate, allow('ADMIN'), [
  param('id').isInt({ min: 1 }),
  body('name').optional().trim().isLength({ min: 2, max: 120 }),
  body('region').optional().trim().isLength({ min: 2, max: 120 }),
  body('zone').optional({ nullable: true }).trim().isLength({ max: 120 }),
  body('woreda').optional({ nullable: true }).trim().isLength({ max: 120 }),
  body('kebele').optional({ nullable: true }).trim().isLength({ max: 120 }),
  body('description').optional({ nullable: true }).isString().isLength({ max: 5000 }),
  body('annualMaintenanceBudget').optional({ nullable: true }).isFloat({ min: 0, max: 9999999999.99 }),
  body('active').optional().isBoolean(),
], allowOnly('body', ['name', 'region', 'zone', 'woreda', 'kebele', 'description', 'annualMaintenanceBudget', 'active']),
  validate, async (req, res, next) => {
    try {
      const community = await Community.findByPk(req.params.id);
      if (!community) return res.status(404).json({ error: 'Community not found.' });
      const allowed = ['name', 'region', 'zone', 'woreda', 'kebele', 'description', 'annualMaintenanceBudget', 'active'];
      const changes = Object.fromEntries(Object.entries(req.body).filter(([key]) => allowed.includes(key)));
      await community.update(changes);
      await audit(req, 'COMMUNITY_UPDATED', 'Community', community.id, { active: community.active, annualMaintenanceBudget: community.annualMaintenanceBudget });
      res.json({ community });
    } catch (err) { next(err); }
  }
);

// POST /api/communities/:id/suspend — suspend (admin only).
router.post('/:id/suspend', authenticate, allow('ADMIN'), [
  param('id').isInt({ min: 1 }),
  body('reason').trim().isLength({ min: 3, max: 1000 }),
], allowOnly('body', ['reason']), validate, async (req, res, next) => {
  try {
    const community = await Community.findByPk(req.params.id);
    if (!community) return res.status(404).json({ error: 'Community not found.' });
    if (!community.active) return res.status(409).json({ error: 'Community is already suspended.' });
    await community.update({ active: false });
    await audit(req, 'COMMUNITY_SUSPENDED', 'Community', community.id, { reason: req.body.reason });
    res.json({ community, message: 'Community suspended. Members cannot sign in until restored.' });
  } catch (err) { next(err); }
});

// POST /api/communities/:id/restore — restore (admin only).
router.post('/:id/restore', authenticate, allow('ADMIN'), [
  param('id').isInt({ min: 1 }),
  body('reason').optional({ nullable: true }).trim().isLength({ max: 1000 }),
], allowOnly('body', ['reason']), validate, async (req, res, next) => {
  try {
    const community = await Community.findByPk(req.params.id);
    if (!community) return res.status(404).json({ error: 'Community not found.' });
    if (community.active) return res.status(409).json({ error: 'Community is already active.' });
    await community.update({ active: true });
    await audit(req, 'COMMUNITY_RESTORED', 'Community', community.id, { reason: req.body.reason || null });
    res.json({ community, message: 'Community restored. Members can sign in again.' });
  } catch (err) { next(err); }
});

module.exports = router;
