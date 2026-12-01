module.exports = {
  async up({ sequelize, queryInterface }) {
    const addMissing = async (modelName, names) => {
      const model = sequelize.models[modelName];
      const table = model.getTableName();
      const existing = await queryInterface.describeTable(table);
      for (const name of names) {
        const attribute = model.rawAttributes[name];
        const field = attribute.field || name;
        if (!existing[field]) await queryInterface.addColumn(table, field, {
          type: attribute.type, allowNull: attribute.allowNull,
          defaultValue: attribute.defaultValue
        });
      }
    };
    await addMissing('WaterPoint', ['statusReason','statusChangedAt','statusChangedById','restorationConfirmedAt','restorationConfirmedById']);
    await addMissing('DistributionSchedule', ['cancellationReason','cancelledAt','cancelledById']);
    await addMissing('DistributionRecord', ['idempotencyKey']);
    await addMissing('CommunityReport', ['attachments','latitude','longitude','duplicateKey','responseDueAt','resolutionDueAt','escalatedAt','escalatedById','escalationReason','resolutionVerifiedAt','resolutionVerifiedById']);
    await addMissing('MaintenanceRequest', ['rejectionReason','cancellationReason','dueAt','completionRecorded']);
    await addMissing('MaintenanceRecord', ['partsCost','laborCost','beforeStatus','afterStatus']);

    // Extend legacy MySQL ENUM definitions without dropping existing values.
    await queryInterface.changeColumn('water_points', 'status', { type: sequelize.models.WaterPoint.rawAttributes.status.type, allowNull: false, defaultValue: 'OPERATIONAL' });
    await queryInterface.changeColumn('maintenance_requests', 'status', { type: sequelize.models.MaintenanceRequest.rawAttributes.status.type, allowNull: false, defaultValue: 'OPEN' });
    const indexes = [
      ['distribution_records',['idempotency_key'],'distribution_records_idempotency_key_uq',true],
      ['community_reports',['duplicate_key'],'community_reports_duplicate_key_uq',true]
    ];
    for (const [table, fields, name, unique] of indexes) {
      const current = await queryInterface.showIndex(table);
      if (!current.some(index => index.name === name)) await queryInterface.addIndex(table, fields, { name, unique });
    }
  },
  async down() {
    throw new Error('Workflow control fields and status values are retained to protect operational history.');
  }
};
