function column(attribute) {
  const result={};
  for(const key of ['type','allowNull','defaultValue','primaryKey','autoIncrement','unique','references','onUpdate','onDelete'])if(attribute[key]!==undefined)result[key]=attribute[key];
  return result;
}
module.exports={
  async up({sequelize,queryInterface:qi}){
    const model=sequelize.models.WaterQualityInspection,table=model.getTableName();
    let existing;
    try{existing=await qi.describeTable(table);}catch(_){const fields={};for(const[name,attribute]of Object.entries(model.rawAttributes))fields[attribute.field||name]=column(attribute);await qi.createTable(table,fields);existing=await qi.describeTable(table);}
    for(const[name,attribute]of Object.entries(model.rawAttributes)){const field=attribute.field||name;if(!existing[field])await qi.addColumn(table,field,column(attribute));}
    const indexes=await qi.showIndex(table);
    if(!indexes.some(i=>i.name==='water_quality_point_date_idx'))await qi.addIndex(table,['water_point_id','test_date'],{name:'water_quality_point_date_idx'});
    if(!indexes.some(i=>i.name==='water_quality_community_date_idx'))await qi.addIndex(table,['community_id','test_date'],{name:'water_quality_community_date_idx'});
  },
  async down(){throw new Error('Water quality history is intentionally retained; this migration cannot be rolled back automatically.');}
};
