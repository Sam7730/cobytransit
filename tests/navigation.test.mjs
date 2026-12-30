import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stopNeighbours,nearestStops,distanceMeters,formatDistance,parseRouteFilter} from '../web/assets/engine.js';
import {routes} from '../web/assets/catalog.js';
const data = JSON.parse(await readFile(new URL('../web/assets/transit.json', import.meta.url)));
const read = file => readFile(new URL('../web/assets/' + file, import.meta.url), 'utf8');

test('previous and next stops follow the chosen run exactly', () => {
  const trip = data.trips.find(t => t.calls.length >= 4);
  const middle = trip.calls[2];
  const {run, groups} = stopNeighbours(data, middle.stop, trip.id);
  assert.equal(run.id, trip.id);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].route, trip.route);
  const visits = trip.calls.flatMap((c, i) => c.stop === middle.stop ? [i] : []);
  const expectPrev = [...new Set(visits.map(i => trip.calls[i - 1]?.stop).filter(s => s && s !== middle.stop))];
  const expectNext = [...new Set(visits.map(i => trip.calls[i + 1]?.stop).filter(s => s && s !== middle.stop))];
  assert.deepEqual(groups[0].previous, expectPrev);
  assert.deepEqual(groups[0].next, expectNext);
});

test('a run’s first stop has no previous stop; unknown stops have none', () => {
  const trip = data.trips.find(t => t.calls.filter(c => c.stop === t.calls[0].stop).length === 1);
  const {groups} = stopNeighbours(data, trip.calls[0].stop, trip.id);
  assert.deepEqual(groups[0].previous, []);
  assert.equal(groups[0].next[0], trip.calls[1].stop);
  assert.deepEqual(stopNeighbours(data, 'no-such-stop').groups, []);
});

test('without a run, every route serving the stop is listed and neighbours are real calls', () => {
  const busiest = Object.keys(data.stops).map(id => ({id, routes: new Set(data.trips.filter(t => t.calls.some(c => c.stop === id)).map(t => t.route))}))
    .sort((a, b) => b.routes.size - a.routes.size)[0];
  const {run, groups} = stopNeighbours(data, busiest.id, 'not-a-run');
  assert.equal(run, null);
  assert.deepEqual(new Set(groups.map(g => g.route)), busiest.routes);
  for (const g of groups) for (const n of [...g.previous, ...g.next]) {
    assert.notEqual(n, busiest.id);
    assert.ok(data.trips.some(t => t.route === g.route && t.calls.some((c, i) => c.stop === busiest.id && (t.calls[i - 1]?.stop === n || t.calls[i + 1]?.stop === n))));
  }
});

test('nearest stops are served stops, closest first, with honest distances', () => {
  const walmart = Object.values(data.stops).find(s => s.name === 'Wal-Mart Plaza');
  const near = nearestStops(data, walmart.lat, walmart.lon, 3);
  assert.equal(near.length, 3);
  assert.equal(near[0].stop.id, walmart.id);
  assert.ok(near[0].meters < 1);
  assert.ok(near[0].meters <= near[1].meters && near[1].meters <= near[2].meters);
  const served = new Set(data.trips.flatMap(t => t.calls.map(c => c.stop)));
  assert.ok(near.every(n => served.has(n.stop.id)));
  assert.deepEqual(nearestStops(data, NaN, 0), []);
  // One degree of latitude is about 111 km.
  assert.ok(Math.abs(distanceMeters({lat: 42, lon: -74}, {lat: 43, lon: -74}) - 111195) < 100);
  assert.equal(formatDistance(30), '100 ft');
  assert.equal(formatDistance(1609.344), '1.0 mi');
  assert.equal(formatDistance(50000), '31 mi');
});

test('shared route filters accept only known routes, in catalog order', () => {
  const ids = routes.map(r => r.id);
  assert.deepEqual(parseRouteFilter('2A,1,zzz,1, 22', ids), ['1', '2A', '22']);
  assert.deepEqual(parseRouteFilter('__proto__,constructor', ids), []);
  assert.deepEqual(parseRouteFilter('1,'.repeat(150), ids), []);
  assert.deepEqual(parseRouteFilter(null, ids), []);
});

test('location is requested once, only by the button module, and never leaves the browser', async () => {
  const locate = await read('locate.js');
  assert.match(locate, /navigator\.geolocation\.getCurrentPosition\(/);
  assert.doesNotMatch(locate, /watchPosition|fetch\(|XMLHttpRequest|sendBeacon|WebSocket|localStorage|sessionStorage|indexedDB|document\.cookie|location\.href|searchParams/);
  // The main passenger scripts never touch geolocation directly.
  for (const file of ['app.js', 'map.js', 'engine.js', 'catalog.js']) assert.doesNotMatch(await read(file), /navigator\.geolocation/, file);
  // The map loads the module only when the rider presses the button.
  const map = await read('map.js');
  assert.match(map, /async locate\(\)\{[^]*?await import\('\.\/locate\.js'\)/);
  assert.doesNotMatch(map, /^import .*locate\.js/m);
  // The position is not written into links or storage by the page.
  const app = await read('app.js'), nearby = app.slice(app.indexOf('function showNearby'), app.indexOf('function selectRoute'));
  assert.ok(nearby.length > 100);
  assert.doesNotMatch(nearby, /searchParams|localStorage|fetch\(|pos\.lat[^,)]*\)?\s*\+?\s*['`]/);
});

test('the page offers the checklist, location button and phone details sheet', async () => {
  const html = await readFile(new URL('../web/tracker.html', import.meta.url), 'utf8');
  assert.match(html, /id="route-checklist"/);
  assert.match(html, /id="locate-me" aria-label="Show my location" aria-pressed="false"/);
  assert.match(html, /class="detail-sheet" id="detail-sheet"><button type="button" class="sheet-toggle" id="sheet-toggle" aria-controls="detail" aria-expanded="false">/);
  const worker = await readFile(new URL('../web/service-worker.js', import.meta.url), 'utf8');
  assert.match(worker, /'\/assets\/locate\.js'/);
});
