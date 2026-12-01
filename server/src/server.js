require('dotenv').config();
const app = require('./app');
const { sequelize } = require('./models');
const fs = require('fs');
const path = require('path');
const { QueryTypes } = require('sequelize');
const logger = require('./utils/logger');
const port = Number(process.env.PORT || 4000);

async function assertSchemaCurrent() {
  const qi = sequelize.getQueryInterface();
  const tables = await qi.showAllTables();
  if (!tables.some(t => String(typeof t === 'string' ? t : t.tableName).toLowerCase() === 'sequelizemeta')) {
    throw new Error('Database migrations have not been applied. Run npm run db:migrate before starting the API.');
  }
  const applied = new Set(
    (await sequelize.query('SELECT name FROM `SequelizeMeta`', { type: QueryTypes.SELECT })).map(r => r.name)
  );
  const directory = path.resolve(__dirname, '../migrations');
  const pending = fs.readdirSync(directory)
    .filter(name => /^\d{12}-.+\.js$/.test(name))
    .filter(name => !applied.has(name))
    .sort();
  if (pending.length) {
    throw new Error(`Database schema is behind (${pending.join(', ')}). Run npm run db:migrate before starting the API.`);
  }
}

// ─── Production security pre-flight ────────────────────────────────────────
// These checks run before the server opens any port so a misconfigured
// production deployment fails loudly rather than silently serving requests
// with broken security.

function assertJwtSecret() {
  const secret = process.env.JWT_SECRET || '';

  // Reject the placeholder and any secret shorter than 32 characters.
  // 32 chars = 256 bits minimum; use a hex-encoded random value for full entropy.
  // Generate: node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
  if (
    !secret ||
    secret === 'replace-with-a-long-random-secret' ||
    secret.length < 32
  ) {
    throw new Error(
      'JWT_SECRET must be a randomly generated secret of at least 32 characters.\n' +
      "Generate one with: node -e \"console.log(require('crypto').randomBytes(48).toString('hex'))\""
    );
  }
}

function assertProductionConfig() {
  if (process.env.NODE_ENV !== 'production') return; // dev/test: skip

  const warnings = [];

  // Redis is mandatory in production — the IP rate limiter fails closed without it.
  if (!process.env.REDIS_URL) {
    throw new Error(
      'REDIS_URL is required in production. ' +
      'Configure a private Redis service and set REDIS_URL before starting.'
    );
  }

  // The rate-limit key uses JWT_SECRET as an HMAC key; warn if the secret
  // looks like a human-chosen password (no hex digits mixed with others is
  // a heuristic — the length check in assertJwtSecret already enforces 32 chars).
  const secret = process.env.JWT_SECRET || '';
  if (!/^[0-9a-f]{64,}$/i.test(secret)) {
    warnings.push(
      'JWT_SECRET does not look like a randomly generated hex string. ' +
      'Use crypto.randomBytes(48).toString("hex") for best entropy.'
    );
  }

  // CLIENT_ORIGIN must be an explicit HTTPS URL in production.
  const origin = process.env.CLIENT_ORIGIN || '';
  if (!origin.startsWith('https://')) {
    throw new Error(
      `CLIENT_ORIGIN must be an HTTPS URL in production (got: "${origin || '(not set)'}"). ` +
      'Set CLIENT_ORIGIN=https://your-domain.example in the hosting secrets.'
    );
  }

  // SEED_ADMIN_PASSWORD must not be the placeholder.
  const seedPwd = process.env.SEED_ADMIN_PASSWORD || '';
  if (seedPwd && (seedPwd === 'choose-a-private-password-at-least-12-characters' || seedPwd.length < 12)) {
    throw new Error(
      'SEED_ADMIN_PASSWORD is still set to the example value or is too short. ' +
      'Set a strong unique password, or remove the variable if the admin account already exists.'
    );
  }

  // Redis URLs without TLS in a hosted environment are worth flagging.
  if (process.env.REDIS_URL.startsWith('redis://')) {
    warnings.push(
      'REDIS_URL uses redis:// (plain text). ' +
      'Use rediss:// for TLS in hosted environments to protect the connection.'
    );
  }

  // DB_PASSWORD should not be empty in production.
  if (!process.env.DB_PASSWORD) {
    warnings.push('DB_PASSWORD is not set. Database credentials should be explicitly configured in production.');
  }

  for (const w of warnings) {
    logger.warn('production_config_warning', { message: w });
  }
}

async function start() {
  // 1. Validate JWT secret (all environments).
  assertJwtSecret();

  // 2. Validate production-only configuration.
  assertProductionConfig();

  // 3. Confirm the database is reachable.
  await sequelize.authenticate();

  // 4. Confirm all migrations have been applied.
  await assertSchemaCurrent();

  app.listen(port, () => {
    logger.info('server_start', { port, env: process.env.NODE_ENV || 'development' });
  });
}

start().catch(error => {
  logger.error('startup_failed', { message: error.message });
  process.exit(1);
});
