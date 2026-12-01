const { Notification } = require('../models');

module.exports = function notifyUser(userId, title, body, link, options = {}) {
  if (!userId) return Promise.resolve(null);
  return Notification.create({ userId, title, body, link }, options);
};
