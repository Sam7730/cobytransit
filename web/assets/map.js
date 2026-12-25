import {streetTile} from './street-tiles.js';
import './vendor/leaflet.js';
import {installBusDemo} from './bus-demo.js';
import {freshVehicle, SERVICE_BOUNDS} from './live-data.js';
const L=window.L, $=id=>document.getElementById(id);
// Bus positions refresh quickly while a bus is live; otherwise, and for traffic, every 30 s.
const LIVE_POLL_MS=6000, IDLE_POLL_MS=30000, TRAFFIC_MS=30000;
function textNode(tag,text){const node=document.createElement(tag);node.textContent=text;return node;}
function popup(title,lines){const box=document.createElement('div');box.append(textNode('strong',title));for(const line of lines)box.append(textNode('p',line));return box;}
export class TransitMap {
 constructor(data,routes,onStop,onCounty,options={}){
  this.data=data;this.routes=routes;this.onStop=onStop;this.onCounty=onCounty;this.onLocate=options.onLocate;this.onLocateError=options.onLocateError;this.selected='2';this.activeTrip=null;this.activeStop=null;this.mode='all';this.custom=new Set();this.vehicles=[];this.vehicleMarkers=new Map();this.incidents=[];this.showStops=true;
  this.map=L.map('map-container',{zoomControl:false,attributionControl:false,zoomSnap:.25,minZoom:8,maxZoom:18,zoomAnimation:!matchMedia('(prefers-reduced-motion: reduce)').matches}).setView([42.59,-74.44],10);
  this.map.setMaxBounds([[41.9,-75.3],[43.3,-73.2]]);
  const CheckedTiles=L.TileLayer.extend({createTile(coords,done){const tile=document.createElement('img');tile.alt='';tile._request=new AbortController();streetTile(this.getTileUrl(coords),tile._request.signal).then(blob=>{if(tile._request.signal.aborted)return;tile._blobURL=URL.createObjectURL(blob);tile.onload=()=>{URL.revokeObjectURL(tile._blobURL);done(null,tile);};tile.onerror=()=>{URL.revokeObjectURL(tile._blobURL);done(Error('Street tile unavailable'),tile);};tile.src=tile._blobURL;}).catch(error=>{if(!tile._request.signal.aborted)done(error,tile);});return tile;}});
  this.streets=new CheckedTiles('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19}).addTo(this.map);
  this.streets.on('tileunload',event=>{event.tile._request?.abort();if(event.tile._blobURL)URL.revokeObjectURL(event.tile._blobURL);});
  this.streets.on('tileerror',()=>{$('geometry-note').textContent='Street tiles unavailable · routes and stops remain available';});
  this.streets.on('load',()=>{if(this.streets.getContainer()?.querySelector('.leaflet-tile-loaded'))$('geometry-note').textContent='GTFS route reference · confirm boarding locations';});
  this.map.createPane('serviceAreas');this.map.getPane('serviceAreas').style.zIndex='360';this.serviceLayers=L.layerGroup().addTo(this.map);this.overlays=[];this.loadServiceMaps();
  this.routeLayers=L.layerGroup().addTo(this.map);this.stopLayers=L.layerGroup().addTo(this.map);this.vehicleLayers=L.layerGroup().addTo(this.map);this.incidentLayers=L.layerGroup().addTo(this.map);
  new ResizeObserver(()=>this.map.invalidateSize({pan:false})).observe($('map-container'));
  $('zoom-in').onclick=()=>this.map.zoomIn();$('zoom-out').onclick=()=>this.map.zoomOut();$('reset-map').onclick=()=>this.fit();
  $('local-view').onclick=()=>{this.map.setView([42.679,-74.48],14);this.setRegion(false);};
  $('county-view').onclick=()=>this.county();
  $('basemap').onclick=()=>{const on=this.map.hasLayer(this.streets);if(on)this.streets.remove();else this.streets.addTo(this.map);$('basemap').setAttribute('aria-pressed',String(!on));$('basemap').querySelector('span').textContent=on?'off':'on';$('osm-credit').hidden=on;$('geometry-note').textContent=on?'Agency geometry · street map off':'GTFS route reference · confirm boarding locations';};
  for(const mode of ['selected','all','none'])$(`routes-${mode}`).onclick=()=>{this.mode=mode;this.activeStop=null;if(mode==='none')this.draw();else this.fit();};
  this.buildRouteChecklist();
  $('locate-me').onclick=()=>this.locate();
  $('show-county').disabled=true;this.loadCounty();
  $('show-county').onchange=e=>{if(!this.countyLayer)return;if(e.target.checked)this.countyLayer.addTo(this.map);else this.countyLayer.remove();};
  $('show-stops').onchange=e=>{this.showStops=e.target.checked;this.draw();};
  $('traffic-flow').onchange=e=>this.toggleFlow(e.target.checked);
  $('traffic-incidents').onchange=()=>this.drawIncidents();
  $('live-refresh').onclick=()=>{this.trafficAt=0;this.refresh();};
  $('fullscreen-map').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.querySelector('.map-area').requestFullscreen();}catch{$('geometry-note').textContent='Full screen is unavailable in this browser.';}};
  document.addEventListener('fullscreenchange',()=>{const full=!!document.fullscreenElement;$('fullscreen-map').setAttribute('aria-pressed',String(full));this.map.invalidateSize();});
  this.expiryTimer=setInterval(()=>this.drawVehicles(),5000);
  document.addEventListener('visibilitychange',()=>{if(document.hidden){clearTimeout(this.pollTimer);this.trafficAt=0;this.vehicles=[];this.incidents=[];this.drawVehicles();this.drawIncidents();this.toggleFlow(false);$('live-status').textContent='Paused while this tab is hidden';}else this.refresh();});
  window.addEventListener('offline',()=>{this.trafficAt=0;this.vehicles=[];this.incidents=[];this.drawVehicles();this.drawIncidents();this.toggleFlow(false);$('traffic-flow').checked=false;$('live-status').textContent='Offline · live locations unavailable';$('traffic-status').textContent='Offline · check conditions when reconnected';});
  window.addEventListener('online',()=>this.refresh());
  if(new URLSearchParams(location.search).get('demo')==='1')this.busDemo=installBusDemo(this);
  this.refresh();
 }
 async loadServiceMaps(){
  try{const response=await fetch('./assets/service-overlays.json',{signal:AbortSignal.timeout(8000)});if(!response.ok)throw Error('Service maps unavailable');const data=await response.json();
   if(!Array.isArray(data.features)||data.features.length>100||!data.features.every(f=>['5','20','23'].includes(f.properties?.route)))throw Error('Invalid service maps');
   this.overlays=data.features;if(this.mode==='selected'&&!this.activeStop&&['5','20','23'].includes(this.selected))this.fit();else this.draw();
  }catch{this.overlays=[];}
 }
 drawServiceMaps(){
  this.serviceLayers.clearLayers();
  if(this.mode==='none')return;
  const features=this.overlays.filter(f=>this.shows(f.properties.route));
  L.geoJSON(features,{
   pane:'serviceAreas',style:feature=>feature.geometry.type==='Point'?{color:'#8c5d14',weight:2,fillColor:'#ffe2a6',fillOpacity:1}:{color:'#a47a2a',weight:1.5,dashArray:'4 4',fillColor:'#d7c17e',fillOpacity:.16},
   pointToLayer:(feature,latlng)=>L.circleMarker(latlng,{radius:6,color:'#8c5d14',weight:2,fillColor:'#ffe2a6',fillOpacity:1}),
   onEachFeature:(feature,layer)=>{
    const p=feature.properties,area=p.kind==='reservation-area';
    const box=popup(`${p.name} · Route ${p.route}`,[area?`${p.days} · reservation pickup area`:'Location shown on the agency’s map',area?'Call SCPT to confirm pickup for your address. The shaded area is not a fixed bus path.':'Reservations required. Confirm the location and service time with SCPT; map entries can differ from the timetable.']);
    const link=textNode('a','Official route details →');link.href=`https://ridescpt.com/index.php/routes/route-${p.route}`;link.target='_blank';link.rel='noopener noreferrer';box.append(link);
    layer.bindTooltip(textNode('span',`Route ${p.route} · ${p.name} · reserve ahead`)).bindPopup(box);
    layer.on('add',()=>{const element=layer.getElement();if(!element)return;element.setAttribute('tabindex','0');element.setAttribute('role','button');element.setAttribute('aria-label',`Agency map ${area?'area':'location'}: ${p.name}, Route ${p.route}`);element.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();layer.openPopup();}});});
   }
  }).addTo(this.serviceLayers);
 }
 async loadCounty(){
  try{
   const response=await fetch('./assets/schoharie-county.json',{signal:AbortSignal.timeout(8000)});if(!response.ok)throw Error('Boundary unavailable');const geo=await response.json();
   if(geo.features?.length!==1||geo.features[0].properties?.GEOID!=='36095')throw Error('Wrong county');
   this.map.createPane('countyBoundary');this.map.getPane('countyBoundary').style.zIndex='350';
   this.countyLayer=L.geoJSON(geo,{pane:'countyBoundary',style:{color:'#576f52',weight:2,dashArray:'7 6',fillColor:'#b1d38e',fillOpacity:.08},interactive:false}).addTo(this.map);
   $('show-county').disabled=false;
  }catch{$('show-county').checked=false;$('show-county').closest('label').append(textNode('small',' · unavailable'));}
 }
 county(){this.activeTrip=null;this.mode='all';this.activeStop=null;this.onCounty?.();this.map.invalidateSize({pan:false});this.map.fitBounds([[42.35502,-74.71158],[42.82956,-74.16468]],{paddingTopLeft:[30,155],paddingBottomRight:[55,this.bottomInset(75)]});this.setRegion(true);this.draw();}
 setRegion(regional){$('county-view').classList.toggle('active',regional);$('local-view').classList.toggle('active',!regional);$('map-place').textContent=regional?'Schoharie County':'Cobleskill, New York';}
 selectTrip(id){const trip=this.data.trips.find(t=>t.id===id);if(!trip)return;this.activeTrip=id;this.selected=trip.route;this.activeStop=null;this.mode='selected';this.fit();}
 select(id){this.activeTrip=null;this.selected=id;this.activeStop=null;this.mode='selected';this.fit();}
 stop(id){this.activeStop=id;const s=this.data.stops[id];this.map.invalidateSize({pan:false});this.centerAbove([s.lat,s.lon],16);this.draw();}
 // Route filter: 'all', 'none', 'selected' (one route, optionally one run) or 'custom' (checklist).
 shows(route){return this.mode==='all'||(this.mode==='selected'?route===this.selected:this.mode==='custom'&&this.custom.has(route));}
 tripVisible(t){return this.mode==='selected'?t.route===this.selected&&(!this.activeTrip||t.id===this.activeTrip):this.shows(t.route);}
 shownRoutes(){return this.mode==='selected'?[this.selected]:this.mode==='custom'?[...this.custom]:[];}
 buildRouteChecklist(){
  const box=$('route-checklist');box.replaceChildren();
  for(const r of this.routes){const label=document.createElement('label'),input=document.createElement('input'),swatch=textNode('span','');
   input.type='checkbox';input.value=r.id;input.checked=true;input.onchange=()=>this.showRoutes([...box.querySelectorAll('input:checked')].map(i=>i.value));
   swatch.className='route-swatch';swatch.style.background=r.color;swatch.setAttribute('aria-hidden','true');
   label.append(input,swatch,textNode('span',`${r.id==='campus'?'SUNY':r.id} · ${r.name}`));box.append(label);}
 }
 showRoutes(list){
  const ids=this.routes.map(r=>r.id),wanted=ids.filter(id=>list.includes(id));this.activeTrip=null;this.activeStop=null;
  if(wanted.length===ids.length){this.mode='all';this.custom=new Set();}else if(!wanted.length){this.mode='none';this.custom=new Set();this.draw();return;}else{this.mode='custom';this.custom=new Set(wanted);}
  this.fit();
 }
 // Keep the checklist and the shareable ?routes= link in step with what is drawn.
 syncRouteFilter(){
  for(const input of document.querySelectorAll('#route-checklist input'))input.checked=this.shows(input.value);
  const url=new URL(location.href),value=this.mode==='custom'?[...this.custom].join(','):null;
  if((url.searchParams.get('routes')||null)!==value){if(value)url.searchParams.set('routes',value);else url.searchParams.delete('routes');history.replaceState(history.state,'',url);}
 }
 // On phones the details sheet covers the bottom of the map; keep routes and stops above it.
 bottomInset(fallback){if(!matchMedia('(max-width:800px)').matches)return fallback;const sheet=document.querySelector('.detail-sheet');return sheet?Math.round(sheet.getBoundingClientRect().height)+40:fallback;}
 // Centre a point in the part of the map the sheet leaves visible (computed up front,
 // because a pan after an animated zoom can be lost).
 centerAbove(latlng,zoom){const inset=this.bottomInset(0);if(!inset){this.map.setView(latlng,zoom);return;}this.map.setView(this.map.unproject(this.map.project(latlng,zoom).add([0,Math.round(inset/2)]),zoom),zoom);}
 fit(){
  this.map.invalidateSize({pan:false});
  const trips=this.data.trips.filter(t=>this.tripVisible(t)),points=trips.flatMap(t=>[...(this.data.shapes[t.shape]||[]),...t.calls.map(c=>{const stop=this.data.stops[c.stop];return [stop.lat,stop.lon];})]);
  if(this.mode==='all')points.push([42.35502,-74.71158],[42.82956,-74.16468]);
  if(this.mode!=='selected')for(const feature of this.overlays.filter(f=>this.shows(f.properties.route))){const bounds=L.geoJSON(feature).getBounds();if(bounds.isValid())points.push(bounds.getSouthWest(),bounds.getNorthEast());}
  if(points.length)this.map.fitBounds(L.latLngBounds(points),{paddingTopLeft:[30,165],paddingBottomRight:[55,this.bottomInset(85)],maxZoom:15});
  else if(this.mode==='selected'){const features=this.overlays.filter(f=>f.properties.route===this.selected);if(features.length)this.map.fitBounds(L.geoJSON(features).getBounds(),{paddingTopLeft:[35,180],paddingBottomRight:[60,this.bottomInset(85)],maxZoom:13});else this.map.setView(this.selected==='campus'?[42.675,-74.499]:[42.61,-74.4],this.selected==='campus'?14:10);}
  const shown=this.shownRoutes();this.setRegion(!(shown.length&&shown.every(r=>['2','2A','campus'].includes(r))));this.draw();
 }
 // One-shot "show my location". The position stays in this browser: it centres
 // the map and is handed to the page to list nearby stops. Pressing again hides it.
 async locate(){
  if(this.youLayer){this.clearLocation();return;}
  const b=$('locate-me');b.disabled=true;b.setAttribute('aria-busy','true');
  try{
   const {locateOnce}=await import('./locate.js'),pos=await locateOnce();
   if(!L.latLngBounds([[41.9,-75.3],[43.3,-73.2]]).contains([pos.lat,pos.lon])){this.onLocateError?.('You appear to be outside the area this map covers, so your position is not shown.');return;}
   this.youLayer=L.layerGroup([L.circle([pos.lat,pos.lon],{radius:Math.min(Math.max(pos.accuracy||0,10),3000),color:'#1a5fb4',weight:1,fillColor:'#3584e4',fillOpacity:.12,interactive:false}),L.circleMarker([pos.lat,pos.lon],{radius:8,color:'#fff',weight:3,fillColor:'#1a5fb4',fillOpacity:1,interactive:false})]).addTo(this.map);
   b.setAttribute('aria-pressed','true');b.setAttribute('aria-label','Hide my location');
   this.onLocate?.(pos);this.map.invalidateSize({pan:false});this.centerAbove([pos.lat,pos.lon],Math.max(this.map.getZoom(),15));
  }catch(error){this.onLocateError?.(error?.message||'Your location could not be found.');}
  finally{b.disabled=false;b.removeAttribute('aria-busy');}
 }
 clearLocation(){this.youLayer?.remove();this.youLayer=null;const b=$('locate-me');b.setAttribute('aria-pressed','false');b.setAttribute('aria-label','Show my location');}
 draw(){
  this.map.invalidateSize({pan:false});this.drawServiceMaps();this.routeLayers.clearLayers();this.stopLayers.clearLayers();
  this.busDemo?.sync();
  for(const mode of ['selected','all','none'])$(`routes-${mode}`).setAttribute('aria-pressed',String(this.mode===mode));
  this.syncRouteFilter();
  const trips=this.data.trips.filter(t=>this.tripVisible(t));
  const shapes=new Set();
  for(const trip of trips){const key=`${trip.route}/${trip.shape}`;if(shapes.has(key))continue;shapes.add(key);const color=this.routes.find(r=>r.id===trip.route)?.color||'#1d7356',points=this.data.shapes[trip.shape];
   L.polyline(points,{color:'#fff',weight:8,opacity:.9,interactive:false}).addTo(this.routeLayers);
   L.polyline(points,{color,weight:4,opacity:.95,dashArray:['1','2'].includes(trip.route)?'8 5':null}).bindTooltip(textNode('span',`SCPT Route ${trip.route}`)).addTo(this.routeLayers);
  }
  const ids=new Set(this.showStops?trips.flatMap(t=>t.calls.map(c=>c.stop)):[]);if(this.activeStop)ids.add(this.activeStop);
  const run=this.mode==='selected'&&this.activeTrip?trips.find(t=>t.id===this.activeTrip):null;
  for(const id of ids){const s=this.data.stops[id],visits=run?run.calls.flatMap((c,i)=>c.stop===id?[i+1]:[]):[],label=textNode('span',visits.join(' · '));
   const marker=visits.length?L.marker([s.lat,s.lon],{icon:L.divIcon({className:'run-stop-marker',html:label,iconSize:[Math.max(30,visits.length*24),30],iconAnchor:[Math.max(30,visits.length*24)/2,15]}),title:`${s.name} · visits ${visits.join(', ')}`}):L.circleMarker([s.lat,s.lon],{radius:id===this.activeStop?9:5,weight:2,color:'#183e35',fillColor:'#fff',fillOpacity:1});marker.addTo(this.stopLayers);
   marker.bindTooltip(textNode('span',s.name+(s.locationNote?' · confirm map location':'')));marker.on('click',()=>this.onStop(id));
   const element=marker.getElement();element.setAttribute('tabindex','0');element.setAttribute('role','button');element.setAttribute('aria-label',`View stop: ${s.name}${visits.length?' · visits '+visits.join(', '):''}`);element.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();this.onStop(id);}});
  }
  const shown=this.shownRoutes(),hasOverlay=this.overlays.some(f=>shown.includes(f.properties.route));
  $('map-empty').hidden=trips.length>0||!shown.length;
  $('map-empty').textContent=hasOverlay?'Agency reservation areas or map locations are shown. Confirm your pickup with SCPT; no fixed bus path is implied.':'This service has no fixed route line on this map. See the booking details below or check the official schedule.';
  this.drawVehicles();
 }
 drawVehicles(){
  const fresh=this.vehicles.filter(v=>freshVehicle(v));
  const visible=fresh.filter(v=>this.mode==='selected'?v.routeId===this.selected:this.shows(v.routeId));
  const visibleIds=new Set(visible.map(v=>v.id));for(const [id,marker] of this.vehicleMarkers)if(!visibleIds.has(id)){cancelAnimationFrame(marker._glide);clearTimeout(marker._settle);this.vehicleLayers.removeLayer(marker);this.vehicleMarkers.delete(id);}
  for(const v of visible){let marker=this.vehicleMarkers.get(v.id);if(!marker){
   marker=L.marker([v.lat,v.lon],{icon:this.busIcon(v.routeId),title:`Bus ${v.label}, route ${v.routeId}`,alt:`Live bus ${v.label}`,zIndexOffset:1000}).addTo(this.vehicleLayers);
   marker._target=[v.lat,v.lon];marker._time=v.timestamp;marker._route=v.routeId;this.vehicleMarkers.set(v.id,marker);}
   // A new reading: glide to it over the time since the previous reading, so the bus keeps moving until the next one.
   if(marker._target[0]!==v.lat||marker._target[1]!==v.lon){this.glide(marker,[v.lat,v.lon],(v.timestamp-marker._time)*1000);marker._target=[v.lat,v.lon];marker._time=v.timestamp;}
   if(marker._route!==v.routeId){marker.setIcon(this.busIcon(v.routeId));marker._route=v.routeId;}
   marker.bindPopup(popup(`Bus ${v.label} · Route ${v.routeId}`,[`GPS measured ${new Date(v.timestamp*1000).toLocaleTimeString('en-US',{timeZone:'America/New_York'})} ET · ${Math.max(0,Math.floor(Date.now()/1000-v.timestamp))} seconds ago`,'Between GPS readings the marker glides in a straight line, so it can trail the bus by a few seconds.','Location only. Use the timetable for scheduled departures; no live arrival prediction is provided.']));
  }
  if(this.vehicles.length&&!fresh.length)$('live-status').textContent='GPS positions expired · waiting for fresh data';
  $('gps-badge').textContent=fresh.length?`${fresh.length} live buses`:'Scheduled times';
  $('gps-badge').dataset.live=String(fresh.length>0);
  $('live-summary').textContent=fresh.length?`${visible.length} buses shown for your route filter. GPS expires after 90 seconds.${this.activeTrip?' Vehicles are matched to the route, not this specific run.':''}`:'No current bus positions to display.';
 }
 // A bus badge in the route's colour with the route number, plus a soft "live" pulse.
 // Built with DOM nodes (no HTML strings); the colour is set through the CSSOM.
 busIcon(routeId){
  const route=this.routes.find(r=>r.id===routeId),text=routeId==='campus'?'SUNY':String(routeId),NS='http://www.w3.org/2000/svg';
  const box=document.createElement('span'),pulse=textNode('span',''),body=document.createElement('span'),label=textNode('span',text),svg=document.createElementNS(NS,'svg'),use=document.createElementNS(NS,'use');
  box.className='bus-marker';box.style.setProperty('--bus-color',route?.color||'#175d47');pulse.className='bus-marker-pulse';body.className='bus-marker-body';label.className='bus-marker-label';
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');use.setAttribute('href','#bus');svg.append(use);body.append(svg,label);box.append(pulse,body);
  const width=40+text.length*9;
  return L.divIcon({className:'live-bus-marker',html:box,iconSize:[width,30],iconAnchor:[width/2,15],popupAnchor:[0,-16]});
 }
 // Straight-line glide between two real GPS readings. Jumps instead for reduced
 // motion, hidden tabs and implausible gaps (a reassigned or restarted device).
 glide(marker,to,ms){
  cancelAnimationFrame(marker._glide);clearTimeout(marker._settle);const from=marker.getLatLng(),gap=this.map.distance(from,to);
  if(matchMedia('(prefers-reduced-motion: reduce)').matches||document.hidden||gap<1||gap>3000||!(ms>0)){marker.setLatLng(to);return;}
  const duration=Math.min(Math.max(ms,2000),20000),start=performance.now();
  const step=now=>{const t=Math.min(1,(now-start)/duration);marker.setLatLng([from.lat+(to[0]-from.lat)*t,from.lng+(to[1]-from.lng)*t]);if(t<1)marker._glide=requestAnimationFrame(step);};
  marker._glide=requestAnimationFrame(step);
  // If the browser pauses animation frames, still land on the real reading.
  marker._settle=setTimeout(()=>{cancelAnimationFrame(marker._glide);marker.setLatLng(to);},duration+250);
 }
 toggleFlow(enabled){
  if(this.flow){this.flow.remove();this.flow=null;}
  if(!enabled)return;
  this.flow=L.tileLayer(`/api/traffic/tiles/{z}/{x}/{y}.png?t=${Math.floor(Date.now()/60000)}`,{opacity:.8,bounds:[[SERVICE_BOUNDS.south,SERVICE_BOUNDS.west],[SERVICE_BOUNDS.north,SERVICE_BOUNDS.east]],maxZoom:18}).addTo(this.map);
  this.flow.on('tileerror',()=>{$('traffic-status').textContent='Some traffic tiles could not load. Check 511NY for current conditions.';});
 }
 drawIncidents(){this.incidentLayers.clearLayers();if(!$('traffic-incidents').checked)return;
  for(const item of this.incidents){const color=item.category===8?'#ae2634':'#bc6811',lines=[item.description,[item.from,item.to].filter(Boolean).join(' → '),item.delay===null?'Delay not reported':`Reported delay: ${Math.ceil(item.delay/60)} min`];
   if(item.points.length>1)L.polyline(item.points,{color,weight:6,dashArray:'6 5'}).bindPopup(popup('Road incident',lines)).addTo(this.incidentLayers);
   const symbol=textNode('span',item.category===8?'×':'!');
   L.marker(item.points[Math.floor(item.points.length/2)],{icon:L.divIcon({className:'incident-marker',html:symbol,iconSize:[26,26]}),title:item.description}).bindPopup(popup('Road incident',lines)).addTo(this.incidentLayers);
  }
 }
 async refresh(){
  clearTimeout(this.pollTimer);if(this.refreshing||document.hidden)return;this.refreshing=true;$('live-refresh').disabled=true;
  const fetchJson=async path=>{const r=await fetch(path,{cache:'no-store',signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('Unavailable');return r.json();};
  const withTraffic=!this.trafficAt||Date.now()-this.trafficAt>=TRAFFIC_MS;
  const results=await Promise.allSettled([fetchJson('./api/vehicles'),withTraffic?fetchJson('./api/traffic'):null]);
  if(document.hidden||!navigator.onLine){this.refreshing=false;$('live-refresh').disabled=false;return;}
  const buses=results[0],traffic=results[1];
  if(buses.status==='fulfilled'&&Array.isArray(buses.value.vehicles)){this.vehicles=buses.value.vehicles;$('live-status').textContent=buses.value.message;}
  else{this.vehicles=[];$('live-status').textContent='Live bus service unavailable · use the published timetable';}
  this.drawVehicles();
  if(withTraffic){this.trafficAt=Date.now();
  if(traffic.status==='fulfilled'&&Array.isArray(traffic.value?.incidents)){
   const state=traffic.value;this.incidents=state.connected?state.incidents:[];$('traffic-status').textContent=state.message;
   $('traffic-updated').textContent=state.connected?`Traffic checked ${new Date(state.checkedAt).toLocaleTimeString('en-US',{timeZone:'America/New_York'})} ET · TomTom`:'';
   for(const id of ['traffic-flow','traffic-incidents']){$(id).disabled=!state.connected;if(!state.connected)$(id).checked=false;}
   $('traffic-options').hidden=!state.connected;$('traffic-credit').hidden=!state.connected;this.toggleFlow(state.connected&&$('traffic-flow').checked);
  }else{this.incidents=[];this.toggleFlow(false);for(const id of ['traffic-flow','traffic-incidents']){$(id).disabled=true;$(id).checked=false;}$('traffic-status').textContent='Traffic service unavailable · check 511NY';$('traffic-updated').textContent='';$('traffic-credit').hidden=true;$('traffic-options').hidden=true;}
  this.drawIncidents();}
  this.refreshing=false;$('live-refresh').disabled=false;
  if(!document.hidden)this.pollTimer=setTimeout(()=>this.refresh(),this.vehicles.some(v=>freshVehicle(v))?LIVE_POLL_MS:IDLE_POLL_MS);
 }
}
