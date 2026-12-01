function inventoryPanel(){
  return `<section class="panel page-panel"><div class="panel-head"><div><h2 class="panel-title">Spare-parts inventory</h2><p class="panel-subtitle">Repair completion can consume parts from this community stock and add their cost to the repair record.</p></div>${userCanManage()?'<button class="button primary" id="addInventoryPart">Add stock item</button>':''}</div><div id="inventoryTable">Loading parts inventory…</div></section>`;
}

async function loadSpareParts(){
  const root=document.getElementById('inventoryTable');if(!root)return;
  try{
    const {parts}=await apiRequest('/maintenance/inventory');
    root.innerHTML=parts.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>PART</th><th>SKU</th><th>WATER POINT</th><th>STOCK</th><th>REORDER AT</th><th>UNIT COST (ETB)</th><th></th></tr></thead><tbody>${parts.map(part=>`<tr><td>${esc(part.name)}${part.lowStock?' <span class="pill urgent">Low stock</span>':''}</td><td>${esc(part.sku||'—')}</td><td>${esc(part.waterPoint?.name||'Community stock')}</td><td>${esc(part.quantity)} ${esc(part.unit)}</td><td>${esc(part.reorderLevel)} ${esc(part.unit)}</td><td>${Number(part.unitCost).toLocaleString(displayLocale(),{minimumFractionDigits:2})}</td><td>${userCanManage()?`<button class="text-link" data-stock-adjust="${part.id}">Adjust stock</button>`:''}</td></tr>`).join('')}</tbody></table></div>`:emptyState('No spare parts registered','Add pumps, seals, pipes, or other repair supplies to this community inventory.');
    root.querySelectorAll('[data-stock-adjust]').forEach(button=>button.addEventListener('click',async()=>{
      const change=window.prompt('Enter stock change (positive to add, negative to remove):');if(change===null)return;
      const reason=window.prompt('Reason for this stock adjustment (required):');if(!reason)return;
      try{await apiRequest(`/maintenance/inventory/${button.dataset.stockAdjust}/adjust`,{method:'POST',body:{change:Number(change),reason}});await loadSpareParts();toast('Inventory stock adjusted.');}catch(error){toast(error.message);}
    }));
  }catch(error){root.textContent=error.message;}
}

function addInventoryPart(){
  const community=currentUser.role==='ADMIN'?field('Community','communityId',null,data.communities.map(item=>({value:String(item.id),label:item.name})),true):'';
  const pointChoices=data.points.map(point=>({value:String(point.id),label:point.name}));
  openModal('Add spare part',community+field('Part name','name','text',null,true)+field('SKU (optional)','sku','text',null,false,'',false)+field('Unit','unit','text',null,false,'piece')+field('Starting quantity','quantity','number',null,false,'0')+field('Reorder threshold','reorderLevel','number',null,false,'0')+field('Unit cost (ETB)','unitCost','number',null,false,'0')+field('Assign to water point (optional)','waterPointId',null,[{value:'',label:'Community stock'},...pointChoices],false,''),async values=>{
    const body={name:values.name,sku:values.sku||null,unit:values.unit||'piece',quantity:Number(values.quantity),reorderLevel:Number(values.reorderLevel),unitCost:Number(values.unitCost),waterPointId:values.waterPointId?Number(values.waterPointId):null};
    if(currentUser.role==='ADMIN')body.communityId=Number(values.communityId);
    await apiRequest('/maintenance/inventory',{method:'POST',body});
    await loadSpareParts();return{message:'Spare part added to inventory.'};
  },'MAINTENANCE INVENTORY');
}

function bindInventoryPanel(){
  document.getElementById('addInventoryPart')?.addEventListener('click',addInventoryPart);
  loadSpareParts();
}
