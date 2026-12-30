import {validateAlerts,alertsFor} from './alerts.js';
import {studentCalendar,studentDay,routes,routeUrl,sources,notices,serviceDetails} from './catalog.js';
import {hasCalendar,departureGap,localNow,minutes,formatTime,activeService,tripRuns,requestStop,departures,upcomingDepartures,plan,validDate,lastDeparture,returnsFor,journeyOptions,nextJourney,stopService,stopNeighbours,nearestStops,formatDistance,parseRouteFilter} from './engine.js';
import {validateSnapshot,freshness} from './validation.js';
import {TransitMap} from './map.js';
const $=id=>document.getElementById(id),NS='http://www.w3.org/2000/svg';
function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;}
function icon(name){const s=document.createElementNS(NS,'svg'),u=document.createElementNS(NS,'use');u.setAttribute('href',`#${name}`);s.setAttribute('aria-hidden','true');s.append(u);return s;}
function link(text,url,cls){const a=el('a',cls,text);const parsed=new URL(url,location.href);if(!['https:','tel:'].includes(parsed.protocol)&&parsed.origin!==location.origin)throw Error('Unsupported link');a.href=url;if(parsed.protocol==='https:'&&parsed.origin!==location.origin){a.target='_blank';a.rel='noopener noreferrer';}return a;}
function button(text,cls,fn){const b=el('button',cls,text);b.type='button';b.onclick=fn;return b;}
function badge(r){return el('span',`route-badge r${r.id}`,r.id==='campus'?'SUNY':r.id==='20W'?'20W':r.id);}
let data,map,selected=null,side='routes',filter='all',query='',stopId=null,currentView='explore',toastTimer,offlineSnapshot=false,activeTrip=null,runDate=localNow().date,journey=null,plannerUsed=false,alertState='Checking service notices…',alertsLoading=false;
const storageKey='cobytransit:saved-stops:v1';let saved=new Set();
function toast(text){$('toast').textContent=text;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3500);}
function storeSaved(){try{localStorage.setItem(storageKey,JSON.stringify([...saved]));}catch{toast('Storage is unavailable. Saved stops will last for this visit only.');}}
function toggleSaved(id){if(saved.has(id))saved.delete(id);else if(saved.size<65)saved.add(id);storeSaved();renderList();renderSavedHome();if(stopId===id){showStop(id,false);$('detail').querySelector('.detail-actions button')?.focus({preventScroll:true});}toast(saved.has(id)?'Stop saved on this device.':'Stop removed from saved stops.');}
function renderList(){const body=$('service-list');body.replaceChildren();$('filters').hidden=side!=='routes';document.querySelectorAll('[data-side]').forEach(b=>{b.classList.toggle('active',b.dataset.side===side);b.setAttribute('aria-pressed',String(b.dataset.side===side));});
 if(side==='routes'){
 const list=routes.filter(r=>(filter==='all'||filter===r.group)&&[r.id,r.name,r.sub,...(serviceDetails[r.id]?.areas||[]),...data.trips.filter(t=>t.route===r.id).flatMap(t=>t.calls.map(c=>data.stops[c.stop].name))].join(' ').toLowerCase().includes(query));
 $('list-title').textContent='COUNTY & REGIONAL SERVICES';$('list-count').textContent=`${list.length} services`;
 for(const r of list){const b=button('',`route-card${selected===r.id?' selected':''}`,()=>selectRoute(r.id));b.setAttribute('aria-pressed',String(selected===r.id));b.setAttribute('aria-label',`Route ${r.id}: ${r.name}`);const copy=el('span','route-copy');copy.append(el('b','',r.name),el('small','',r.sub),el('small','route-meta',`${r.days}  ·  ${r.fare}${r.id==='3'?' · Check notice':''}`));b.append(badge(r),copy,el('span','route-arrow','›'));body.append(b);}
 if(!list.length)body.append(el('p','empty-list','No published service matches this search. Try another town or call SCPT at 518-234-0952 to check pickup options for your address.'));
 }else{
 const list=Object.values(data.stops).filter(s=>(side!=='saved'||saved.has(s.id))&&s.name.toLowerCase().includes(query)).sort((a,b)=>a.name.localeCompare(b.name));
 $('list-title').textContent=side==='saved'?'YOUR SAVED STOPS':'EXPLORE AGENCY STOPS';$('list-count').textContent=`${list.length} stop${list.length===1?'':'s'}`;
 for(const s of list){const row=el('div','stop-entry'),open=button('','stop-open',()=>showStop(s.id)),text=el('span');text.append(el('b','',s.name),el('small','',`Routes ${stopRoutes(s.id).join(', ')||'not used by imported trips'}`));open.append(icon('pin'),text);const save=button('',`save-stop${saved.has(s.id)?' saved':''}`,()=>toggleSaved(s.id));save.append(icon('star'));save.setAttribute('aria-label',`${saved.has(s.id)?'Unsave':'Save'} ${s.name}`);save.setAttribute('aria-pressed',String(saved.has(s.id)));row.append(open,save);body.append(row);}
 if(!list.length)body.append(el('p','empty-list',side==='saved'?'No saved stops yet. Open the Stops tab and tap a star to keep a stop here.':'No stops match your search.'));
 }
}
function stopRoutes(id){return [...new Set(data.trips.filter(t=>t.calls.some(c=>c.stop===id)).map(t=>t.route))].sort();}
function setMobileView(list){
 map?.setGestures(false);
 $('explorer').classList.toggle('list-mode',list);
 $('show-list').setAttribute('aria-pressed',String(list));
 $('show-map').setAttribute('aria-pressed',String(!list));
 if(!list)map?.draw();
}
function revealMap(){
 const explorer=$('explorer');
 if(explorer.classList.contains('list-mode'))setMobileView(false);
 // Keep the rider's place for clicks on the map itself. Deep links and saved
 // stops must bring the map back into view even on a tall photo page.
 const bounds=explorer.getBoundingClientRect();
 if(bounds.top>innerHeight*.25||bounds.bottom<innerHeight*.4)explorer.scrollIntoView();
}
function openExplorer(list){
 setMobileView(list && matchMedia('(max-width:800px)').matches);
 $(list?'search':'local-view').focus({preventScroll:true});
 $('explorer').scrollIntoView();
}
$('view-bus-map').onclick=()=>openExplorer(false);
$('browse-routes').onclick=()=>openExplorer(true);
$('show-list').onclick=()=>setMobileView(true);
$('show-map').onclick=()=>setMobileView(false);
// Phones show details in a sheet over the map; a new selection starts it collapsed.
function setSheet(expanded){$('detail-sheet').classList.toggle('expanded',expanded);$('sheet-toggle').setAttribute('aria-expanded',String(expanded));$('sheet-toggle').textContent=expanded?'Show less · back to the map':'Show more details';}
function resetSheet(){setSheet(false);$('detail').scrollTop=0;}
// Stops near the rider's position. The position came from the map's one-shot
// request and is not stored, sent or added to the address bar.
function showNearby(pos){
 stopId=null;updateLocation();resetSheet();const card=$('detail');card.replaceChildren();
 const near=nearestStops(data,pos.lat,pos.lon,3),head=el('div','detail-head'),copy=el('div');
 copy.append(el('h2','','Stops near you'),el('p','',`Straight-line distance${Number.isFinite(pos.accuracy)?`, location accurate to about ${formatDistance(pos.accuracy)}`:''}. Your location stays on this device.`));head.append(icon('locate'),copy);card.append(head);
 const list=el('ol','nearby-list');
 for(const {stop,meters} of near){const item=el('li'),b=button('','nearby-stop',()=>showStop(stop.id));b.append(el('b','',stop.name),el('small','',`${formatDistance(meters)} away · Routes ${stopRoutes(stop.id).join(', ')}`));item.append(b);list.append(item);}
 card.append(list);
 if(near[0]&&near[0].meters>8047)card.append(el('p','reservation-details','The closest fixed-route stop is more than 5 miles away. Route 5 reservation pickups or another SCPT service may reach you: call dispatch at 518-234-0952.'));
 card.append(el('p','detail-note','Distances are as the crow flies, not walking routes. Check the stop location and departures before you go.'));
 const tools=el('div','detail-tools');tools.append(button('Hide my location','schedule-link',()=>{map.clearLocation();renderRoute();}),button('Back to route details','schedule-link',()=>renderRoute()));card.append(tools);focusDetail();
}
function selectRoute(id){if(!routes.some(r=>r.id===id))return;selected=id;stopId=null;activeTrip=null;journey=null;revealMap();resetSheet();renderList();renderRoute();map.select(id);updateLocation();focusDetail();}
function updateLocation(){const url=new URL(location.href);if(selected)url.searchParams.set('route',selected);else url.searchParams.delete('route');if(stopId)url.searchParams.set('stop',stopId);else url.searchParams.delete('stop');if(activeTrip){url.searchParams.set('run',activeTrip);url.searchParams.set('date',runDate);}else{url.searchParams.delete('run');url.searchParams.delete('date');}history.replaceState(null,'',url);}
function shareSelection(){const url=new URL(location.pathname,location.origin),shownRoutes=new URLSearchParams(location.search).get('routes');if(shownRoutes)url.searchParams.set('routes',shownRoutes);if(selected)url.searchParams.set('route',selected);if(stopId)url.searchParams.set('stop',stopId);if(activeTrip){url.searchParams.set('run',activeTrip);url.searchParams.set('date',runDate);}url.hash='explore';$('share-url').value=url.href;$('share-message').textContent='';$('share-dialog').showModal();$('share-url').focus();$('share-url').select();}
function renderRoute(){
 const card=$('detail');card.replaceChildren();
 if(!selected){
  const head=el('div','detail-head'),copy=el('div'),actions=el('div','detail-actions');
  copy.append(el('h2','','Your county. Your connection.'),el('p','','Explore local, reservation and regional services.'));
  actions.append(button('Plan a trip','primary',()=>switchView('plan')));head.append(icon('map'),copy,actions);
  const bottom=el('div','detail-bottom');bottom.append(el('b','',`${routes.filter(r=>r.id!=='campus').length} SCPT service listings`),el('span','',`${new Set(data.trips.map(t=>t.route)).size} fixed-route maps`),el('span','','Separate SUNY campus shuttle'));
  card.append(head,bottom,el('p','detail-note','Choose a route or map stop to see fares, scheduled departures and booking details. The dashed county boundary is a geographic guide, not a pickup guarantee. Some GTFS lines omit published stops; check the route notes and confirm your boarding point.'));return;
 }
 const r=routes.find(r=>r.id===selected),info=serviceDetails[r.id]||{},ts=data.trips.filter(t=>t.route===r.id).sort((a,b)=>a.calls[0].departure-b.calls[0].departure);
 const head=el('div','detail-head'),copy=el('div'),actions=el('div','detail-actions');copy.append(el('h2','',r.name),el('p','',`Route ${r.id==='campus'?'Campus shuttle':r.id} · ${r.sub}`));
 if(ts.length){actions.append(button('View timetable','primary',()=>openSchedule(r.id)));if(activeTrip)actions.append(button('Stop order ↓','secondary',()=>card.querySelector('.run-itinerary')?.scrollIntoView({block:'start'})));}
 else if(info.reservation)actions.append(link('Call to reserve →','tel:+15182340952','primary'));
 else actions.append(link('Official schedule →',routeUrl(r),'primary'));
 if(ts.length)actions.append(button('Plan a trip','secondary',()=>switchView('plan')));
 head.append(badge(r),copy,actions);
 const bottom=el('div','detail-bottom');bottom.append(el('b','',r.days),el('span','',`${r.fare}${['1','2','2A','3'].includes(r.id)?' one-way':' published fare'}`),el('span','',ts.length?`${ts.length} timetable runs`:info.reservation?'Reserve with dispatch':'Separate campus service'),link('Official route →',routeUrl(r)));
 card.append(head,bottom,el('p','detail-note',r.note));const routeAlerts=el('div');routeAlerts.id='route-operational-alerts';card.append(routeAlerts);if(ts.length)renderTripPicker(card,ts);renderRouteAlerts();if(r.reviewNote){const review=el('div','reservation-details');review.append(el('b','','Source check · November 16'),el('p','',r.reviewNote),link('Route-by-route audit →','./route-audit.html'));card.append(review);}
 if(info.notes){const details=el('div','reservation-details');for(const note of info.notes)details.append(el('p','',note));card.append(details);}
 const tools=el('div','detail-tools');tools.append(button('Share this route →','schedule-link',shareSelection));card.append(tools);
 if(ts.length){const details=el('details','route-stops'),summary=el('summary','',`Explore stops on Route ${r.id}`),list=el('ol','route-stop-list');
  // This is a stop directory in the first published run's order, not a claimed
  // universal itinerary. Other runs can call at different stops.
  const ids=[...new Set(ts.flatMap(t=>t.calls.map(c=>c.stop)))];
  for(const id of ids){const item=el('li');item.append(button(data.stops[id].name,'',()=>showStop(id)));list.append(item);}
  details.append(summary,el('p','detail-note','Stops vary by run. Use the timetable to check order, request stops and boarding restrictions.'),list);card.append(details);
 }
}
function renderDepartures(id){
 const board=$('departure-board');if(!board||!data.stops[id])return;board.replaceChildren();
 const head=el('div','departure-title');head.append(el('strong','','UPCOMING DEPARTURES'),el('span','','SCHEDULED · EASTERN TIME'));board.append(head);
 const next=upcomingDepartures(data,id),list=el('div','departures');
 for(const item of next){const r=routes.find(r=>r.id===item.trip.route),entry=button('','departure-item',()=>openTrip(item.trip.id,item.serviceDate||item.date)),copy=el('div');
  const day=item.dayOffset===0?'Today':item.dayOffset===1?'Tomorrow':new Intl.DateTimeFormat('en-US',{timeZone:'UTC',weekday:'short',month:'short',day:'numeric'}).format(new Date(item.date+'T12:00:00Z'));
  copy.append(el('strong','',formatTime(item.call.departure)),el('small','',`${day} · Route ${item.trip.route}`));entry.append(badge(r),copy);list.append(entry);
 }
 if(!next.length)list.append(el('p','empty-list',departureGap(data,localNow().date)));
 board.append(list);
}
// Walk along a route: the stops just before and after this one, by route.
function renderNeighbours(card,id){
 const nav=stopNeighbours(data,id,activeTrip);if(!nav.groups.length)return;
 const box=el('section','stop-neighbours'),head=el('div','departure-title');box.setAttribute('aria-label','Stops before and after this one');
 head.append(el('strong','','ALONG THE ROUTE'),el('span','',nav.run?`${(nav.run.runLabel||'This run').toUpperCase()} ORDER`:'TIMETABLE ORDER'));box.append(head);
 const order=id=>routes.findIndex(r=>r.id===id);
 for(const group of nav.groups.sort((a,b)=>order(a.route)-order(b.route))){
  const r=routes.find(x=>x.id===group.route);if(!r)continue;const row=el('div','neighbour-row');
  const column=(label,words,ids,end)=>{const col=el('div','neighbour-col');col.append(el('small','',label));if(!ids.length)col.append(el('span','neighbour-end',end));
   for(const sid of ids.slice(0,3)){const b=button(data.stops[sid].name,'neighbour-stop',()=>showStop(sid));b.setAttribute('aria-label',`${words} on Route ${r.id}: ${data.stops[sid].name}`);col.append(b);}
   if(ids.length>3)col.append(el('span','neighbour-end',`+${ids.length-3} more in the timetable`));return col;};
  row.append(badge(r),column('← Previous','Previous stop',group.previous,nav.run?'Start of this run':'Start of route'),column('Next →','Next stop',group.next,nav.run?'End of this run':'End of route'));box.append(row);
 }
 box.append(el('p','small muted',nav.run?'Order of the run you chose. Choose another run in the route details to see its order.':'Taken from every run in the timetable, so loops can list more than one stop. Request and drop-off-only stops are included.'));
 card.append(box);
}
function showStop(id,move=true){
 if(!Object.hasOwn(data.stops,id))return;stopId=id;const stop=data.stops[id],card=$('detail');if(move){revealMap();resetSheet();}card.replaceChildren();
 const head=el('div','detail-head'),copy=el('div'),actions=el('div','detail-actions'),save=button(saved.has(id)?'★ Saved':'☆ Save stop','secondary',()=>toggleSaved(id));save.setAttribute('aria-pressed',String(saved.has(id)));
 copy.append(el('h2','',stop.name),el('p','',`Bus stop · ${stopRoutes(id).length?'Routes '+stopRoutes(id).join(', '):'No imported scheduled service'}`));actions.append(save);
 if(stopRoutes(id).length)actions.append(button('Plan from here','primary',()=>{$('from').value=id;$('planner').dispatchEvent(new Event('input'));switchView('plan');}));
 head.append(icon('pin'),copy,actions);card.append(head);
 const board=el('div','departure-board');board.id='departure-board';card.append(board);renderDepartures(id);renderNeighbours(card,id);
 const service=stopService(data,id);if(!service.standard)card.append(el('p','reservation-details',`${service.status}. Confirm this stop with dispatch before planning a pickup.`));
 const accessible=stop.wheelchair==='1'?'Accessible boarding reported':stop.wheelchair==='2'?'Boarding reported inaccessible':'Boarding accessibility not specified';
 if(stop.locationNote)card.append(el('p','reservation-details',stop.locationNote));
 card.append(el('p','detail-note',`${accessible}; confirm your needs with SCPT. Departures use the published calendar, exclude request stops and are not live predictions.`));
 const tools=el('div','detail-tools');tools.append(button('Share this stop →','schedule-link',shareSelection),button('Back to route details','schedule-link',()=>{stopId=null;map.activeStop=null;map.draw();renderRoute();updateLocation();}));card.append(tools);if(move){map.stop(id);focusDetail();}updateLocation();
}
const pages = {explore:'Schoharie County bus map', plan:'Plan a trip', notices:'Service alerts', about:'Rider guide'};
const menu = $('view-menu');
function setMenu(open) {
 menu.setAttribute('aria-expanded',String(open));
 menu.textContent=open?'Close':'Menu';
}
menu.addEventListener('click',()=>setMenu(menu.getAttribute('aria-expanded')!=='true'));
document.addEventListener('click',e=>{if(e.target!==menu && menu.getAttribute('aria-expanded')==='true')setMenu(false);});
const header=menu.closest('header');
header.addEventListener('focusout',e=>{if(!header.contains(e.relatedTarget))setMenu(false);});
header.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&menu.getAttribute('aria-expanded')==='true'){setMenu(false);menu.focus();}
});
function jumpTo(id){
 const target=$(id);
 (id==='planner'?$('from'):target).focus({preventScroll:true});
 target.scrollIntoView({block:id==='planner'?'center':'start'});
}
document.querySelectorAll('[data-jump]').forEach(b=>b.onclick=()=>jumpTo(b.dataset.jump));

function showPage(view){
 currentView=view;
 const onMap=view==='explore';
 if(!onMap)map?.setGestures(false);
 document.title=onMap?'CobyTransit — Schoharie County bus map':pages[view]+' · CobyTransit';
 setMenu(false);
 for(const id of ['explorer','explore-heading','map-updates','county-guide'])$(id).hidden=!onMap;
 $('saved-home').hidden=!onMap||saved.size===0;
 for(const v of ['plan','notices','about'])$(v+'-view').hidden=v!==view;
 // Keep one live status region. Show it above results and before the guide.
 const updates=[$('freshness-banner'),$('service-alert-status')];
 if(onMap)$('map-updates').append(...updates);
 else $(view+'-view').querySelector('.updates').append(...updates);
 document.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===view));
 document.querySelectorAll('nav [data-view]').forEach(b=>b.setAttribute('aria-current',b.dataset.view===view?'page':'false'));
}
function switchView(view){
 if(!Object.hasOwn(pages,view))view='explore';
 const changed=currentView!==view;
 showPage(view);
 if(location.hash!=='#'+view)history.replaceState(null,'','#'+view);
 if(view==='explore'){
  if(map&&!stopId)renderRoute();
  map?.draw();
 }else $(view+'-view').focus({preventScroll:true});
 if(changed)window.scrollTo(0,0);
}
function renderNotices(){$('notices-list').replaceChildren();const date=localNow().date;const operational=(data.alerts||[]).filter(a=>a.endDate>=date);for(const a of operational){const card=el('article','notice'),copy=el('div');copy.append(el('div','',`${a.type.toUpperCase()} · Routes ${a.routes.join(', ')} · ${a.startDate} – ${a.endDate} ET`),el('h2','',a.title),el('p','',a.body));card.append(copy);$('notices-list').append(card);}const displayed=data.meta.notices||notices;document.querySelector('.count').textContent=String(displayed.length+operational.length);for(const n of displayed){const card=el('article','notice'),circle=el('div','notice-icon'),text=el('div');circle.append(icon('info'));text.append(el('span','badge',n.tag),el('h2','',n.title),el('p','',n.body),link('Read agency source →',n.url));card.append(circle,text);$('notices-list').append(card);}}
function renderSources(){if(data.meta.checkedAt){const review=el('div','latest-review');review.append(el('h3','','Latest source check'),el('p','',new Date(data.meta.checkedAt).toLocaleString('en-US',{timeZone:'America/New_York'})+' ET'));for(const note of data.meta.reviewNotes||[])review.append(el('p','',note));$('source-list').append(review);}for(const [name,desc,url]of sources){const row=el('div','source-row'),text=el('div');text.append(el('b','',name),el('small','',desc));row.append(text,link('View source →',url));$('source-list').append(row);}$('data-summary').textContent=`The 511NY agency feed supplies ${Object.keys(data.stops).length} stop records, ${data.trips.length} scheduled trips, and ${Object.keys(data.shapes).length} route shapes across 5 county routes. All 23 runs were compared with individual RideSCPT pages on November 16, 2026. Clear timetable differences were corrected; remaining conflicts are listed in the route audit. Map lines retain the agency GTFS geometry and are not verified turn-by-turn directions. Demand-response services do not have fixed routes to draw.`;}
function readableDate(date) {
 return new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'short',day:'numeric',year:'numeric'}).format(new Date(date+'T12:00:00Z'));
}
function studentDates(date) {
 const box=el('details','student-dates'), days=el('dl'), listed=studentDay(date);
 box.append(el('summary','','Route 2A · Spring 2027 student dates'));
 if(listed!==null){
  box.open=true;
  box.append(el('p','',readableDate(date)+(listed?' appears on SCPT’s SUNY calendar.':' is absent from SCPT’s SUNY calendar.')));
 }
 box.append(el('p','','These dates apply to SUNY Cobleskill students. Confirm departure times and service changes with SCPT.'));
 for(const [month,ranges] of studentCalendar.months){
  const text=ranges.map(([a,b])=>a===b?String(a):a+'–'+b).join(', ');
  days.append(el('dt','',month),el('dd','',text));
 }
 box.append(days,link('View SCPT’s student calendar',studentCalendar.url));
 return box;
}
function showCalendarGap(body,date,from,to) {
 const card=el('section','calendar-gap'), actions=el('div','coverage-actions');
 card.append(el('span','eyebrow',readableDate(date)),el('h2','','Trip times unavailable'),
  el('p','',data.stops[from].name+' → '+data.stops[to].name),
  el('p','','The county timetable covers dates through '+readableDate(data.meta.validUntil)+'. SCPT can confirm whether buses run on your date.'));
 actions.append(link('Check SCPT routes','https://ridescpt.com/index.php/routes','primary'),
  link('Call 518-234-0952','tel:+15182340952','secondary'));
 card.append(actions);
 const onRoute=id=>data.trips.some(t=>t.route==='2A'&&t.calls.some(c=>c.stop===id));
 if(studentDay(date)!==null && onRoute(from) && onRoute(to)){
  for(const alert of alertsFor(data.alerts,'2A',date))card.append(el('p','reservation-details',alert.title+' · '+alert.body));
  card.append(studentDates(date));
 }
 body.append(card);
}
function updateDateHelp(){
 const date=$('travel-date').value, help=$('date-help'), missing=validDate(date)&&!hasCalendar(data,date);
 help.dataset.missing=String(missing);
 help.textContent=missing?'No verified trip times for this date. Search for SCPT contacts and available calendar details.':'County schedule through '+readableDate(data.meta.validUntil)+'.';
}
function fillPlanner(){const stops=Object.values(data.stops).filter(s=>data.trips.some(t=>t.calls.some(c=>c.stop===s.id))).sort((a,b)=>a.name.localeCompare(b.name));for(const s of stops){for(const id of ['from','to']){const o=el('option','',s.name);o.value=s.id;$(id).append(o);}}
 $('from').value=stops.find(s=>s.name.includes('SUNY Cobleskill'))?.id||stops[0].id;$('to').value=stops.find(s=>s.name==='Wal-Mart Plaza')?.id||stops[1].id;const now=localNow();$('travel-date').value=now.date;$('travel-time').value=now.time;
 updateDateHelp();
 $('planner').addEventListener('input',()=>{
  updateDateHelp();
  if(plannerUsed){plannerUsed=false;$('journeys').hidden=true;$('plan-results').replaceChildren();}
 });
 $('include-return').onchange=()=>$('return-fields').hidden=!$('include-return').checked;
 $('swap').onclick=()=>{const v=$('from').value;$('from').value=$('to').value;$('to').value=v;$('planner').dispatchEvent(new Event('input'));};
 $('planner').addEventListener('submit',e=>{e.preventDefault();updateDateHelp();plannerUsed=true;
 $('journeys').hidden=false;
 if(e.submitter)requestAnimationFrame(()=>{if(currentView==='plan'&&plannerUsed)jumpTo('plan-content');});
 const from=$('from').value,to=$('to').value,date=$('travel-date').value,time=$('travel-time').value,body=$('plan-results');body.replaceChildren();
 if(!validDate(date)||!Number.isFinite(minutes(time))){body.append(el('p','result-summary','Choose a valid travel date and time.'));return;}
 if(from===to){body.append(el('p','result-summary','Choose two different stops.'));return;}
 if(!hasCalendar(data,date)){showCalendarGap(body,date,from,to);return;}
 const includeReturn=$('include-return').checked,returnTime=$('return-time').value;if(includeReturn&&!Number.isFinite(minutes(returnTime))){body.append(el('p','result-summary','Choose a valid return time.'));return;}
 const options=journeyOptions(data,from,to,date,time,$('include-transfers').checked),results=options.direct;renderTransferOptions(options.transfers,body,date);body.append(el('p','result-summary',`${results.length} direct scheduled option${results.length===1?'':'s'} · ${date} · Eastern Time. A timetable match does not confirm actual operation or seat availability.`));
 if(!results.length){if(options.transfers.length)return;renderAlternativeDates(body,from,to,date);
 if(date===data.meta.validUntil)body.append(el('p','reservation-details','This is the last date covered. Contact SCPT for later trips.'));const empty=el('div','empty-state');empty.append(icon('clock'),el('h2','','No direct scheduled match.'),el('p','','Try an earlier time, a different service day, or a nearby standard stop. Request stops and driver-coordinated drop-offs need dispatch assistance. Transfers require at least 10 minutes at the same stop and still need confirmation.'),link('Call dispatch: 518-234-0952','tel:+15182340952'));body.append(empty);return;}
 const lastOut=lastDeparture(data,from,to,date);if(lastOut)body.append(el('p','last-bus-note',`Last direct outward departure in this schedule: ${formatTime(lastOut.from.departure)}. This is not a live service guarantee.`));
 for(const result of results){const r=routes.find(r=>r.id===result.trip.route),card=el('article','result-card'),head=el('div','result-head');head.append(badge(r),el('b','',`Route ${r.id}`),el('span','',`${result.duration} min · ${r.fare}`));const times=el('div','result-time');times.append(el('span','',formatTime(result.from.departure)),icon('arrow'),el('span','',formatTime(result.to.arrival)));card.append(head,times,el('p','',`${data.stops[from].name} → ${data.stops[to].name}`),button('View this trip on the map','primary',()=>openTrip(result.trip.id,result.serviceDate||date,result)),button('See this run’s timetable','schedule-link',()=>openSchedule(r.id,result.trip.id)));if(result.trip.reviewNote)card.append(el('p','reservation-details',result.trip.reviewNote));if(r.id==='3')card.append(el('p','','Route 3 service notice: Wednesday–Friday only.'));card.append(el('p','',`Fare shown is one-way per person; student eligibility is not assumed.`));if(lastOut&&result.from.departure===lastOut.from.departure)card.append(el('strong','last-bus-warning','Last direct outward departure shown for this date.'));if(includeReturn){const returns=returnsFor(data,result,from,to,date,returnTime),box=el('div','return-results');box.append(el('b','','Your ride home'));if(returns.length){const first=returns[0],last=returns.reduce((a,b)=>a.from.departure>b.from.departure?a:b);box.append(el('p','',`Route ${first.trip.route}: ${formatTime(first.from.departure)} → ${formatTime(first.to.arrival)}. ${returns.length} direct return option${returns.length===1?'':'s'}.`),el('p','last-bus-warning',`Last direct return in the snapshot: ${formatTime(last.from.departure)}.`),button('View return on map','secondary',()=>openTrip(first.trip.id,first.serviceDate||date,first)),button('Return timetable','schedule-link',()=>openSchedule(first.trip.route,first.trip.id)));}else box.append(el('p','last-bus-warning','No direct same-day return meets these times. Arrange another way home or call dispatch before leaving.'));card.append(box);}else card.append(button('Find a ride home','secondary',()=>{$('include-return').checked=true;$('return-fields').hidden=false;$('return-time').value=formatInputTime(Math.max(1020,result.to.arrival+10));$('planner').requestSubmit();}));body.append(card);}
 });
}
function openSchedule(routeId,tripId){const r=routes.find(r=>r.id===routeId),ts=data.trips.filter(t=>t.route===routeId).sort((a,b)=>a.calls[0].departure-b.calls[0].departure);$('schedule-title').textContent=`Route ${r.id} · ${r.name}`;$('schedule-note').textContent=`${r.days}. Timetable through ${readableDate(data.meta.validUntil)}. Confirm later dates with SCPT. Times are scheduled, not live. ${r.reviewNote||'The trip search checks service dates and holiday exclusions.'}`;$('run-select').replaceChildren();for(const t of ts){const first=t.calls.find(c=>c.publishedTimed&&!c.unconfirmed)||t.calls[0],o=el('option','',`${t.runLabel||'Run'} · ${formatTime(first.departure)} · ${t.direction||data.stops[first.stop].name}`);o.value=t.id;$('run-select').append(o);}$('run-select').value=tripId||ts[0].id;$('run-select').onchange=renderRun;renderRun();$('schedule-dialog').showModal();}
function renderRun(){const t=data.trips.find(t=>t.id===$('run-select').value);$('map-schedule-run').onclick=()=>{$('schedule-dialog').close();openTrip(t.id,runDate);};$('schedule-body').replaceChildren();for(const c of t.calls){const row=el('tr');let type='Standard stop',time=formatTime(c.departure);if(c.unconfirmed){type=c.reviewNote;time='Confirm with dispatch';}else if(requestStop(data,c)){type=c.pickup===1?'Drop-off only — coordinate with driver':c.dropoff===1?'Pickup only — reserve ahead':'Request / on call — coordinate first';if(!c.publishedTimed)time='By arrangement';}else if(c.pickup===1)type='Drop-off only';else if(c.dropoff===1)type='Pickup only';if(c.reviewNote&&!c.unconfirmed)type+=' · '+c.reviewNote;row.append(el('td','',data.stops[c.stop].name),el('td','',time),el('td','',type));$('schedule-body').append(row);}}
async function main(){try{let response=await fetch('./api/snapshot',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(8000)}).catch(()=>null);if(!response?.ok)response=await fetch('./assets/transit.json',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(8000)});if(!response.ok)throw Error('Schedule fetch failed');offlineSnapshot=response.headers.get('X-CobyTransit-Offline')==='1';data=await response.json();validateSnapshot(data);
 try{const a=JSON.parse(localStorage.getItem(storageKey)||'[]');if(Array.isArray(a))saved=new Set(a.filter(v=>typeof v==='string'&&Object.hasOwn(data.stops,v)).slice(0,65));}catch{}
 const initialParams=new URLSearchParams(location.search), requestedView=location.hash.slice(1)||'explore';
 // Give Leaflet its actual container size during initial measurement, even
 // when opening the planner directly. Restore the requested view below.
 if(currentView!=='explore')showPage('explore');
 map=new TransitMap(data,routes,id=>showStop(id),()=>{selected=null;stopId=null;activeTrip=null;journey=null;renderList();renderRoute();updateLocation();},{onLocate:showNearby,onLocateError:toast});
 $('sheet-toggle').onclick=()=>setSheet(!$('detail-sheet').classList.contains('expanded'));map.county();renderList();renderRoute();fillPlanner();renderNotices();renderSources();renderSavedHome();updateFreshness();setupOffline();refreshAlerts();setInterval(()=>{if(!document.hidden)refreshAlerts();},60000);window.addEventListener('online',refreshAlerts);window.addEventListener('offline',refreshAlerts);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshAlerts();});
 document.querySelectorAll('[data-side]').forEach(b=>b.onclick=()=>{side=b.dataset.side;renderList();});document.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{filter=b.dataset.filter;document.querySelectorAll('[data-filter]').forEach(c=>{c.classList.toggle('active',c===b);c.setAttribute('aria-pressed',String(c===b));});renderList();});
 const syncSearch=()=>{query=$('search').value.trim().toLowerCase().slice(0,100);renderList();};for(const event of ['input','change','search','keyup'])$('search').addEventListener(event,syncSearch);$('run-search').onclick=syncSearch;$('close-schedule').onclick=()=>$('schedule-dialog').close();
 $('show-demand').onclick=()=>selectRoute('5');
 document.querySelectorAll('[data-route]').forEach(b=>b.onclick=()=>{switchView('explore');selectRoute(b.dataset.route);$('explorer').scrollIntoView();});
 $('report-problem').onclick=reportProblem;
 $('close-share').onclick=()=>$('share-dialog').close();
 $('copy-share').onclick=async()=>{try{await navigator.clipboard.writeText($('share-url').value);$('share-message').textContent='Link copied.';}catch{$('share-url').focus();$('share-url').select();$('share-message').textContent='Select and copy the link above.';}};
 setInterval(()=>{if(!document.hidden){updateFreshness();if(stopId)renderDepartures(stopId);renderSavedHome();}},30000);
 $('clear-saved').onclick=()=>{saved.clear();try{localStorage.removeItem(storageKey);}catch{}renderList();renderSavedHome();$('privacy-message').textContent='All saved stops have been cleared from this browser.';};
 document.addEventListener('keydown',e=>{if(e.key==='/'&&!['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName)&&!$('schedule-dialog').open&&!$('share-dialog').open&&!$('report-dialog').open){e.preventDefault();switchView('explore');openExplorer(true);}});
 window.addEventListener('hashchange',()=>switchView(location.hash.slice(1)));const params=initialParams;if(routes.some(r=>r.id===params.get('route')))selectRoute(params.get('route'));if(data.trips.some(t=>t.id===params.get('run')&&t.route===selected))openTrip(params.get('run'),validDate(params.get('date'))?params.get('date'):localNow().date);if(Object.hasOwn(data.stops,params.get('stop')))showStop(params.get('stop'));
 const routeFilter=parseRouteFilter(params.get('routes')||'',routes.map(r=>r.id));if(routeFilter.length&&!params.get('run')&&!params.get('stop'))map.showRoutes(routeFilter);
 switchView(requestedView);
 if(currentView==='explore'&&(selected||stopId||routeFilter.length||params.get('map')==='1'))$('explorer').scrollIntoView();
 $('trip-fields').disabled=false;
 }catch(error){
  if(currentView!=='explore')showPage('explore');
  $('service-list').replaceChildren(el('p','empty-list','The local schedule could not load. Refresh this page or check official transit information at ridescpt.com.'));$('detail').append(el('p','muted','Schedule data is unavailable. Please confirm your trip with dispatch: 518-234-0952.'));console.error('CobyTransit could not initialize.');}}
function formatInputTime(n){return `${String(Math.min(23,Math.floor(n/60))).padStart(2,'0')}:${String(Math.min(59,n%60)).padStart(2,'0')}`;}
function updateFreshness(){if(!data)return;const state=freshness(data.meta,new Date(),offlineSnapshot||!navigator.onLine);$('freshness-banner').dataset.level=state.level;$('freshness-text').textContent=state.text;$('about-freshness').textContent=`Snapshot downloaded ${data.meta.retrieved}; coverage through ${data.meta.validUntil}. Last source check: ${data.meta.checkedAt?new Date(data.meta.checkedAt).toLocaleString('en-US',{timeZone:'America/New_York'})+' ET':'not recorded'}.`;}
async function offlineMessage(type){if(!('serviceWorker'in navigator)||!window.isSecureContext)throw Error('Offline saving requires HTTPS and a supported browser.');const registration=await navigator.serviceWorker.register('/service-worker.js',{scope:'/'});await navigator.serviceWorker.ready;const worker=registration.active||navigator.serviceWorker.controller;if(!worker)throw Error('Offline setup is still starting. Try again shortly.');return await new Promise((resolve,reject)=>{const channel=new MessageChannel(),timer=setTimeout(()=>reject(Error('Offline download timed out. Stay online and try again.')),90000);channel.port1.onmessage=e=>{clearTimeout(timer);e.data.ok?resolve(e.data):reject(Error(e.data.message||'Offline operation failed.'));};worker.postMessage({type},[channel.port2]);});}
function setupOffline(){window.addEventListener('offline',updateFreshness);window.addEventListener('online',()=>{offlineSnapshot=false;updateFreshness();});$('save-offline').onclick=async()=>{const b=$('save-offline');b.disabled=true;b.textContent='Saving…';try{await offlineMessage('SAVE_OFFLINE');b.textContent='Offline schedules saved';toast('Schedules saved on this device. Offline copies cannot show new cancellations.');}catch(e){b.textContent='Save schedules offline';toast(e.message);}finally{b.disabled=false;}};$('clear-offline').onclick=async()=>{try{if('caches'in window)for(const key of await caches.keys())if(key.startsWith('cobytransit-offline-'))await caches.delete(key);$('privacy-message').textContent='Offline schedules have been deleted from this browser.';$('save-offline').textContent='Save schedules offline';}catch{$('privacy-message').textContent='Could not clear offline storage. Use your browser’s site-data controls.';}};}
function renderTransferOptions(items,body,date){
 if(!items.length)return;
 body.append(el('h2','','Trips with one transfer'),el('p','result-summary','Change buses at the same stop. Connections are scheduled possibilities, not guaranteed. Allow 10–90 minutes and confirm with dispatch.'));
 for(const result of items){const first=result.first,second=result.second,card=el('article','result-card transfer-card');card.append(el('h3','',`Route ${first.trip.route} → Route ${second.trip.route}`),el('p','',`${formatTime(first.from.departure)} → ${formatTime(second.to.arrival)} · ${result.duration} minutes`),el('p','',`Board at ${data.stops[first.from.stop].name}; change at ${data.stops[result.transfer].name} (${result.wait} minute wait); get off at ${data.stops[second.to.stop].name}.`),el('p','',`Published one-way fares: ${routes.find(r=>r.id===first.trip.route).fare} + ${routes.find(r=>r.id===second.trip.route).fare}. Confirm transfer charges and eligibility.`),button('Map first bus','secondary',()=>openTrip(first.trip.id,first.serviceDate||date,{...first,duration:first.to.arrival-first.from.departure})),button('Map second bus','secondary',()=>openTrip(second.trip.id,second.serviceDate||date,second)),button('Search the way back','schedule-link',()=>{const from=$('from').value;$('from').value=$('to').value;$('to').value=from;$('travel-time').value=$('return-time').value;$('include-return').checked=false;$('return-fields').hidden=true;$('planner').requestSubmit();}));if($('include-return').checked)card.append(el('p','last-bus-warning','For this transfer journey, search the way back separately before leaving.'));body.append(card);}
}
function renderAlternativeDates(body,from,to,date){
 const earlier=journeyOptions(data,from,to,date,'00:00',true);if(earlier.direct.length||earlier.transfers.length)body.append(button('See earlier trips on this date','secondary',()=>{$('travel-time').value='00:00';$('planner').requestSubmit();}));
 const next=nextJourney(data,from,to,date,true);if(next)body.append(button(`Try the next service date: ${next.date}`,'secondary',()=>{$('travel-date').value=next.date;$('travel-time').value='00:00';$('planner').requestSubmit();}));
}
function focusDetail(){const heading=$('detail').querySelector('h2');if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true});}}
function callDescription(c){
 if(c.unconfirmed)return 'Confirm time with dispatch · '+(c.reviewNote||'Unconfirmed published time');
 let text=c.pickup===1?'Drop-off only':c.dropoff===1?'Pickup only':'Boarding and drop-off';
 if(requestStop(data,c))text+=' · arrange with dispatch or driver first';
 if(c.reviewNote)text+=' · '+c.reviewNote;
 return text;
}
function openTrip(id,date=localNow().date,result=null){const trip=data.trips.find(t=>t.id===id);if(!trip)return;selected=trip.route;stopId=null;activeTrip=id;runDate=validDate(date)?date:localNow().date;journey=result;switchView('explore');revealMap();resetSheet();renderList();renderRoute();map.selectTrip(id);updateLocation();$('explorer').scrollIntoView();focusDetail();}
function renderTripPicker(card,trips){
 const box=el('section','run-explorer'),controls=el('div','form-pair'),runBox=el('div'),dateBox=el('div'),select=el('select'),date=el('input');select.id='map-run-select';date.id='map-run-date';date.type='date';date.value=runDate;
 const label=el('label','','Choose a run to map');label.htmlFor=select.id;const dateLabel=el('label','','Check service date · Eastern');dateLabel.htmlFor=date.id;
 const all=el('option','','All runs on this route');all.value='';select.append(all);
 for(const t of trips){const first=t.calls.find(c=>c.publishedTimed&&!c.unconfirmed)||t.calls[0],option=el('option','',`${t.runLabel||'Run'} · ${formatTime(first.departure)} · ${t.direction||''}`);option.value=t.id;select.append(option);}select.value=activeTrip||'';
 select.onchange=()=>{if(select.value)openTrip(select.value,runDate);else{activeTrip=null;journey=null;map.select(selected);renderRoute();updateLocation();focusDetail();}};
 date.onchange=()=>{if(!validDate(date.value))return;runDate=date.value;journey=null;renderRoute();updateLocation();};
 runBox.append(label,select);dateBox.append(dateLabel,date);controls.append(runBox,dateBox);box.append(controls);
 if(!activeTrip&&!hasCalendar(data,runDate))box.append(el('p','run-status','Service is unverified for this date. Use the timetable for reference only.'));
 if(selected==='2A')box.append(studentDates(runDate));
 const trip=trips.find(t=>t.id===activeTrip);
 if(trip){
  box.append(el('p','run-status',tripStatus(trip)));
  if(journey){const steps=el('div','journey-summary');steps.append(el('h3','','Your trip at a glance'),el('p','',`BOARD: ${data.stops[journey.from.stop].name} · ${formatTime(journey.from.departure)}`),el('p','',`GET OFF: ${data.stops[journey.to.stop].name} · ${formatTime(journey.to.arrival)}`),el('p','',`${journey.duration} minutes · ${routes.find(r=>r.id===trip.route).fare} one-way · scheduled times`),button('Back to trip options','secondary',()=>{switchView('plan');if(plannerUsed)jumpTo('plan-content');}));box.append(steps);}
  box.append(el('p','small muted','Numbers show visits in this run’s timetable order, including repeated stops. The map line is the agency reference, not verified driving directions.'));
  if(trip.reviewNote)box.append(el('p','reservation-details',trip.reviewNote));
  const list=el('ol','run-itinerary');trip.calls.forEach((c,index)=>{const row=el('li'),b=button(data.stops[c.stop].name,'schedule-link',()=>showStop(c.stop)),time=c.unconfirmed?'Confirm time':requestStop(data,c)&&!c.publishedTimed?'By arrangement':formatTime(c.departure);row.dataset.stop=c.stop;row.append(el('span','visit-number',String(index+1)),b,el('strong','',time),el('small','',callDescription(c)));if(journey&&(c.seq===journey.from.seq||c.seq===journey.to.seq)){row.classList.add('journey-stop');row.prepend(el('b','',c.seq===journey.from.seq?'Board here':'Get off here'));}if(data.stops[c.stop].locationNote)row.append(el('small','',data.stops[c.stop].locationNote));list.append(row);});box.append(list);
 }
 card.append(box);
}
function renderSavedHome(){const section=$('saved-home'),body=$('saved-home-list');section.hidden=currentView!=='explore'||saved.size===0;body.replaceChildren();for(const id of saved){const stop=data.stops[id];if(!stop)continue;const card=el('article','saved-card');card.append(button(stop.name,'schedule-link',()=>showStop(id)));const next=upcomingDepartures(data,id,new Date(),2);for(const item of next){card.append(button(`${item.dayOffset===0?'Today':item.dayOffset===1?'Tomorrow':item.date} · ${formatTime(item.call.departure)} · Route ${item.trip.route}`,'saved-departure',()=>openTrip(item.trip.id,item.serviceDate||item.date)));}if(!next.length)card.append(el('p','small muted',departureGap(data,localNow().date)));body.append(card);}}
function tripStatus(trip){
 if(!hasCalendar(data,runDate,trip.service))return 'Service is unverified for '+readableDate(runDate)+'. Times below are for reference only.';
 return tripRuns(data,trip,runDate)?`Scheduled on ${runDate}. Confirm notices and actual operation before travel.`:`Not scheduled or cancelled on ${runDate}. Stop order below is a timetable reference.`;}
