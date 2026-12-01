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

    await addColumns('WaterLevelMeasurement', [
      ['source', { type: sequelize.models.WaterLevelMeasurement.rawAttributes.source.type, allowNull: false, defaultValue: 'MANUAL' }],
      ['sensor_id', { type: sequelize.models.WaterLevelMeasurement.rawAttributes.sensorId.type, allowNull: true }],
      ['suspicious', { type: sequelize.models.WaterLevelMeasurement.rawAttributes.suspicious.type, allowNull: false, defaultValue: false }],
      ['duplicate_of_id', { type: sequelize.models.WaterLevelMeasurement.rawAttributes.duplicateOfId.type, allowNull: true }],
      ['verified_by_id', { type: sequelize.models.WaterLevelMeasurement.rawAttributes.verifiedById.type, allowNull: true }],
      ['verified_at', { type: sequelize.models.WaterLevelMeasurement.rawAttributes.verifiedAt.type, allowNull: true }]
    ]);

    const createTable = async (modelName, fkConstraints) => {
      const model = sequelize.models[modelName];
      const table = model.getTableName();
      let exists = true;
      try { await queryInterface.describeTable(table); } catch (_) { exists = false; }
      if (!exists) {
        const attributes = {};
        for (const [name, definition] of Object.entries(model.rawAttributes)) {
          attributes[definition.field || name] = {
            type: definition.type,
            allowNull: definition.allowNull !== false,
            defaultValue: definition.defaultValue,
            primaryKey: definition.primaryKey || false,
            autoIncrement: definition.autoIncrement || false,
            unique: definition.unique || false
          };
        }
        await queryInterface.createTable(table, attributes);
      }
      for (const [name, fields, refModel, onDelete] of fkConstraints) {
        if (!(await constraintExists(sequelize, table, name))) {
          await queryInterface.addConstraint(table, {
            fields, type: 'foreign key', name,
            references: { table: sequelize.models[refModel].getTableName(), field: 'id' },
            onDelete, onUpdate: 'CASCADE'
          });
        }
      }
    };

    await createTable('Sensor', [['sensor_water_point_fk', ['water_point_id'], 'WaterPoint', 'CASCADE']]);
    await createTable('LabReport', [
      ['lab_report_water_point_fk', ['water_point_id'], 'WaterPoint', 'RESTRICT'],
      ['lab_report_community_fk', ['community_id'], 'Community', 'RESTRICT'],
      ['lab_report_verifier_fk', ['verified_by_id'], 'User', 'SET NULL'],
      ['lab_report_recorder_fk', ['recorded_by_id'], 'User', 'SET NULL']
    ]);
    await createTable('WaterTanker', [['tanker_community_fk', ['community_id'], 'Community', 'RESTRICT']]);
    await createTable('TankerDelivery', [
      ['tanker_delivery_tanker_fk', ['tanker_id'], 'WaterTanker', 'RESTRICT'],
      ['tanker_delivery_driver_fk', ['driver_id'], 'User', 'SET NULL'],
      ['tanker_delivery_community_fk', ['community_id'], 'Community', 'RESTRICT']
    ]);

    console.log('Migration 021: Added sensors, lab reports, water tankers, and tanker deliveries.');
  },
  async down() {
    throw new Error('Sensor, laboratory, and tanker distribution records are retained for audit and public-health integrity.');
  }
};