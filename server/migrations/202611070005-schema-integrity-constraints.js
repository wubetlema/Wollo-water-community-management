const { tableExists, ensureForeignKeys, ensureIndex } = require('./helpers');

module.exports = {
  async up({ sequelize, queryInterface }) {
    // Separate repair pass is intentionally appended rather than rewriting the
    // one-time baseline or any migration that may already be recorded.
    // Models introduced by later feature migrations are deliberately excluded
    // here and receive their own tables/constraints in their own migration.
    const models = Object.values(sequelize.models).filter(model => !['SparePart','SparePartUsage'].includes(model.name));
    const tables = new Map();
    for (const model of models) {
      const table = model.getTableName();
      if (!(await tableExists(queryInterface, table))) throw new Error(`Required model table ${table} is missing after migrations 001–004.`);
      tables.set(model, table);
    }
    for (const model of models) await ensureForeignKeys(sequelize, queryInterface, model, tables.get(model));

    const indexes = [
      [sequelize.models.DistributionSchedule, ['water_point_id','starts_at','ends_at'], 'schedules_point_time_idx'],
      [sequelize.models.DistributionSchedule, ['community_id','group_name','starts_at','ends_at'], 'schedules_group_time_idx'],
      [sequelize.models.DistributionRecord, ['schedule_id','recorded_at'], 'distribution_records_schedule_time_idx'],
      [sequelize.models.WaterLevelMeasurement, ['water_point_id','measured_at'], 'water_level_point_time_idx'],
      [sequelize.models.ReportHistory, ['report_id','created_at'], 'report_history_timeline_idx'],
      [sequelize.models.CommunityReport, ['community_id','status','created_at'], 'reports_community_status_idx'],
      [sequelize.models.WaterQualityInspection, ['water_point_id','test_date'], 'water_quality_point_date_idx'],
      [sequelize.models.WaterQualityInspection, ['community_id','test_date'], 'water_quality_community_date_idx'],
      [sequelize.models.WaterPointInspection, ['water_point_id','inspected_at'], 'point_inspections_timeline_idx'],
      [sequelize.models.WaterPointInspection, ['community_id','follow_up_due_at'], 'community_inspections_due_idx']
    ];
    for (const [model, fields, name] of indexes) await ensureIndex(queryInterface, tables.get(model), fields, name);

    const report = await queryInterface.describeTable(tables.get(sequelize.models.CommunityReport));
    if (!/ASSIGNED/i.test(report.status.type)) throw new Error('CommunityReport.status ENUM is missing ASSIGNED after migration 002.');
  },
  async down() {
    throw new Error('Schema integrity constraints are retained and this migration is intentionally irreversible.');
  }
};
