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
    const userTable = sequelize.models.User.getTableName();
    const userDescription = await queryInterface.describeTable(userTable);
    const userColumns = [
      ['email_verified', { type: sequelize.models.User.rawAttributes.emailVerified.type, allowNull: false, defaultValue: false }],
      ['email_verification_token_hash', { type: sequelize.models.User.rawAttributes.emailVerificationTokenHash.type, allowNull: true }],
      ['email_verification_expires_at', { type: sequelize.models.User.rawAttributes.emailVerificationExpiresAt.type, allowNull: true }],
      ['email_verified_at', { type: sequelize.models.User.rawAttributes.emailVerifiedAt.type, allowNull: true }],
      ['recovery_codes', { type: sequelize.models.User.rawAttributes.recoveryCodes.type, allowNull: true }],
      ['resubmission_count', { type: sequelize.models.User.rawAttributes.resubmissionCount.type, allowNull: false, defaultValue: 0 }]
    ];
    for (const [field, definition] of userColumns) {
      if (!userDescription[field]) await queryInterface.addColumn(userTable, field, definition);
    }

    const sessionModel = sequelize.models.Session;
    const sessionTable = sessionModel.getTableName();
    let sessionExists = true;
    try { await queryInterface.describeTable(sessionTable); } catch (_) { sessionExists = false; }
    if (!sessionExists) {
      const attributes = {};
      for (const [name, definition] of Object.entries(sessionModel.rawAttributes)) {
        attributes[definition.field || name] = {
          type: definition.type,
          allowNull: definition.allowNull !== false,
          defaultValue: definition.defaultValue,
          primaryKey: definition.primaryKey || false,
          autoIncrement: definition.autoIncrement || false
        };
      }
      await queryInterface.createTable(sessionTable, attributes);
    }
    if (!(await constraintExists(sequelize, sessionTable, 'session_user_fk'))) {
      await queryInterface.addConstraint(sessionTable, {
        fields: ['user_id'], type: 'foreign key', name: 'session_user_fk',
        references: { table: userTable, field: 'id' },
        onDelete: 'CASCADE', onUpdate: 'CASCADE'
      });
    }
    console.log('Migration 019: Added email verification, recovery codes, and session tracking.');
  },
  async down() {
    throw new Error('Email verification, recovery codes, and session records are retained to protect account security and audit history.');
  }
};