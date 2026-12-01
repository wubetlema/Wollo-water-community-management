// Small dependency-free SVG chart helper for the dashboard and report pages.
(() => {
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function barChart(title,rows,labelKey,valueKey){
    const width=620,height=230,left=42,bottom=36,plotH=height-bottom-20,max=Math.max(1,...rows.map(r=>Number(r[valueKey]||0))),barW=Math.min(46,Math.max(16,460/Math.max(rows.length,1)-10)),gap=rows.length?(460-rows.length*barW)/(rows.length+1):0;
    const bars=rows.map((row,index)=>{const value=Number(row[valueKey]||0),barHeight=value/max*plotH,x=left+gap*(index+1)+barW*index,y=height-bottom-barHeight;return `<rect x="${x}" y="${y}" width="${barW}" height="${barHeight}" rx="5" fill="#438d6d"><title>${esc(row[labelKey])}: ${value}</title></rect><text x="${x+barW/2}" y="${height-bottom+16}" text-anchor="middle" font-size="10" fill="#6c7d73">${esc(String(row[labelKey]).slice(0,10))}</text><text x="${x+barW/2}" y="${Math.max(12,y-5)}" text-anchor="middle" font-size="10" fill="#355145">${value}</text>`}).join('');
    const summary=rows.length?`${t(title)}: ${rows.map(row=>`${t(row[labelKey])} ${Number(row[valueKey]||0)}`).join('; ')}`:t('No data in this date range');
    return `<article class="panel chart-panel"><h2 class="panel-title">${esc(title)}</h2><svg class="analytics-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(summary)}"><line x1="${left}" y1="${height-bottom}" x2="${width-18}" y2="${height-bottom}" stroke="#dce6df"/>${bars||`<text x="50%" y="50%" text-anchor="middle" fill="#718078">No data in this date range</text>`}</svg><p class="chart-summary" aria-label="Chart data summary">${esc(summary)}</p></article>`;
  }
  window.WolloCharts={barChart};
})();
