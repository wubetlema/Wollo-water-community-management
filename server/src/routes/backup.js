const router = require('express').Router();
const { authenticate, allow } = require('../middleware/auth');
const fs = require('fs');
const path = require('path');

const BACKUP_DIR = process.env.BACKUP_DIR || path.resolve(__dirname, '../../backups');

// GET /api/backup/status — backup monitoring dashboard (ADMIN only)
router.get('/status', authenticate, allow('ADMIN'), async (_req, res) => {
  try {
    let backups = [];
    if (fs.existsSync(BACKUP_DIR)) {
      backups = fs.readdirSync(BACKUP_DIR)
        .filter(name => name.startsWith('wollo_water_') && name.endsWith('.sql.gz'))
        .map(name => {
          const fullPath = path.join(BACKUP_DIR, name);
          const stat = fs.statSync(fullPath);
          const mb = (stat.size / (1024 * 1024)).toFixed(2);
          // Extract timestamp from filename: wollo_water_YYYY-MM-DDTHH-MM-SS.sql.gz
          const match = name.match(/wollo_water_(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2})\.sql\.gz/);
          return {
            name,
            sizeMB: Number(mb),
            createdAt: match ? match[1] : null,
            ageDays: match ? Math.floor((Date.now() - new Date(match[1]).getTime()) / 86400000) : null
          };
        })
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    }
    const latest = backups[0];
    const status = latest ? (latest.ageDays !== undefined && latest.ageDays <= 1 ? 'healthy' : latest.ageDays <= 7 ? 'warning' : 'critical') : 'no_backups';
    res.json({ status, totalBackups: backups.length, latest, backups });
  } catch (error) {
    res.status(500).json({ error: 'Unable to read backup directory.' });
  }
});

module.exports = router;
