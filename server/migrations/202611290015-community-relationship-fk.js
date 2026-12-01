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

async function addFK(queryInterface, table, fields, references, onDelete, name) {
  await queryInterface.addConstraint(table, {
    fields,
    type: 'foreign key',
    name,
    references,
    onUpdate: 'CASCADE',
    onDelete,
  });
}

async function ensureFK(sequelize, queryInterface, table, field, refTable, refField, onDelete, name) {
  if (await constraintExists(sequelize, table, name)) return;
  const existing = await sequelize.query(
    `SELECT CONSTRAINT_NAME FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = :table
       AND COLUMN_NAME = :field
       AND REFERENCED_TABLE_NAME = :refTable`,
    { replacements: { table, field, refTable }, type: QueryTypes.SELECT }
  );
  for (const row of existing) {
    if (row.CONSTRAINT_NAME !== name) {
      await queryInterface.removeConstraint(table, row.CONSTRAINT_NAME);
    }
  }
  await addFK(queryInterface, table, [field], { table: refTable, field: refField }, onDelete, name);
}

module.exports = {
  async up({ sequelize, queryInterface }) {
    // users.community_id → communities : RESTRICT
    // Prevents deleting a community that still has users (orphaned accounts).
    await ensureFK(
      sequelize, queryInterface,
      'users', 'community_id', 'communities', 'id',
      'RESTRICT', 'users_community_id_fk'
    );

    // water_points.community_id → communities : RESTRICT
    // Prevents deleting a community that still has water points (orphaned infrastructure records).
    await ensureFK(
      sequelize, queryInterface,
      'water_points', 'community_id', 'communities', 'id',
      'RESTRICT', 'water_points_community_id_fk'
    );

    console.log('Migration 015: Added RESTRICT FKs for community relationships (users, water_points).');
  },

  async down() {
    throw new Error(
      'Migration 015 adds integrity guards for community relationships. ' +
      'Reversing would allow deleting communities with active users or water points. ' +
      'Use a forward migration to drop a specific constraint if required.'
    );
  },
};
