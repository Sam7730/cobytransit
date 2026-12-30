import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {loadWebAssets} from '../scripts/assets.mjs';
import {routes} from '../web/assets/catalog.js';

const assets = await loadWebAssets();
const html = assets['/index.html'].body;
const tracker = assets['/tracker.html'].body;

test('the photo homepage and tracker can ship together without booting the map on home', async () => {
  assert.match(html, /<h1>Ride the Valley<\/h1>/);
  assert.doesNotMatch(html, /leaflet|app\.js|map-container|chatgpt\.site|<script[^>]*>[^<\s]/);
  assert.match(tracker, /href="\.\/" class="brand" aria-label="CobyTransit home"/);
  const files = JSON.parse(await readFile('scripts/source-files.json', 'utf8'));
  for(const path of ['/tracker.html','/assets/home.css','/assets/home.js','/assets/valley.webp','/assets/village.webp']) {
    assert.ok(files.includes('web'+path),path);
    assert.ok(assets[path],path);
    if(path.endsWith('.webp')) {
      assert.equal(assets[path].type,'image/webp');
      assert.deepEqual(Buffer.from(assets[path].body,'base64'),await readFile('web'+path));
    }
  }
});

test('each homepage shortcut resolves to a supported view, route or stop', () => {
  const {stops} = JSON.parse(assets['/assets/transit.json'].body);
  const views = new Set();
  const links = [...html.matchAll(/href="(\.\/tracker\.html[^"]*)"/g)];
  for (const [,href] of links) {
    const {searchParams,hash} = new URL(href,'https://example.org');
    views.add(hash);
    if(searchParams.has('route'))assert.ok(routes.some(route=>route.id===searchParams.get('route')),href);
    if(searchParams.has('stop'))assert.ok(Object.hasOwn(stops,searchParams.get('stop')),href);
  }
  assert.deepEqual(views,new Set(['#explore','#plan','#about','#notices']));
});

test('old bookmarks retain route, run, stop, date and view on the same origin', () => {
  for(const suffix of ['','#routes','#stops','#home','?campaign=fall','#about','#plan','#explore','#notices','?routes=1,2','?route=2&run=Route+2-Loop+4&date=2026-11-17#explore','index.html?stop=364286']) {
    const location = new URL('https://example.org/'+suffix);
    let redirect;
    location.replace = next=>{redirect=new URL(next)};
    const stub={addEventListener(){},closest(){return stub}};
    vm.runInNewContext(assets['/assets/home.js'].body, {URL,location,window:stub,document:{...stub,getElementById:()=>stub}});
    if (['','#routes','#stops','#home','?campaign=fall'].includes(suffix)) {
      assert.equal(redirect,undefined);
    } else {
      assert.equal(redirect.origin,location.origin);
      assert.equal(redirect.pathname,'/tracker.html');
      assert.equal(redirect.search,location.search);
      assert.equal(redirect.hash,location.hash || '#explore');
    }
  }
});

test('all screens ship the Ride the Valley theme with working section targets', () => {
  for (const name of ['tracker','privacy','driver','operations','staff']) {
    const source = assets['/'+name+'.html'].body;
    assert.match(source,/href="\/assets\/valley.css"/);
    assert.match(source,/class="valley-hero"/);
    const ids = [...source.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
    assert.equal(ids.length,new Set(ids).size,name);
    for(const [,target] of source.matchAll(/data-jump="([^"]+)"/g))
      assert.ok(ids.includes(target),target);
  }
  assert.equal((tracker.match(/class="valley-hero"/g)||[]).length,4);
  assert.match(tracker,/<body class="valley">/);
  assert.match(tracker,/id="explore-heading" class="valley-hero"/);
  assert.match(tracker,/id="view-bus-map" class="valley-action"/);
});

test('rider and staff reference links stay on themed pages, including nested GPS guides',()=>{
  for(const file of ['route-audit','staff-setup','gps-setup','live-tracking','device-tracking']){
    const page=assets['/'+file+'.html'].body;
    assert.match(page,/<body class="valley">/);
    assert.match(page,/class="valley-hero"/);
    assert.match(page,/<article class="valley-body" id="article"/);
    for(const [,href] of page.matchAll(/href="(\/[^"]+\.html)"/g))assert.ok(assets[href],href);
    assert.doesNotMatch(page,/href="[^"]*\.md"/);
  }
  assert.match(assets['/route-audit.html'].body,/<table>.*Service/);
  assert.match(assets['/staff-setup.html'].body,/<pre><code>/);
  assert.match(tracker,/href=".\/route-audit.html"/);
});
