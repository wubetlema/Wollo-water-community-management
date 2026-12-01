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

    await addColumns('MaintenanceRecord', [
      ['job_card_number', { type: sequelize.models.MaintenanceRecord.rawAttributes.jobCardNumber.type, allowNull: true }],
      ['reported_problem', { type: sequelize.models.MaintenanceRecord.rawAttributes.reportedProblem.type, allowNull: true }],
      ['diagnosis', { type: sequelize.models.MaintenanceRecord.rawAttributes.diagnosis.type, allowNull: true }],
      ['required_materials', { type: sequelize.models.MaintenanceRecord.rawAttributes.requiredMaterials.type, allowNull: true }],
      ['repair_procedure', { type: sequelize.models.MaintenanceRecord.rawAttributes.repairProcedure.type, allowNull: true }],
      ['before_photos', { type: sequelize.models.MaintenanceRecord.rawAttributes.beforePhotos.type, allowNull: true }],
      ['after_photos', { type: sequelize.models.MaintenanceRecord.rawAttributes.afterPhotos.type, allowNull: true }],
      ['completion_signature', { type: sequelize.models.MaintenanceRecord.rawAttributes.completionSignature.type, allowNull: true }],
      ['supervisor_approved_by_id', { type: sequelize.models.MaintenanceRecord.rawAttributes.supervisorApprovedById.type, allowNull: true }],
      ['supervisor_approved_at', { type: sequelize.models.MaintenanceRecord.rawAttributes.supervisorApprovedAt.type, allowNull: true }],
      ['supervisor_notes', { type: sequelize.models.MaintenanceRecord.rawAttributes.supervisorNotes.type, allowNull: true }],
      ['quality_inspection', { type: sequelize.models.MaintenanceRecord.rawAttributes.qualityInspection.type, allowNull: true }],
      ['downtime_minutes', { type: sequelize.models.MaintenanceRecord.rawAttributes.downtimeMinutes.type, allowNull: true }],
      ['start_latitude', { type: sequelize.models.MaintenanceRecord.rawAttributes.startLatitude.type, allowNull: true }],
      ['start_longitude', { type: sequelize.models.MaintenanceRecord.rawAttributes.startLongitude.type, allowNull: true }],
      ['end_latitude', { type: sequelize.models.MaintenanceRecord.rawAttributes.endLatitude.type, allowNull: true }],
      ['end_longitude', { type: sequelize.models.MaintenanceRecord.rawAttributes.endLongitude.type, allowNull: true }]
    ]);
    const mrTable = sequelize.models.MaintenanceRecord.getTableName();
    if (!(await constraintExists(sequelize, mrTable, 'maintenance_job_card_uq'))) {
      await queryInterface.addConstraint(mrTable, { fields: ['job_card_number'], type: 'unique', name: 'maintenance_job_card_uq' });
    }

    await addColumns('Household', [
      ['household_number', { type: sequelize.models.Household.rawAttributes.householdNumber.type, allowNull: true }],
      ['latitude', { type: sequelize.models.Household.rawAttributes.latitude.type, allowNull: true }],
      ['longitude', { type: sequelize.models.Household.rawAttributes.longitude.type, allowNull: true }],
      ['beneficiary_verified', { type: sequelize.models.Household.rawAttributes.beneficiaryVerified.type, allowNull: false, defaultValue: false }],
      ['verified_by_id', { type: sequelize.models.Household.rawAttributes.verifiedById.type, allowNull: true }],
      ['verified_at', { type: sequelize.models.Household.rawAttributes.verifiedAt.type, allowNull: true }],
      ['vulnerability', { type: sequelize.models.Household.rawAttributes.vulnerability.type, allowNull: false, defaultValue: 'NONE' }],
      ['access_history', { type: sequelize.models.Household.rawAttributes.accessHistory.type, allowNull: true }]
    ]);
    const hhTable = sequelize.models.Household.getTableName();
    if (!(await constraintExists(sequelize, hhTable, 'household_number_uq'))) {
      await queryInterface.addConstraint(hhTable, { fields: ['household_number'], type: 'unique', name: 'household_number_uq' });
    }

    await addColumns('CommunityReport', [
      ['reference_number', { type: sequelize.models.CommunityReport.rawAttributes.referenceNumber.type, allowNull: true }],
      ['escalated_at', { type: sequelize.models.CommunityReport.rawAttributes.escalatedAt.type, allowNull: true }],
      ['escalated_to', { type: sequelize.models.CommunityReport.rawAttributes.escalatedTo.type, allowNull: true }],
      ['satisfaction_rating', { type: sequelize.models.CommunityReport.rawAttributes.satisfactionRating.type, allowNull: true }],
      ['satisfaction_at', { type: sequelize.models.CommunityReport.rawAttributes.satisfactionAt.type, allowNull: true }]
    ]);
    const crTable = sequelize.models.CommunityReport.getTableName();
    if (!(await constraintExists(sequelize, crTable, 'report_reference_uq'))) {
      await queryInterface.addConstraint(crTable, { fields: ['reference_number'], type: 'unique', name: 'report_reference_uq' });
    }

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

    await createTable('Supplier', [['supplier_community_fk', ['community_id'], 'Community', 'RESTRICT']]);
    await createTable('PurchaseOrder', [
      ['po_community_fk', ['community_id'], 'Community', 'RESTRICT'],
      ['po_creator_fk', ['created_by_id'], 'User', 'SET NULL']
    ]);
    await createTable('HouseholdAccessLog', [['access_log_household_fk', ['household_id'], 'Household', 'CASCADE']]);

    console.log('Migration 022: Added job cards, suppliers, purchase orders, household enhancements, and report tracking.');
  },
  async down() {
    throw new Error('Job cards, procurement, household, and report tracking records are retained for audit integrity.');
  }
};