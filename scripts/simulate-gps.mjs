// TEST ONLY: drives a pretend bus along a real route line and sends GPS-style
// updates to a CobyTransit server running on this computer. The positions are
// simulated, so this refuses to send anywhere except localhost.
//
//   node scripts/simulate-gps.mjs                 # Route 2, test-bus-01, http://localhost:4173
//   node scripts/simulate-gps.mjs --route 22 --base http://localhost:4180 --mph 40
//
// Reads GPS_DEVICES_JSON and DISPATCH_TOKEN from .env (see docs/LIVE_TRACKING.md).
// Press Ctrl+C to stop; the bus disappears from the rider map about 90 seconds later.
import { readFile } from 'node:fs/promises';

const args = Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean)
  .map(part => part.trim().split(/\s+/)).map(([key, value]) => [key, value ?? true]));
try { process.loadEnvFile('.env'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
const base = new URL(args.base || `http://localhost:${process.env.PORT || 4173}`);
const routeId = String(args.route || '2'), mph = Number(args.mph || 25), every = Number(args.every || 6);

if (!Number.isFinite(mph) || mph <= 0 || mph > 100 || !Number.isFinite(every) || every < 6 || every > 3600) {
  console.error('Choose a speed above 0 and up to 100 mph and an interval of 6–3600 seconds.');
  process.exit(1);
}
if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password ||
    !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)) {
  console.error('Refusing to send simulated GPS to a non-local server. Use http://localhost:<port>.');
  process.exit(1);
}
const devices = JSON.parse(process.env.GPS_DEVICES_JSON || '{}');
const vehicleId = String(args.vehicle || Object.keys(devices)[0] || '');
const deviceToken = Object.hasOwn(devices, vehicleId) && devices[vehicleId], dispatchToken = process.env.DISPATCH_TOKEN;
if (!deviceToken || !dispatchToken) {
  console.error('Missing test keys. Add GPS_DEVICES_JSON and DISPATCH_TOKEN to .env, then start the server with: npm start');
  process.exit(1);
}

const data = JSON.parse(await readFile(new URL('../web/assets/transit.json', import.meta.url)));
const trip = data.trips.find(t => t.route === routeId);
if (!trip) { console.error(`Route ${routeId} has no route line to follow. Try 1, 2, 2A, 3 or 22.`); process.exit(1); }
const points = data.shapes[trip.shape];

// Distance along the line, so the bus moves at a steady speed.
const rad = d => d * Math.PI / 180;
const meters = (a, b) => { const dLat = rad(b[0] - a[0]), dLon = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h))); };
const along = [0]; for (let i = 1; i < points.length; i++) along.push(along[i - 1] + meters(points[i - 1], points[i]));
const total = along.at(-1);
const positionAt = distance => {
  const d = distance % total; let i = along.findIndex(x => x >= d); if (i <= 0) return points[0];
  const t = (d - along[i - 1]) / ((along[i] - along[i - 1]) || 1);
  return [points[i - 1][0] + (points[i][0] - points[i - 1][0]) * t, points[i - 1][1] + (points[i][1] - points[i - 1][1]) * t];
};

async function call(path, token, body) {
  const response = await fetch(new URL(path, base), { redirect: 'error', signal: AbortSignal.timeout(5000), method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined });
  const value = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(`${path} → HTTP ${response.status}: ${value.error || 'request failed'}`);
  return value;
}

// 1. Dispatcher assigns the pretend bus to the route (what /operations.html does).
const fleet = await call('/api/operations', dispatchToken);
await call('/api/assignments', dispatchToken, { routeId, vehicleId, expectedRevision: fleet.revision });
console.log(`TEST: ${vehicleId} assigned to Route ${routeId}. Following its ${(total / 1609.344).toFixed(1)}-mile line at ${mph} mph.`);
console.log(`Open ${new URL('/?route=' + encodeURIComponent(routeId) + '#explore', base)} and watch for the bus marker. Ctrl+C to stop.`);

// 2. Send a measurement every few seconds (the server accepts one per 5 s per bus).
let distance = 0, sent = 0;
const tick = async () => {
  const [latitude, longitude] = positionAt(distance);
  try {
    await call('/api/gps', deviceToken, { vehicleId, latitude: +latitude.toFixed(6), longitude: +longitude.toFixed(6), accuracy: 10, measuredAt: new Date().toISOString() });
    sent++; console.log(`#${sent} ${new Date().toLocaleTimeString()}  ${latitude.toFixed(5)}, ${longitude.toFixed(5)}  (${(distance % total / 1609.344).toFixed(2)} mi along)`);
  } catch (error) { console.error(error.message); }
  distance += mph * 0.44704 * every;
};
await tick();
const timer = setInterval(tick, every * 1000);
process.on('SIGINT', () => { clearInterval(timer); console.log(`\nStopped after ${sent} updates. The bus leaves the rider map within 90 seconds.`); process.exit(0); });
