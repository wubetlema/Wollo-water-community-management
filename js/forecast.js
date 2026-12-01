let forecastSnapshot = null;

function forecastPage(){
  const forecasts=forecastSnapshot?.forecasts||[];
  const riskLabel=value=>({LOW_NOW:'Threshold reached',SHORTAGE_RISK:'Possible within 30 days',WATCH:'Declining',NO_CURRENT_RISK:'No current signal',INSUFFICIENT_DATA:'More measurements needed'})[value]||value;
  return `${pageHead('SUPPLY PLANNING','Water-level outlook','Manual-measurement trend with rolling historical error and a defined prediction interval.',`<button class="button secondary" id="refreshForecast">Refresh estimate</button>`)}${!forecastSnapshot?'<section class="panel page-panel">Loading measurement history…</section>':`<section class="panel page-panel"><p>${esc(forecastSnapshot.method)}</p><div class="table-wrap"><table class="data-table"><thead><tr><th>WATER POINT</th><th>COMMUNITY</th><th>LEVEL / LIMIT</th><th>TREND</th><th>ESTIMATED TIME TO LIMIT</th><th>30-DAY ESTIMATE (95% PI)</th><th>ROLLING BACKTEST</th><th>RECOMMENDATION</th></tr></thead><tbody>${forecasts.map(item=>{const forecast=item.forecast30Day;const backtest=item.backtestCount>=5?`${item.backtestCount} holdouts · MAE ${item.maePercentPoints} pp · RMSE ${item.rmsePercentPoints} pp · interval covered ${item.intervalCoveragePercent??'—'}% (${item.coverageCount})`:item.backtestCount?`${item.backtestCount} holdouts; need 5 for summary`:'No later readings to validate yet';return `<tr><td><b>${esc(item.name)}</b></td><td>${esc(item.community||'—')}</td><td>${item.waterLevelPercent==null?'—':`${esc(item.waterLevelPercent)}% / ${esc(item.thresholdPercent)}%`}</td><td>${esc(item.trend==='DECLINING'?'Declining':item.trend==='RISING'?'Rising':pretty(item.trend))}</td><td>${item.daysUntilThreshold==null?esc(riskLabel(item.risk||item.trend)):item.daysUntilThreshold===0?'At or below limit':`${item.daysUntilThreshold} days (estimate)`}</td><td>${forecast?`${forecast.pointEstimatePercent}% (${forecast.lower95Percent==null?'interval unavailable':`${forecast.lower95Percent}–${forecast.upper95Percent}%`})`:'—'}</td><td>${esc(backtest)}</td><td>${esc(item.recommendation)}</td></tr>`;}).join('')||'<tr><td colspan="8">No water points available for forecasting.</td></tr>'}</tbody></table></div><p class="subheading">Estimate generated ${esc(timeLabel(forecastSnapshot.generatedAt))}. “pp” means water-level percentage points. 95% PI is an approximate range for an individual future reading under the stated model assumptions; this is not a shortage probability or public safety decision.</p></section>`}`;
}

async function loadForecast(){
  try{forecastSnapshot=await apiRequest('/dashboard/forecast');render();}
  catch(error){toast(error.message);}
}

function bindForecast(){document.getElementById('refreshForecast')?.addEventListener('click',loadForecast);}
