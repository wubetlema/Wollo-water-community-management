'use strict';

require('dotenv').config();
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const DB_HOST = process.env.DB_HOST || '127.0.0.1';
const DB_PORT = Number(process.env.DB_PORT || 3306);
const DB_NAME = process.env.DB_NAME || 'wollo_water';
const DB_USER = process.env.DB_USER || 'root';
const DB_PASSWORD = process.env.DB_PASSWORD || '';

const BACKUP_DIR = process.env.BACKUP_DIR || path.resolve(__dirname, '../../backups');
const RETENTION_COUNT = Number(process.env.BACKUP_RETENTION || 7);

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function rotateBackups(dir) {
  const files = fs.readdirSync(dir)
    .filter(name => name.startsWith(`wollo_water_`) && name.endsWith('.sql.gz'))
    .sort()
    .reverse();
  while (files.length > RETENTION_COUNT) {
    const oldFile = path.join(dir, files.pop());
    fs.unlinkSync(oldFile);
    console.log(`Rotated out old backup: ${oldFile}`);
  }
}

function main() {
  ensureDir(BACKUP_DIR);

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const backupFile = path.join(BACKUP_DIR, `wollo_water_${timestamp}.sql.gz`);
    const tempFile = path.join(BACKUP_DIR, `wollo_water_${timestamp}.sql.tmp`);

  const env = { ...process.env };
  if (DB_PASSWORD) env.MYSQL_PWD = DB_PASSWORD;

  const dumpCmd = [
    'mysqldump',
    `-h${DB_HOST}`,
    `-P${DB_PORT}`,
    `-u${DB_USER}`,
    '--single-transaction',
    '--routines',
    '--triggers',
    '--events',
    '--opt',
    DB_NAME,
  ].join(' ');

  console.log(`Starting backup of ${DB_NAME} to ${backupFile}...`);

  try {
    const dump = execSync(dumpCmd, { env, maxBuffer: 50 * 1024 * 1024 });
    const compressed = zlib.gzipSync(dump);
    fs.writeFileSync(backupFile, compressed);
    if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);

    const stat = fs.statSync(backupFile);
    const mb = (stat.size / (1024 * 1024)).toFixed(2);
    console.log(`Backup completed: ${backupFile} (${mb} MB)`);

    rotateBackups(BACKUP_DIR);
    console.log(`Backup rotation complete. Retaining ${RETENTION_COUNT} most recent backups.`);
  } catch (error) {
    console.error(`Backup failed: ${error.message}`);
    if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
    process.exitCode = 1;
  }
}

main();
