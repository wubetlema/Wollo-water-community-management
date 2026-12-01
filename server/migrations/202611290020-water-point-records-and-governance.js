'use strict';

const { QueryTypes } = require('sequelize');

async function constraintExists(sequelize, table, name) {
  const rows = await sequelize.query(
    `SELECT CONSTRAINT_NAME FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :table AND CONSTRAINT_NAME = :name`,
    { replacements: { table, name }, type: QueryTypes.SELECT }
  );
  return rows.length > 0;
}

module.exports = {
  async up({ sequelize, queryInterface }) {
    const addColumns = async (modelName, columns) => {
      const model = sequelize.models[modelName];
      const table = model.getTableName();
      const description = await queryInterface.describeTable(table);
      for (const [field, definition] of columns) {
        if (!description[field]) await queryInterface.addColumn(table, field, definition);
      }
    };

    await addColumns('WaterPoint', [
      ['reference_number', { type: sequelize.models.WaterPoint.rawAttributes.referenceNumber.type, allowNull: true }],
      ['photos', { type: sequelize.models.WaterPoint.rawAttributes.photos.type, allowNull: true }],
      ['documents', { type: sequelize.models.WaterPoint.rawAttributes.documents.type, allowNull: true }],
      ['owner_name', { type: sequelize.models.WaterPoint.rawAttributes.ownerName.type, allowNull: true }],
      ['responsible_organization', { type: sequelize.models.WaterPoint.rawAttributes.responsibleOrganization.type, allowNull: true }],
      ['technical_specs', { type: sequelize.models.WaterPoint.rawAttributes.technicalSpecs.type, allowNull: true }]
    ]);
    const wpTable = sequelize.models.WaterPoint.getTableName();
    if (!(await constraintExists(sequelize, wpTable, 'water_point_reference_uq'))) {
      await queryInterface.addConstraint(wpTable, { fields: ['reference_number'], type: 'unique', name: 'water_point_reference_uq' });
    }

    await addColumns('User', [
      ['expires_at', { type: sequelize.models.User.rawAttributes.expiresAt.type, allowNull: true }]
    ]);

    const settingModel = sequelize.models.AppSetting;
    const settingTable = settingModel.getTableName();
    let settingExists = true;
    try { await queryInterface.describeTable(settingTable); } catch (_) { settingExists = false; }
    if (!settingExists) {
      const attributes = {};
      for (const [name, definition] of Object.entries(settingModel.rawAttributes)) {
        attributes[definition.field || name] = {
          type: definition.type,
          allowNull: definition.allowNull !== false,
          defaultValue: definition.defaultValue,
          primaryKey: definition.primaryKey || false,
          autoIncrement: definition.autoIncrement || false,
          unique: definition.unique || false
        };
      }
      await queryInterface.createTable(settingTable, attributes);
    }
    console.log('Migration 020: Added water-point reference/photos/documents/ownership/specs, user expiry, and app settings.');
  },
  async down() {
    throw new Error('Water-point reference numbers, ownership records, user expiry, and app settings are retained for audit integrity.');
  }
};