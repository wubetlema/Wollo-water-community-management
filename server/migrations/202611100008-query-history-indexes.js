const { ensureIndex } = require('./helpers');

module.exports = {
  async up({ sequelize, queryInterface }) {
    const indexDefinitions = [
      [sequelize.models.WaterPoint, ['community_id', 'status'], 'water_points_community_status_idx'],
      [sequelize.models.MaintenanceRequest, ['community_id', 'status', 'created_at'], 'maintenance_community_status_date_idx'],
      [sequelize.models.MaintenanceRequest, ['water_point_id', 'created_at'], 'maintenance_point_history_idx'],
      [sequelize.models.MaintenanceRequest, ['assigned_to_id', 'status'], 'maintenance_assignee_status_idx'],
      [sequelize.models.MaintenanceRecord, ['request_id', 'created_at'], 'maintenance_records_request_date_idx'],
      [sequelize.models.CommunityReport, ['community_id', 'priority', 'created_at'], 'reports_community_priority_date_idx'],
      [sequelize.models.AuditLog, ['entity_type', 'entity_id', 'created_at'], 'audit_entity_timeline_idx'],
      [sequelize.models.AuditLog, ['action', 'created_at'], 'audit_action_timeline_idx'],
      [sequelize.models.Notification, ['user_id', 'read_at', 'created_at'], 'notifications_user_read_date_idx'],
      [sequelize.models.User, ['community_id', 'role', 'active', 'approval_status'], 'users_community_role_status_idx']
    ];

    for (const [model, fields, name] of indexDefinitions) {
      await ensureIndex(queryInterface, model.getTableName(), fields, name);
    }
  },

  async down() {
    throw new Error('Query indexes are retained; use a forward migration if an index needs to be changed.');
  }
};
