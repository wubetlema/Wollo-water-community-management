module.exports = {
  async up({ sequelize, queryInterface }) {
    const model=sequelize.models.Community,table=model.getTableName(),field=model.rawAttributes.annualMaintenanceBudget.field||'annual_maintenance_budget';
    const columns=await queryInterface.describeTable(table);
    if(!columns[field])await queryInterface.addColumn(table,field,{type:model.rawAttributes.annualMaintenanceBudget.type,allowNull:true});
  },
  async down(){throw new Error('Community maintenance budget history is retained; remove it only with a reviewed forward migration.');}
};
