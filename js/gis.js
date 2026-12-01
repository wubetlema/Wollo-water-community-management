let welloMap = null;
let mapPoints = [];
let mapDistanceSort = false;
let mapLibraryPromise = null;

function gisPage() {
  return `${pageHead('GEOGRAPHIC MONITORING','Water point map','View water point status, reported test results, and the independently reviewed safety state.')}<section class="panel page-panel"><div class="toolbar"><label>Status <select id="mapStatus"><option value="">All statuses</option><option value="OPERATIONAL">Operational</option><option value="MAINTENANCE">Maintenance</option><option value="INACTIVE">Inactive</option><option value="PERMANENTLY_CLOSED">Permanently closed</option></select></label><label>Woreda <input id="mapWoreda" maxlength="120" placeholder="Filter by woreda"></label><label>Kebele <input id="mapKebele" maxlength="120" placeholder="Filter by kebele"></label><button class="button secondary" id="nearbyPoints">Find nearby</button></div><p class="map-legend"><span>● Operational</span><span>● Maintenance</span><span>● Low water / retest</span><span>● Do not use / reported unsafe</span></p><div id="waterMap" class="water-map" role="region" aria-label="Map of community water points"></div><div id="mapFallback" class="table-wrap" hidden></div><p id="mapMessage" class="subheading" aria-live="polite"></p></section>`;
}

function leafletReady() {
  if (window.L) return Promise.resolve();
  if (mapLibraryPromise) return mapLibraryPromise;
  mapLibraryPromise = new Promise((resolve, reject) => {
    const css = document.createElement('link'); css.rel='stylesheet';css.href='https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';document.head.append(css);
    const script=document.createElement('script');script.src='https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';script.onload=resolve;script.onerror=()=>reject(new Error('Map library could not load. The water-point list is still available below.'));document.head.append(script);
  });
  return mapLibraryPromise;
}

function markerColor(point) {
  if (point.waterSafetyStatus === 'DO_NOT_USE' || point.latestWaterQuality === 'UNSAFE') return '#bb3939';
  if (point.waterSafetyStatus === 'RETEST_REQUIRED' || point.lowWater) return '#d68a20';
  return ({ OPERATIONAL:'#31815d', MAINTENANCE:'#477eaa', INACTIVE:'#888f8a', PERMANENTLY_CLOSED:'#554e58' })[point.status] || '#31815d';
}

function renderMapFallback(points, message='') {
  const fallback=document.getElementById('mapFallback');
  if(message)document.getElementById('mapMessage').textContent=message;
  fallback.hidden=false;
  fallback.innerHTML=`<table class="data-table"><thead><tr><th>Water point</th><th>Community</th><th>Woreda / kebele</th><th>Status / safety</th><th>Water level</th><th>Latest reported test</th><th>Distance</th></tr></thead><tbody>${points.map(p=>`<tr><td>${esc(p.name)}</td><td>${esc(p.community?.name||'—')}</td><td>${esc([p.community?.woreda,p.community?.kebele].filter(Boolean).join(' / ')||'—')}</td><td>${esc(pretty(p.status))}<small>${esc(pretty(p.waterSafetyStatus||'UNKNOWN'))}</small></td><td>${p.waterLevelPercent==null?'—':`${esc(p.waterLevelPercent)}%`}</td><td>${esc(p.latestWaterQuality?`${p.latestWaterQuality} · ${p.latestWaterQualityVerification==='VERIFIED'?'verified':'unverified'}`:'Not tested')}</td><td>${p.distanceKm==null?'—':`${p.distanceKm.toFixed(1)} km`}</td></tr>`).join('')||'<tr><td colspan="7">No mapped water points match these filters.</td></tr>'}</tbody></table>`;
}

