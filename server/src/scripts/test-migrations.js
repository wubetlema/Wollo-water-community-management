require('dotenv').config();
const mysql = require('mysql2/promise');
const { randomBytes } = require('crypto');
const { execFileSync } = require('child_process');
const path = require('path');
const assert = require('assert/strict');

const serverDir = path.resolve(__dirname, '../..');
const migrationRunner = path.join(__dirname, 'migrate.js');
const baseName = `wello_migration_test_${process.pid}_${randomBytes(4).toString('hex')}`;
const schemas = [`${baseName}_fresh`, `${baseName}_existing`];

function mysqlConfig(database) {
  return { host: process.env.DB_HOST || '127.0.0.1', port: Number(process.env.DB_PORT || 3306), user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', ...(database ? { database } : {}) };
}
function runMigrations(database) {
  execFileSync(process.execPath, [migrationRunner], { cwd: serverDir, stdio: 'inherit', env: { ...process.env, DB_NAME: database } });
}
async function existsTable(connection, database, table) {
  const [rows] = await connection.execute('SELECT COUNT(*) AS n FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=? AND LOWER(TABLE_NAME)=LOWER(?)', [database, table]);
  return Number(rows[0].n) > 0;
}
async function assertMigrationIntegrity(connection, database) {
  const requiredTables = ['communities','users','water_points','distribution_schedules','distribution_records','water_level_measurements','community_reports','report_histories','maintenance_requests','maintenance_records','spare_parts','spare_part_usages','announcements','notifications','audit_logs','password_reset_tokens','water_quality_inspections','water_point_inspections'];
  for (const table of requiredTables) assert.equal(await existsTable(connection, database, table), true, `missing ${table}`);
  const [foreignKeys] = await connection.execute('SELECT TABLE_NAME,COLUMN_NAME,REFERENCED_TABLE_NAME FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=? AND REFERENCED_TABLE_NAME IS NOT NULL', [database]);
  assert.ok(foreignKeys.length >= 20, `expected model foreign keys; found ${foreignKeys.length}`);
  const actualForeignKeys=new Set(foreignKeys.map(row=>`${row.TABLE_NAME.toLowerCase()}.${row.COLUMN_NAME.toLowerCase()}->${row.REFERENCED_TABLE_NAME.toLowerCase()}`));
  const expectedForeignKeys=['users.community_id->communities','users.approved_by_id->users','water_points.community_id->communities','water_points.created_by_id->users','distribution_schedules.community_id->communities','distribution_schedules.water_point_id->water_points','distribution_schedules.created_by_id->users','distribution_records.schedule_id->distribution_schedules','distribution_records.responsible_operator_id->users','water_level_measurements.water_point_id->water_points','water_level_measurements.recorded_by_id->users','water_quality_inspections.water_point_id->water_points','water_quality_inspections.community_id->communities','water_quality_inspections.recorded_by_id->users','water_point_inspections.water_point_id->water_points','water_point_inspections.community_id->communities','water_point_inspections.inspector_id->users','community_reports.community_id->communities','community_reports.water_point_id->water_points','community_reports.reporter_id->users','community_reports.reviewed_by_id->users','community_reports.assigned_to_id->users','report_histories.report_id->community_reports','report_histories.actor_id->users','maintenance_requests.community_id->communities','maintenance_requests.water_point_id->water_points','maintenance_requests.requested_by_id->users','maintenance_requests.assigned_to_id->users','maintenance_records.request_id->maintenance_requests','maintenance_records.technician_id->users','spare_parts.community_id->communities','spare_parts.water_point_id->water_points','spare_part_usages.maintenance_record_id->maintenance_records','spare_part_usages.spare_part_id->spare_parts','announcements.community_id->communities','announcements.author_id->users','notifications.user_id->users','audit_logs.user_id->users','password_reset_tokens.user_id->users'];
  for(const key of expectedForeignKeys)assert.ok(actualForeignKeys.has(key),`missing or incorrect foreign key ${key}`);
  for (const [table,index] of [['distribution_schedules','schedules_point_time_idx'],['distribution_schedules','schedules_group_time_idx'],['distribution_records','distribution_records_schedule_time_idx'],['water_level_measurements','water_level_point_time_idx'],['community_reports','reports_community_status_idx'],['report_histories','report_history_timeline_idx'],['water_quality_inspections','water_quality_point_date_idx'],['water_quality_inspections','water_quality_community_date_idx'],['water_point_inspections','point_inspections_timeline_idx'],['water_point_inspections','community_inspections_due_idx'],['water_points','water_points_community_status_idx'],['maintenance_requests','maintenance_community_status_date_idx'],['maintenance_requests','maintenance_point_history_idx'],['maintenance_requests','maintenance_assignee_status_idx'],['maintenance_records','maintenance_records_request_date_idx'],['community_reports','reports_community_priority_date_idx'],['audit_logs','audit_entity_timeline_idx'],['audit_logs','audit_action_timeline_idx'],['notifications','notifications_user_read_date_idx'],['users','users_community_role_status_idx'],['water_level_measurements','water_level_client_operation_uq'],['water_point_inspections','point_inspection_client_operation_uq'],['spare_parts','spare_parts_community_name_idx'],['spare_part_usages','spare_part_usage_repair_idx']]) {
    const [indexes] = await connection.execute('SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND INDEX_NAME=?', [database,table,index]);
    assert.ok(indexes.length > 0, `missing index ${index}`);
  }
  const [enumRows] = await connection.execute("SELECT COLUMN_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=? AND TABLE_NAME='community_reports' AND COLUMN_NAME='status'", [database]);
  assert.match(enumRows[0].COLUMN_TYPE, /ASSIGNED/i, 'report status enum must include ASSIGNED');
}
async function insertLegacyData(connection, database) {
  const now = new Date();
  const [community] = await connection.execute('INSERT INTO communities(name,region,created_at,updated_at) VALUES(?,?,?,?)', ['Migration Test Community','Amhara',now,now]);
  const [user] = await connection.execute("INSERT INTO users(full_name,email,password_hash,role,active,approval_status,community_id,created_at,updated_at) VALUES(?,?,?,'COMMITTEE',1,'APPROVED',?,?,?)", ['Migration Test User',`${database}@example.invalid`,'not-a-real-password-hash',community.insertId,now,now]);
  const [point] = await connection.execute("INSERT INTO water_points(name,type,location,status,low_water_threshold_percent,community_id,created_by_id,created_at,updated_at) VALUES(?,'BOREHOLE',?,'OPERATIONAL',20,?,?,?,?)", ['Migration Test Borehole','Test location',community.insertId,user.insertId,now,now]);
  const [report] = await connection.execute("INSERT INTO community_reports(title,description,type,status,reporter_name,community_id,water_point_id,reporter_id,created_at,updated_at) VALUES(?,?,'SHORTAGE','OPEN',?,?,?,?,?,?)", ['Preserve this report','Sample existing record','Migration Test User',community.insertId,point.insertId,user.insertId,now,now]);
  return { communityId:community.insertId, userId:user.insertId, pointId:point.insertId, reportId:report.insertId };
}
async function revertToPreWorkflowSchema(connection, database) {
  const [constraints] = await connection.execute("SELECT CONSTRAINT_NAME FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=? AND TABLE_NAME='community_reports' AND COLUMN_NAME='assigned_to_id' AND REFERENCED_TABLE_NAME IS NOT NULL", [database]);
  for(const row of constraints) await connection.query(`ALTER TABLE community_reports DROP FOREIGN KEY \`${row.CONSTRAINT_NAME}\``);
  const [columns] = await connection.execute("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=? AND TABLE_NAME='community_reports'", [database]);
  const existing = new Set(columns.map(row=>row.COLUMN_NAME));
  for(const column of ['priority','review_notes','reviewed_at','resolved_at','resolution_evidence','assigned_to_id']) if(existing.has(column)) await connection.query(`ALTER TABLE community_reports DROP COLUMN \`${column}\``);
  await connection.query("ALTER TABLE community_reports MODIFY status ENUM('OPEN','UNDER_REVIEW','RESOLVED') NOT NULL DEFAULT 'OPEN'");
  if(await existsTable(connection,database,'report_histories')) await connection.query('DROP TABLE report_histories');
  const [costColumns] = await connection.execute("SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=? AND TABLE_NAME='maintenance_records' AND COLUMN_NAME='cost'", [database]);
  if(costColumns.length) await connection.query('ALTER TABLE maintenance_records DROP COLUMN cost');
  for(const table of ['water_quality_inspections','water_point_inspections']) if(await existsTable(connection,database,table)) await connection.query(`DROP TABLE \`${table}\``);
  await connection.execute("DELETE FROM SequelizeMeta WHERE name <> '202611070001-initial-schema.js'");
}

(async()=>{
  let admin;
  try {
    admin=await mysql.createConnection(mysqlConfig());
    for(const schema of schemas) await admin.query(`CREATE DATABASE \`${schema}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);

    runMigrations(schemas[0]);
    await assertMigrationIntegrity(admin,schemas[0]);
    console.log('Fresh database migration passed.');

    runMigrations(schemas[1]);
    const existing=await mysql.createConnection(mysqlConfig(schemas[1]));
    const ids=await insertLegacyData(existing,schemas[1]);
    await revertToPreWorkflowSchema(existing,schemas[1]);
    // An older installation has no migration ledger. Recreate that state so
    // the baseline migration must adopt the existing tables and records.
    await existing.query('DROP TABLE SequelizeMeta');
    await existing.end();
    runMigrations(schemas[1]);
    await assertMigrationIntegrity(admin,schemas[1]);
    await admin.query(`USE \`${schemas[1]}\``);
    const [preserved]=await admin.execute('SELECT title,status FROM community_reports WHERE id=?',[ids.reportId]);
    assert.equal(preserved.length,1,'existing report record must be preserved');
    assert.equal(preserved[0].title,'Preserve this report');
    assert.equal(preserved[0].status,'OPEN');
    console.log('Existing database migration preserved records and passed integrity checks.');

    // Simulate all DDL completing before the runner could record the migration.
    // A retry must detect the existing table, foreign keys, and indexes safely.
    await admin.execute("DELETE FROM SequelizeMeta WHERE name='202611070004-water-point-inspections.js'");
    runMigrations(schemas[1]);
    await assertMigrationIntegrity(admin,schemas[1]);
    console.log('Partial migration retry passed.');
  } catch(error) {
    console.error(`Migration integration tests could not complete: ${error.message}`);
    process.exitCode=1;
  } finally {
    if(admin){for(const schema of schemas){try{await admin.query(`DROP DATABASE IF EXISTS \`${schema}\``)}catch(_){}}await admin.end();}
  }
})();
