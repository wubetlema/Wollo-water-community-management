module.exports = {
  async up({ queryInterface, sequelize }) {
    const addMissing = async (modelName, attributeName) => {
      const model = sequelize.models[modelName];
      const table = model.getTableName();
      const description = await queryInterface.describeTable(table);
      const field = model.rawAttributes[attributeName].field || attributeName;
      if (!description[field]) {
        const attribute = model.rawAttributes[attributeName];
        await queryInterface.addColumn(table, field, {
          type: attribute.type,
          allowNull: attribute.allowNull,
          defaultValue: attribute.defaultValue
        });
      }
    };
    await addMissing('Community', 'active');
    await addMissing('User', 'rejectionReason');
    await addMissing('User', 'tokenVersion');
  },
  async down() {
    throw new Error('Account session controls are retained; this migration is intentionally irreversible.');
  }
};
