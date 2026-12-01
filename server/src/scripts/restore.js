'use strict';

// Restore a Wollo Water database from a .sql.gz backup produced by db:backup.
// DESTRUCTIVE: replaces the target database contents. Requires an explicit
// --yes flag (or interactive confirmation) to run.
//
// Usage:
//   node src/scripts/restore.js [path/to/backup.sql.gz] [--yes]
//   npm run db:restore -- backups/wollo_water_2026-11-29T00-00-00.sql.gz --yes

require('dotenv').config();
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const readline = require('readline');

const DB_HOST = process.env.DB_HOST || '127.0.0.1';
const DB_PORT = Number(process.env.DB_PORT || 3306);
const DB_NAME = process.env.DB_NAME || 'wollo_water';
const DB_USER = process.env.DB_USER || 'root';
const DB_PASSWORD = process.env.DB_PASSWORD || '';
const BACKUP_DIR = process.env.BACKUP_DIR || path.resolve(__dirname, '../../backups');

function latestBackup() {
  if (!fs.existsSync(BACKUP_DIR)) return null;
  const files = fs.readdirSync(BACKUP_DIR)
    .filter(name => name.startsWith('wollo_water_') && name.endsWith('.sql.gz'))
    .sort()
    .reverse();
  return files.length ? path.join(BACKUP_DIR, files[0]) : null;
}

function confirmDestructive() {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(`This will REPLACE the contents of database "${DB_NAME}". Type the database name to continue: `, answer => {
      rl.close();
      resolve(answer.trim() === DB_NAME);
    });
  });
}

async function main() {
  const args = process.argv.slice(2);
  const yes = args.includes('--yes');
  const fileArg = args.find(a => !a.startsWith('--'));
  const file = fileArg ? path.resolve(fileArg) : latestBackup();
  if (!file || !fs.existsSync(file)) {
    console.error('No backup file found. Pass a path or create one with: npm run db:backup');
    process.exitCode = 1;
    return;
  }
  console.log(`Restoring from: ${file}`);
  if (!yes && !(await confirmDestructive())) {
    console.error('Restore cancelled.');
    process.exitCode = 1;
    return;
  }

  const env = { ...process.env };
  if (DB_PASSWORD) env.MYSQL_PWD = DB_PASSWORD;
  const mysqlArgs = ['-h', DB_HOST, '-P', String(DB_PORT), '-u', DB_USER, DB_NAME];
  const mysql = spawn('mysql', mysqlArgs, { env });
  let stderr = '';
  mysql.stderr.on('data', chunk => { stderr += chunk.toString(); });

  const gunzip = fs.createReadStream(file).pipe(zlib.createGunzip());
  gunzip.on('error', err => { console.error(`Failed to read backup: ${err.message}`); mysql.kill(); process.exitCode = 1; });
  mysql.stdin.on('error', () => { /* surfaced via close code */ });
  gunzip.pipe(mysql.stdin);

  mysql.on('close', code => {
    if (code === 0) {
      console.log(`Restore completed into ${DB_NAME}. Run "npm run db:migrate" to ensure the schema is at the latest version.`);
    } else {
      console.error(`Restore failed (mysql exit ${code}).\n${stderr}`);
      process.exitCode = 1;
    }
  });
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });