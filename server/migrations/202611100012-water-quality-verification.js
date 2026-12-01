module.exports = {
  async up({ sequelize, queryInterface, Sequelize }) {
    const definitions = [
      ['WaterPoint', 'waterSafetyStatus'],
      ['WaterPoint', 'waterSafetyReason'],
      ['WaterPoint', 'waterSafetyChangedAt'],
      ['WaterPoint', 'waterSafetyChangedById'],
      ['WaterQualityInspection', 'verificationStatus'],
      ['WaterQualityInspection', 'verifiedById'],
      ['WaterQualityInspection', 'verifiedAt'],
      ['WaterQualityInspection', 'verificationNotes'],
      ['WaterQualityInspection', 'reviewerQualification']
    ];
    for (const [modelName, attributeName] of definitions) {
      const model = sequelize.models[modelName];
      const table = model.getTableName();
      const attribute = model.rawAttributes[attributeName];
      const field = attribute.field || attributeName;
      const description = await queryInterface.describeTable(table);
      if (!description[field]) {
        await queryInterface.addColumn(table, field, {
          type: attribute.type,
          allowNull: attribute.allowNull,
          defaultValue: attribute.defaultValue,
          ...(attribute.references ? { references: attribute.references } : {})
        });
      }
    }
    const pointTable = sequelize.models.WaterPoint.getTableName();
    const pointIndexes = await queryInterface.showIndex(pointTable);
    if (!pointIndexes.some(index => index.name === 'water_points_safety_status_idx')) {
      await queryInterface.addIndex(pointTable, ['water_safety_status','community_id'], { name: 'water_points_safety_status_idx' });
    }
    const inspectionTable = sequelize.models.WaterQualityInspection.getTableName();
    const inspectionIndexes = await queryInterface.showIndex(inspectionTable);
    if (!inspectionIndexes.some(index => index.name === 'water_quality_review_status_idx')) {
      await queryInterface.addIndex(inspectionTable, ['verification_status','test_date'], { name: 'water_quality_review_status_idx' });
    }
  },
  async down() {
    throw new Error('Water quality verification and safety status are retained as public-health records.');
  }
};
