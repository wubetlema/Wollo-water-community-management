const { AppSetting } = require('../models');

const NOTIFICATION_SETTINGS_KEY = 'notification_settings';
const DEFAULTS = { emailOnRegistration: true, emailOnApproval: true, emailOnMaintenance: true };

let cache = null;
let cacheAt = 0;
const CACHE_TTL_MS = 30 * 1000;

async function getNotificationSettings() {
  const now = Date.now();
  if (cache && now - cacheAt < CACHE_TTL_MS) return cache;
  try {
    const row = await AppSetting.findOne({ where: { key: NOTIFICATION_SETTINGS_KEY } });
    cache = { ...DEFAULTS, ...(row?.value || {}) };
  } catch (_) {
    cache = { ...DEFAULTS };
  }
  cacheAt = now;
  return cache;
}

async function emailEnabled(flag) {
  const settings = await getNotificationSettings();
  return settings[flag] !== false;
}

function invalidateNotificationSettingsCache() {
  cache = null;
  cacheAt = 0;
}

module.exports = { getNotificationSettings, emailEnabled, invalidateNotificationSettingsCache, NOTIFICATION_SETTINGS_KEY, DEFAULTS };