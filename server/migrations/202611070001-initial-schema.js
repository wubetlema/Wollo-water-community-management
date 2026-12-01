// One-time tracked baseline for the schema that existed before migrations were
// introduced. Existing installations are adopted/upgraded in place; tables and
// columns already present are left intact. Do not edit after it has been applied;
// add a new, explicit migration file for every subsequent schema change.
function columnDefinition(attribute) {
  const allowed = ['type', 'allowNull', 'defaultValue', 'primaryKey', 'autoIncrement', 'unique', 'references', 'onUpdate', 'onDelete'];
  const column = {};
  for (const key of allowed) if (attribute[key] !== undefined) column[key] = attribute[key];
  return column;
}

module.exports = {
  async up({ sequelize, queryInterface }) {
    const order = ['Community', 'User', 'WaterPoint', 'DistributionSchedule', 'DistributionRecord', 'WaterLevelMeasurement', 'CommunityReport', 'ReportHistory', 'MaintenanceRequest', 'MaintenanceRecord', 'Announcement', 'Notification', 'AuditLog', 'PasswordResetToken'];
    for (const modelName of order) {
      const model = sequelize.models[modelName];
      const table = model.getTableName();
      let existing;
      try { existing = await queryInterface.describeTable(table); }
      catch (_) {
        const attributes = {};
        for (const [name, definition] of Object.entries(model.rawAttributes)) attributes[definition.field || name] = columnDefinition(definition);
        await queryInterface.createTable(table, attributes);
        existing = await queryInterface.describeTable(table);
      }
      // Add model columns to legacy installs without changing or deleting data.
      for (const [name, definition] of Object.entries(model.rawAttributes)) {
        const field = definition.field || name;
        if (!existing[field]) await queryInterface.addColumn(table, field, columnDefinition(definition));
      }
    }
    await sequelize.models.User.update({ active: true, approvalStatus: 'APPROVED', approvedAt: new Date() }, { where: { role: 'ADMIN', approvalStatus: 'PENDING' } });
    const indexes = [
      ['distribution_schedules', ['water_point_id', 'starts_at', 'ends_at'], 'schedules_point_time_idx'],
      ['distribution_schedules', ['community_id', 'group_name', 'starts_at', 'ends_at'], 'schedules_group_time_idx'],
      ['distribution_records', ['schedule_id', 'recorded_at'], 'distribution_records_schedule_time_idx'],
      ['water_level_measurements', ['water_point_id', 'measured_at'], 'water_level_point_time_idx']
    ];
    for (const [table, fields, name] of indexes) {
      const current = await queryInterface.showIndex(table);
      if (!current.some(index => index.name === name)) await queryInterface.addIndex(table, fields, { name });
    }
  },
  async down() {
    throw new Error('The initial schema migration is intentionally irreversible to protect existing community data.');
  }
};
