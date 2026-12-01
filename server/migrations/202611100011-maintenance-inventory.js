const { ensureTable, ensureForeignKeys, ensureIndex } = require('./helpers');

module.exports = {
  async up({ sequelize, queryInterface }) {
    for (const modelName of ['SparePart','SparePartUsage']) {
      const model=sequelize.models[modelName];
      const table=await ensureTable(queryInterface,model);
      await ensureForeignKeys(sequelize,queryInterface,model,table);
    }
    await ensureIndex(queryInterface,sequelize.models.SparePart.getTableName(),['community_id','name'],'spare_parts_community_name_idx');
    await ensureIndex(queryInterface,sequelize.models.SparePartUsage.getTableName(),['maintenance_record_id','created_at'],'spare_part_usage_repair_idx');
  },
  async down(){throw new Error('Maintenance inventory and parts usage remain part of the service history.');}
};
