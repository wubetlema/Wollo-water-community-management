module.exports = {
  async up({ sequelize, queryInterface }) {
    const columns = [
      ['CommunityReport', 'clientOperationId'],
      ['MaintenanceRequest', 'clientOperationId']
    ];
    for (const [modelName, attributeName] of columns) {
      const model = sequelize.models[modelName];
      const table = model.getTableName();
      const attribute = model.rawAttributes[attributeName];
      const field = attribute.field || attributeName;
      const description = await queryInterface.describeTable(table);
      if (!description[field]) await queryInterface.addColumn(table, field, {
        type: attribute.type,
        allowNull: true
      });
    }
    for (const [modelName, name] of [
      ['CommunityReport', 'report_client_operation_uq'],
      ['MaintenanceRequest', 'maintenance_client_operation_uq']
    ]) {
      const model = sequelize.models[modelName];
      const indexes = await queryInterface.showIndex(model.getTableName());
      if (!indexes.some(index => index.name === name)) {
        await queryInterface.addIndex(model.getTableName(), ['client_operation_id'], { name, unique: true });
      }
    }
  },
  async down() {
    throw new Error('Offline clientOperationId columns are retained to protect idempotent offline submissions.');
  }
};