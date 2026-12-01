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
    const model = sequelize.models.WaterQualityInspection;
    const table = model.getTableName();
    const description = await queryInterface.describeTable(table);
    const columns = [
      ['test_type', model.rawAttributes.testType.type, true, 'FIELD_TEST'],
      ['collected_at', model.rawAttributes.collectedAt.type, true, null],
      ['lab_name', model.rawAttributes.labName.type, true, null],
      ['lab_reference', model.rawAttributes.labReference.type, true, null],
      ['units', model.rawAttributes.units.type, true, null],
      ['attachments', model.rawAttributes.attachments.type, true, null],
      ['follow_up_due_at', model.rawAttributes.followUpDueAt.type, true, null],
      ['out_of_range', model.rawAttributes.outOfRange.type, true, null],
    ];
    for (const [field, type, allowNull, defaultValue] of columns) {
      if (!description[field]) {
        await queryInterface.addColumn(table, field, { type, allowNull, defaultValue });
      }
    }
    // Index to support authority/source filtering and follow-up queries.
    const indexName = 'water_quality_test_type_idx';
    if (!(await constraintExists(sequelize, table, indexName))) {
      try { await queryInterface.addIndex(table, ['test_type'], { name: indexName }); } catch (_) { /* index may already exist */ }
    }
    console.log('Migration 023: Added water-quality source authority, lab, units, attachments, and out-of-range fields.');
  },
  async down() {
    throw new Error('Water-quality history and verification records are retained for audit integrity.');
  }
};