function drawWaterMap(points) {
  mapPoints=points;
  renderMapFallback(points);
  const located=points.filter(p=>p.latitude!==null&&p.latitude!==undefined&&p.longitude!==null&&p.longitude!==undefined&&Number.isFinite(Number(p.latitude))&&Number.isFinite(Number(p.longitude)));
  if(!located.length){document.getElementById('waterMap').hidden=true;document.getElementById('mapMessage').textContent='No water points have GPS coordinates yet. The list below shows unmapped assets.';return;}
  document.getElementById('waterMap').hidden=false;
  if(!window.L){renderMapFallback(points,'Interactive map is unavailable; use the water-point list below.');return;}
  if(!welloMap){welloMap=L.map('waterMap').setView([9.145,40.489],6);L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap contributors'}).addTo(welloMap);}
  if(welloMap._welloMarkers)welloMap.removeLayer(welloMap._welloMarkers);
  const markers=L.featureGroup();
  for(const point of located){
    const color=markerColor(point),icon=L.divIcon({className:'wollo-marker-wrap',html:`<span class="wollo-marker" style="background:${color}"></span>`,iconSize:[24,24],iconAnchor:[12,12]});
    const marker=L.marker([Number(point.latitude),Number(point.longitude)],{icon,title:point.name});
    const popup=document.createElement('div');popup.innerHTML=`<b></b><br><span></span><br><span></span><br><a target="_blank" rel="noopener">Open directions ↗</a>`;
    popup.querySelector('b').textContent=point.name;popup.querySelectorAll('span')[0].textContent=`${point.community?.name||'Community'} · ${pretty(point.status)}`;popup.querySelectorAll('span')[1].textContent=`${point.waterLevelPercent==null?'No recent measurement':`Water ${point.waterLevelPercent}%`}${point.lowWater?' · LOW WATER':''}${point.latestWaterQuality==='UNSAFE'?' · UNSAFE TEST':''}`;
    const link=popup.querySelector('a');link.href=`https://www.openstreetmap.org/?mlat=${encodeURIComponent(point.latitude)}&mlon=${encodeURIComponent(point.longitude)}#map=16/${encodeURIComponent(point.latitude)}/${encodeURIComponent(point.longitude)}`;
    marker.bindPopup(popup).addTo(markers);
  }
  markers.addTo(welloMap);welloMap._welloMarkers=markers;if(located.length>1)welloMap.fitBounds(markers.getBounds().pad(.15));else welloMap.setView([Number(located[0].latitude),Number(located[0].longitude)],13);setTimeout(()=>welloMap.invalidateSize(),50);
  document.getElementById('mapMessage').textContent=`${located.length} mapped of ${points.length} water points. Red means do-not-use or reported unsafe; amber means retest required or low water. A SAFE test is not verified until independently reviewed.`;
}

async function loadWaterMap(){
  const params=new URLSearchParams();for(const key of ['status','woreda','kebele']){const value=document.getElementById(`map${key[0].toUpperCase()}${key.slice(1)}`)?.value?.trim();if(value)params.set(key,value);}
  try{const {waterPoints}=await apiRequest(`/water-points/map${params.size?`?${params}`:''}`);drawWaterMap(waterPoints);}
  catch(error){const snapshotPoints=(data.points||[]).map(point=>({id:point.id,name:point.name,latitude:point.latitude,longitude:point.longitude,status:point.rawStatus,waterLevelPercent:point.lowWater?Number.parseInt(point.level,10):null,lowWater:point.lowWater,lowWaterThresholdPercent:point.threshold,community:{name:currentUser.community?.name||'Your community'},latestWaterQuality:null}));document.getElementById('mapMessage').textContent=`${error.message} Showing the last saved water-point list.`;drawWaterMap(snapshotPoints);}
}

function bindGISMap(){
  if(!document.getElementById('waterMap'))return;
  for(const id of ['mapStatus','mapWoreda','mapKebele'])document.getElementById(id)?.addEventListener(id==='mapStatus'?'change':'change',loadWaterMap);
  document.getElementById('nearbyPoints')?.addEventListener('click',()=>{
    if(!navigator.geolocation)return toast('Location is not available on this device.');
    navigator.geolocation.getCurrentPosition(position=>{
      const {latitude,longitude}=position.coords;const radians=value=>value*Math.PI/180;
      mapPoints.forEach(point=>{if(point.latitude==null||point.longitude==null){point.distanceKm=null;return;}const dLat=radians(Number(point.latitude)-latitude),dLon=radians(Number(point.longitude)-longitude),a=Math.sin(dLat/2)**2+Math.cos(radians(latitude))*Math.cos(radians(Number(point.latitude)))*Math.sin(dLon/2)**2;point.distanceKm=6371*2*Math.atan2(Math.sqrt(a),Math.sqrt(1-a));});
      mapDistanceSort=true;mapPoints.sort((a,b)=>(a.distanceKm??Infinity)-(b.distanceKm??Infinity));renderMapFallback(mapPoints,'Sorted by straight-line distance from your current location.');
    },()=>toast('Allow location access to find nearby water points.'),{enableHighAccuracy:false,timeout:10000});
  });
  loadWaterMap();leafletReady().then(()=>drawWaterMap(mapPoints)).catch(error=>{document.getElementById('mapMessage').textContent=error.message;});
}
