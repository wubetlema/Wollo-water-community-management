require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const path = require('path');
const fs = require('fs');
const csrfProtection = require('./middleware/csrf');
const { notFound, errorHandler } = require('./middleware/errors');
const logger = require('./utils/logger');
const ipRateLimit = require('./middleware/ipRateLimit');

// Rate limiters for public / resource-intensive endpoints.
// Auth limiters with their own namespaces are defined in routes/auth.js.
// These cover unauthenticated registration-support routes and the
// SMS/USSD integration webhook (which is also limited inside its router).
const publicApiLimit = ipRateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  namespace: 'public-api',
  message: 'Too many requests. Please try again later.',
});
const healthLimit = ipRateLimit({
  windowMs: 60 * 1000,
  max: 30,
  namespace: 'health',
  message: 'Too many health-check requests.',
});

const app = express();

// Security headers.
// crossOriginEmbedderPolicy disabled so Leaflet tiles (cross-origin images) load correctly.
// unsafe-inline removed from styleSrc; nonce-based inline styles should be used if needed.
app.use(helmet({
  crossOriginEmbedderPolicy: false,
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", 'https://unpkg.com', 'https://cdn.jsdelivr.net'],
      styleSrc: ["'self'", 'https://fonts.googleapis.com', 'https://unpkg.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      imgSrc: ["'self'", 'data:', 'https://*.tile.openstreetmap.org', 'https://unpkg.com'],
      connectSrc: ["'self'"],
      workerSrc: ["'self'", 'blob:']
    }
  }
}));

// Structured request logging — fires on response finish, never reads req.body.
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => logger.request(req, res, Date.now() - start));
  next();
});

// Fix B1: default to port 4000 (the server's own port), not 5173 (Vite default).
const allowedOrigin = process.env.CLIENT_ORIGIN || 'http://localhost:4000';
app.use(cors({ origin: allowedOrigin, credentials: true }));

// Add gzip compression for bandwidth-limited connections.
// Using a simple manual middleware to avoid adding a new package dependency.
// If the 'compression' package is available, prefer that instead.
try {
  const compression = require('compression');
  app.use(compression());
} catch (_) {
  // compression package not installed; responses will be uncompressed.
}

app.use(express.json({ limit: '1mb' }));

// Reject write requests that carry query parameters to prevent parameter smuggling.
app.use('/api', csrfProtection);
app.use('/api', (req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && Object.keys(req.query || {}).length) {
    return res.status(400).json({ error: 'Query parameters are not accepted for write requests.' });
  }
  next();
});

// Content-Type guard: all write requests to /api must carry JSON.
app.use('/api', (req, res, next) => {
  if (['POST', 'PUT', 'PATCH'].includes(req.method)) {
    const ct = req.headers['content-type'] || '';
    if (!ct.includes('application/json')) {
      return res.status(415).json({ error: 'Content-Type must be application/json.' });
    }
  }
  next();
});

app.get('/api/health', healthLimit, (req, res) => res.json({ status: 'ok', service: 'wollo-water-api' }));

// OpenAPI spec — always available.
// Swagger UI is served in non-production only (CDN dependency).
const openapiSpec = require('./openapi');
app.get('/api/docs/openapi.json', (req, res) => res.json(openapiSpec));
if (process.env.NODE_ENV !== 'production') {
  app.get('/api/docs', (req, res) => {
    res.setHeader('Content-Type', 'text/html');
    res.send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Wollo Water API Docs</title>
<link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css"></head>
<body><div id="swagger-ui"></div>
<script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
<script>SwaggerUIBundle({url:'/api/docs/openapi.json',dom_id:'#swagger-ui',deepLinking:true,layout:'BaseLayout'})</script>
</body></html>`);
  });
}

// Fix G8: readiness probe checks both MySQL and Redis (in production).
app.get('/api/health/ready', healthLimit, async (_req, res) => {
  const result = { status: 'ready', database: 'unavailable', redis: 'not_configured' };
  try {
    await require('./models').sequelize.authenticate();
    result.database = 'available';
  } catch (_) {
    result.status = 'not_ready';
  }
  if (process.env.NODE_ENV === 'production' && process.env.REDIS_URL) {
    try {
      const ipRateLimit = require('./middleware/ipRateLimit');
      await ipRateLimit.redisPing();
      result.redis = 'available';
    } catch (_) {
      result.redis = 'unavailable';
      result.status = 'not_ready';
    }
  } else if (process.env.NODE_ENV !== 'production') {
    result.redis = 'not_required_in_development';
  }
  res.status(result.status === 'ready' ? 200 : 503).json(result);
});

// Apply a broad rate limit to every /api/* route that isn't already covered
// by a tighter limiter (login, reset, etc. set their own in routes/auth.js).
app.use('/api', publicApiLimit);
// Never allow shared/browser caches or the service worker to store API responses:
// they can contain private, per-user community data.
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
app.use('/api/auth', require('./routes/auth'));
app.use('/api/communities', require('./routes/communities'));
app.use('/api/water-points', require('./routes/waterPoints'));
app.use('/api/water-quality', require('./routes/waterQuality'));
app.use('/api/inspections', require('./routes/inspections'));
app.use('/api/schedules', require('./routes/schedules'));
app.use('/api/reports', require('./routes/reports'));
app.use('/api/maintenance', require('./routes/maintenance'));
app.use('/api/announcements', require('./routes/announcements'));
app.use('/api/notifications', require('./routes/notifications'));
app.use('/api/feedback', require('./routes/feedback'));
app.use('/api/households', require('./routes/households'));
app.use('/api/backup', require('./routes/backup'));
app.use('/api/dashboard', require('./routes/dashboard'));
app.use('/api/audit-logs', require('./routes/auditLogs'));
app.use('/api/integrations', require('./routes/integrations'));
app.use('/api/pdf-reports', require('./routes/pdfReports'));
app.use('/api/sensors', require('./routes/sensors'));
app.use('/api/lab-reports', require('./routes/labReports'));
app.use('/api/tankers', require('./routes/tankers'));
app.use('/api/procurement', require('./routes/procurement'));
app.use('/api/uploads', require('./routes/uploads'));

// Static file serving: build a safe allowlist of known public assets.
const projectRoot = path.resolve(__dirname, '../..');
let jsFiles = [];
try {
  jsFiles = fs.readdirSync(path.join(projectRoot, 'js'))
    .filter(name => /^[a-z0-9-]+\.js$/i.test(name))
    .map(name => `js/${name}`);
} catch (err) {
  logger.warn('static_asset_scan_failed', { message: err.message });
}
const publicAssets = new Set([
  'app.js', 'styles.css', 'sw.js', 'manifest.webmanifest', 'wollo-icon.svg', 'wollo-icon-192.png', 'wollo-icon-512.png',
  ...jsFiles
]);

app.use((req, res, next) => {
  if (req.path === '/') return res.sendFile(path.join(projectRoot, 'index.html'));
  const assetPath = decodeURIComponent(req.path).replace(/^\/+/, '');
  if (publicAssets.has(assetPath)) return next();
  return notFound(req, res);
});

app.use(express.static(projectRoot, {
  dotfiles: 'deny',
  index: false,
  fallthrough: false,
  etag: true,
  maxAge: process.env.NODE_ENV === 'production' ? '1h' : 0
}));

app.use(notFound);
app.use(errorHandler);

module.exports = app;
