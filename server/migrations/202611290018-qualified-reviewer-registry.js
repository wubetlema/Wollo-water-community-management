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
    const model = sequelize.models.QualifiedReviewer;
    const table = model.getTableName();
    let existing;
    try { existing = await queryInterface.describeTable(table); }
    catch (_) { existing = null; }
    if (!existing) {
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
    if (!(await constraintExists(sequelize, table, 'qualified_reviewer_user_uq'))) {
      await queryInterface.addConstraint(table, { fields: ['user_id'], type: 'unique', name: 'qualified_reviewer_user_uq' });
    }
    if (!(await constraintExists(sequelize, table, 'qualified_reviewer_user_fk'))) {
      await queryInterface.addConstraint(table, {
        fields: ['user_id'], type: 'foreign key', name: 'qualified_reviewer_user_fk',
        references: { table: sequelize.models.User.getTableName(), field: 'id' },
        onDelete: 'RESTRICT', onUpdate: 'CASCADE'
      });
    }
    if (!(await constraintExists(sequelize, table, 'qualified_reviewer_approver_fk'))) {
      await queryInterface.addConstraint(table, {
        fields: ['approved_by_id'], type: 'foreign key', name: 'qualified_reviewer_approver_fk',
        references: { table: sequelize.models.User.getTableName(), field: 'id' },
        onDelete: 'SET NULL', onUpdate: 'CASCADE'
      });
    }
    console.log('Migration 018: Created qualified reviewer registry with user and approver constraints.');
  },
  async down() {
    throw new Error('The qualified reviewer registry is retained to preserve water-safety verification history.');
  }
};