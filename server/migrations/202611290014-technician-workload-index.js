'use strict';

const { QueryTypes } = require('sequelize');

async function indexExists(queryInterface, table, name) {
  const indexes = await queryInterface.showIndex(table);
  return indexes.some(i => i.name === name);
}

module.exports = {
  async up({ sequelize, queryInterface }) {
    // Add covering index for technician_id on maintenance_records
    // Supports technician workload queries and the FK set null from migration 013
    await ensureIndex(
      queryInterface,
      'maintenance_records',
      ['technician_id', 'completed_at', 'cost'],
      'maintenance_records_tech_workload_idx'
    );

    console.log('Migration 014: Added technician workload covering index on maintenance_records.');
  },

  async down() {
    throw new Error(
      'Migration 014 adds a covering index. Reversing would remove query optimization. ' +
      'Use a forward migration to drop the index if required.'
    );
  },
};

async function ensureIndex(queryInterface, table, fields, name) {
  if (await indexExists(queryInterface, table, name)) return;
  await queryInterface.addIndex(table, fields, { name });
}