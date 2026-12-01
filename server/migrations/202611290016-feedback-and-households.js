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

async function ensureIndex(queryInterface, table, fields, name) {
  const indexes = await queryInterface.showIndex(table);
  if (!indexes.some(i => i.name === name)) await queryInterface.addIndex(table, fields, { name });
}

async function ensureUniqueIndex(queryInterface, table, fields, name) {
  const indexes = await queryInterface.showIndex(table);
  if (!indexes.some(i => i.name === name)) await queryInterface.addIndex(table, fields, { name, unique: true });
}

module.exports = {
  async up({ sequelize, queryInterface }) {
    // ── community_feedback ────────────────────────────────────────────────
    await queryInterface.createTable('community_feedback', {
      id: { type: require('sequelize').DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      title: { type: require('sequelize').DataTypes.STRING(180), allowNull: false },
      description: { type: require('sequelize').DataTypes.TEXT, allowNull: false },
      type: { type: require('sequelize').DataTypes.ENUM('SATISFACTION_SURVEY','COMPLAINT','SERVICE_RATING','PARTICIPATION','OTHER'), allowNull: false, defaultValue: 'SATISFACTION_SURVEY' },
      rating: { type: require('sequelize').DataTypes.INTEGER, allowNull: true },
      is_anonymous: { type: require('sequelize').DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      status: { type: require('sequelize').DataTypes.ENUM('OPEN','UNDER_REVIEW','RESOLVED','CLOSED'), allowNull: false, defaultValue: 'OPEN' },
      priority: { type: require('sequelize').DataTypes.ENUM('LOW','NORMAL','HIGH','URGENT'), allowNull: false, defaultValue: 'NORMAL' },
      response_notes: { type: require('sequelize').DataTypes.TEXT, allowNull: true },
      resolved_at: { type: require('sequelize').DataTypes.DATE, allowNull: true },
      resolved_by_id: { type: require('sequelize').DataTypes.INTEGER, allowNull: true },
      community_id: { type: require('sequelize').DataTypes.INTEGER, allowNull: false },
      water_point_id: { type: require('sequelize').DataTypes.INTEGER, allowNull: true },
      submitted_by_id: { type: require('sequelize').DataTypes.INTEGER, allowNull: true },
      submitted_by_name: { type: require('sequelize').DataTypes.STRING(120), allowNull: true },
      submitted_by_phone: { type: require('sequelize').DataTypes.STRING(30), allowNull: true },
      latitude: { type: require('sequelize').DataTypes.DECIMAL(10, 7), allowNull: true },
      longitude: { type: require('sequelize').DataTypes.DECIMAL(10, 7), allowNull: true },
      follow_up_due_at: { type: require('sequelize').DataTypes.DATE, allowNull: true },
      created_at: { type: require('sequelize').DataTypes.DATE, allowNull: false },
      updated_at: { type: require('sequelize').DataTypes.DATE, allowNull: false }
    });
    await ensureFK(sequelize, queryInterface, 'community_feedback', 'community_id', 'communities', 'id', 'RESTRICT', 'community_feedback_community_id_fk');
    await ensureFK(sequelize, queryInterface, 'community_feedback', 'water_point_id', 'water_points', 'id', 'SET NULL', 'community_feedback_water_point_id_fk');
    await ensureFK(sequelize, queryInterface, 'community_feedback', 'submitted_by_id', 'users', 'id', 'SET NULL', 'community_feedback_submitted_by_id_fk');
    await ensureFK(sequelize, queryInterface, 'community_feedback', 'resolved_by_id', 'users', 'id', 'SET NULL', 'community_feedback_resolved_by_id_fk');
    await ensureIndex(queryInterface, 'community_feedback', ['community_id', 'status', 'created_at'], 'community_feedback_community_status_date_idx');
    await ensureIndex(queryInterface, 'community_feedback', ['type', 'created_at'], 'community_feedback_type_date_idx');
    await ensureIndex(queryInterface, 'community_feedback', ['is_anonymous'], 'community_feedback_anonymous_idx');

    // ── households ────────────────────────────────────────────────────────
    await queryInterface.createTable('households', {
      id: { type: require('sequelize').DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      head_of_household_name: { type: require('sequelize').DataTypes.STRING(120), allowNull: false },
      phone: { type: require('sequelize').DataTypes.STRING(30), allowNull: true },
      members_count: { type: require('sequelize').DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
      water_point_id: { type: require('sequelize').DataTypes.INTEGER, allowNull: true },
      community_id: { type: require('sequelize').DataTypes.INTEGER, allowNull: false },
      registered_by_id: { type: require('sequelize').DataTypes.INTEGER, allowNull: true },
      active: { type: require('sequelize').DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      notes: { type: require('sequelize').DataTypes.TEXT, allowNull: true },
      created_at: { type: require('sequelize').DataTypes.DATE, allowNull: false },
      updated_at: { type: require('sequelize').DataTypes.DATE, allowNull: false }
    });
    await ensureFK(sequelize, queryInterface, 'households', 'community_id', 'communities', 'id', 'RESTRICT', 'households_community_id_fk');
    await ensureFK(sequelize, queryInterface, 'households', 'water_point_id', 'water_points', 'id', 'SET NULL', 'households_water_point_id_fk');
    await ensureFK(sequelize, queryInterface, 'households', 'registered_by_id', 'users', 'id', 'SET NULL', 'households_registered_by_id_fk');
    await ensureIndex(queryInterface, 'households', ['community_id', 'active'], 'households_community_active_idx');
    await ensureIndex(queryInterface, 'households', ['water_point_id'], 'households_water_point_id_idx');

    console.log('Migration 016: Created community_feedback and households tables.');
  },

  async down() {
    throw new Error('Community feedback and household registration data must be preserved; this migration cannot be rolled back.');
  },
};
