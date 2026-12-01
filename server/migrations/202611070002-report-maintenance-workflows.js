function column(attribute) {
  const result = {};
  for (const key of ['type','allowNull','defaultValue','primaryKey','autoIncrement','unique','references','onUpdate','onDelete']) if (attribute[key] !== undefined) result[key] = attribute[key];
  return result;
}
async function ensureColumn(qi, table, field, definition) {
  const current = await qi.describeTable(table);
  if (!current[field]) await qi.addColumn(table, field, definition);
}
module.exports = {
  async up({ sequelize, queryInterface: qi }) {
    const reportTable = sequelize.models.CommunityReport.getTableName();
    const reportFields = sequelize.models.CommunityReport.rawAttributes;
    await qi.changeColumn(reportTable, reportFields.status.field || 'status', column(reportFields.status));
    for (const name of ['priority','reviewNotes','reviewedAt','resolvedAt','resolutionEvidence','assignedToId']) {
      const attribute = reportFields[name];
      await ensureColumn(qi, reportTable, attribute.field || name, column(attribute));
    }
    const history = sequelize.models.ReportHistory;
    const historyTable = history.getTableName();
    try { await qi.describeTable(historyTable); }
    catch (_) {
      const fields = {};
      for (const [name, attribute] of Object.entries(history.rawAttributes)) fields[attribute.field || name] = column(attribute);
      await qi.createTable(historyTable, fields);
    }
    const repairTable = sequelize.models.MaintenanceRecord.getTableName();
    const cost = sequelize.models.MaintenanceRecord.rawAttributes.cost;
    await ensureColumn(qi, repairTable, cost.field || 'cost', column(cost));
    const historyIndexes = await qi.showIndex(historyTable);
    if (!historyIndexes.some(index => index.name === 'report_history_timeline_idx')) await qi.addIndex(historyTable, ['report_id','created_at'], { name: 'report_history_timeline_idx' });
    const assignmentIndexes = await qi.showIndex(reportTable);
    if (!assignmentIndexes.some(index => index.name === 'reports_community_status_idx')) await qi.addIndex(reportTable, ['community_id','status','created_at'], { name: 'reports_community_status_idx' });
  },
  async down() {
    throw new Error('Report and repair workflow migrations are intentionally irreversible to protect report history and evidence.');
  }
};