function renderRouteAlerts(){const box=$('route-operational-alerts');if(!box)return;box.replaceChildren();for(const a of alertsFor(data.alerts,selected,runDate))box.append(el('p','reservation-details',`${a.type.toUpperCase()}: ${a.title}. ${a.body}`));const trip=data.trips.find(t=>t.id===activeTrip),status=$('detail').querySelector('.run-status');if(trip&&status)status.textContent=tripStatus(trip);}
async function refreshAlerts(){if(alertsLoading)return;alertsLoading=true;const before=JSON.stringify(data.alerts||[]);try{const r=await fetch('/api/alerts',{cache:'no-store',signal:AbortSignal.timeout(8000)});const value=await r.json();if(!r.ok||value.configured!==true)throw Error();data.alerts=validateAlerts(value.alerts);alertState=`Site notices checked ${new Date().toLocaleTimeString('en-US',{timeZone:'America/New_York',hour:'numeric',minute:'2-digit'})} ET. Also check RideSCPT for agency changes.`;}catch{alertState=data.alerts?.length?'Service notices could not refresh. Previously received cancellations remain excluded; confirm with dispatch.':'Current service changes could not be checked. Confirm with RideSCPT or dispatch before travel.';}finally{alertsLoading=false;$('service-alert-status').textContent=alertState;renderNotices();renderSavedHome();if(stopId)renderDepartures(stopId);else renderRouteAlerts();if(plannerUsed&&before!==JSON.stringify(data.alerts||[]))$('planner').requestSubmit();}}
function reportProblem(){const trip=data.trips.find(t=>t.id===activeTrip),context=[selected?`Route: ${selected}`:'',stopId?`Stop: ${data.stops[stopId].name}`:'',trip?`Run: ${trip.runLabel} (${trip.id}), date ${runDate}`:'',`Snapshot: ${data.meta.sha256}`,`Coverage ends: ${data.meta.validUntil}`].filter(Boolean).join('\n');$('report-context').textContent=context;$('report-text').value='';$('report-link').hidden=true;$('report-dialog').showModal();$('report-text').focus();$('close-report').onclick=()=>$('report-dialog').close();$('prepare-report').onclick=()=>{const description=$('report-text').value.trim();if(!description){$('report-text').focus();return;}const url=new URL('https://github.com/Sam7730/cobytransit/issues/new');url.searchParams.set('title',`Rider report${selected?' · Route '+selected:''}`);url.searchParams.set('body',`${description}\n\n### Website context\n${context}\n\nPlease verify against the agency source before changing route data.`);$('report-link').href=url.href;$('report-link').hidden=false;};$('report-text').oninput=()=>$('report-link').hidden=true;}
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>switchView(b.dataset.view));
const initialView=location.hash.slice(1);
if(Object.hasOwn(pages,initialView)&&initialView!=='explore')showPage(initialView);
main();
