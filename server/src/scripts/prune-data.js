require('dotenv').config();

const { Op } = require('sequelize');
const { sequelize, Notification, PasswordResetToken } = require('../models');

async function main() {
  const notificationDays = Number(process.env.NOTIFICATION_RETENTION_DAYS || 365);
  const resetTokenDays = Number(process.env.RESET_TOKEN_RETENTION_DAYS || 30);
  if (!Number.isInteger(notificationDays) || notificationDays < 90) throw new Error('NOTIFICATION_RETENTION_DAYS must be an integer of at least 90.');
  if (!Number.isInteger(resetTokenDays) || resetTokenDays < 7) throw new Error('RESET_TOKEN_RETENTION_DAYS must be an integer of at least 7.');

  const notificationCutoff = new Date(Date.now() - notificationDays * 86400000);
  const resetTokenCutoff = new Date(Date.now() - resetTokenDays * 86400000);
  const notificationWhere = { readAt: { [Op.ne]: null }, createdAt: { [Op.lt]: notificationCutoff } };
  const resetTokenWhere = { [Op.or]: [
    { usedAt: { [Op.lt]: resetTokenCutoff } },
    { expiresAt: { [Op.lt]: resetTokenCutoff } }
  ] };

  await sequelize.authenticate();
  const [notificationCount, tokenCount] = await Promise.all([
    Notification.count({ where: notificationWhere }),
    PasswordResetToken.count({ where: resetTokenWhere })
  ]);
  console.log(`Eligible read notifications: ${notificationCount} (older than ${notificationDays} days).`);
  console.log(`Eligible password reset tokens: ${tokenCount} (used or expired more than ${resetTokenDays} days ago).`);
  console.log('Audit logs and water, distribution, inspection, report, and maintenance history are never pruned by this script.');

  if (!process.argv.includes('--apply')) {
    console.log('Dry run only. Review the counts, then rerun with --apply to delete eligible rows.');
    return;
  }

  const transaction = await sequelize.transaction();
  try {
    const deletedNotifications = await Notification.destroy({ where: notificationWhere, transaction });
    const deletedTokens = await PasswordResetToken.destroy({ where: resetTokenWhere, transaction });
    await transaction.commit();
    console.log(`Pruned ${deletedNotifications} notifications and ${deletedTokens} password reset tokens.`);
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
}

main().catch(error => {
  console.error(`Data retention job failed: ${error.message}`);
  process.exitCode = 1;
}).finally(() => sequelize.close());
