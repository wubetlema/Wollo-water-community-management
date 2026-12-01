require('dotenv').config();
const { sequelize } = require('../models');
const fs = require('fs');
const path = require('path');

async function main() {
  const qi = sequelize.getQueryInterface();
  const metaTable = 'SequelizeMeta';
  const { QueryTypes } = require('sequelize');
  const lockName = `wollo_migrations_${process.env.DB_NAME || 'wollo_water'}`.slice(0, 64);
  let lockConnection;
  let lockAcquired = false;
  try {
    await sequelize.authenticate();
    // MySQL DDL cannot be wrapped in a transaction. A session lock prevents
    // two application processes from applying the same migration at once.
    lockConnection = await sequelize.connectionManager.getConnection({ type: 'WRITE' });
    const lockRows = await sequelize.query('SELECT GET_LOCK(:lockName, 30) AS acquired', { replacements: { lockName }, type: QueryTypes.SELECT, connection: lockConnection });
    lockAcquired = Number(lockRows[0]?.acquired) === 1;
    if (!lockAcquired) throw new Error('Could not acquire the database migration lock within 30 seconds.');
    const tables = await qi.showAllTables();
    if (!tables.some(table => String(typeof table === 'string' ? table : table.tableName).toLowerCase() === metaTable.toLowerCase())) {
      await qi.createTable(metaTable, { name: { type: require('sequelize').DataTypes.STRING(190), allowNull: false, primaryKey: true } });
    }
    const completed = new Set((await sequelize.query(`SELECT name FROM \`${metaTable}\``, { type: require('sequelize').QueryTypes.SELECT })).map(row => row.name));
    const migrationDir = path.resolve(__dirname, '../../migrations');
    const files = fs.readdirSync(migrationDir).filter(name => /^\d{12}-.+\.js$/.test(name)).sort();
    for (const name of files) {
      if (completed.has(name)) continue;
      const migration = require(path.join(migrationDir, name));
      try {
        await migration.up({ sequelize, queryInterface: qi });
        await qi.bulkInsert(metaTable, [{ name }]);
      } catch (error) {
        throw new Error(`Migration ${name} failed: ${error.message}. MySQL DDL may have partially completed; rerun the migration after resolving the cause. Migrations are written to be safe to retry.`, { cause: error });
      }
      console.log(`Applied migration ${name}`);
    }
    console.log('Database migrations are up to date.');
  } finally {
    if (lockConnection) {
      if (lockAcquired) {
        try { await sequelize.query('SELECT RELEASE_LOCK(:lockName)', { replacements: { lockName }, type: QueryTypes.SELECT, connection: lockConnection }); }
        catch (_) { /* closing the lock connection also releases the advisory lock */ }
      }
      await sequelize.connectionManager.releaseConnection(lockConnection);
    }
    await sequelize.close();
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
