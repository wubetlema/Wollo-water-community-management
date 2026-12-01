const router = require('express').Router();
const { param, query } = require('express-validator');
const { Notification } = require('../models');
const { authenticate } = require('../middleware/auth');
const audit = require('../utils/audit');
const validate = require('../middleware/validate');
const { allowOnly } = require('../middleware/requestShape');

// GET /api/notifications  — paginated, scoped to the signed-in user.
router.get('/', authenticate, [
  query('limit').optional().isInt({ min: 1, max: 100 }),
  query('offset').optional().isInt({ min: 0, max: 100000 }),
  query('unread').optional().isBoolean(),
], allowOnly('query', ['limit', 'offset', 'unread']), validate, async (req, res, next) => {
  try {
    const limit = Number(req.query.limit || 50);
    const offset = Number(req.query.offset || 0);
    const where = { userId: req.user.id };
    if (req.query.unread === 'true') where.readAt = null;
    const { rows: notifications, count } = await Notification.findAndCountAll({
      where,
      order: [['createdAt', 'DESC']],
      limit,
      offset,
    });
    res.json({ notifications, pagination: { limit, offset, total: count } });
  } catch (e) { next(e); }
});

// PATCH /api/notifications/:id/read — marks a single notification read.
router.patch('/:id/read', authenticate, [param('id').isInt({ min: 1 })], allowOnly('body', []), validate, async (req, res, next) => {
  try {
    const notification = await Notification.findOne({ where: { id: req.params.id, userId: req.user.id } });
    if (!notification) return res.status(404).json({ error: 'Notification not found.' });
    if (!notification.readAt) { notification.readAt = new Date(); await notification.save(); }
    await audit(req, 'NOTIFICATION_READ', 'Notification', notification.id);
    res.json({ notification });
  } catch (e) { next(e); }
});

// PATCH /api/notifications/read-all — marks every unread notification read.
router.patch('/read-all', authenticate, allowOnly('body', []), async (req, res, next) => {
  try {
    await Notification.update(
      { readAt: new Date() },
      { where: { userId: req.user.id, readAt: null } }
    );
    await audit(req, 'NOTIFICATIONS_READ_ALL', 'Notification', null);
    res.json({ message: 'All notifications marked as read.' });
  } catch (e) { next(e); }
});

module.exports = router;
