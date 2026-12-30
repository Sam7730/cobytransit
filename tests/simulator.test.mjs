import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createNodeServer} from '../server/node.js';
import {FileStore} from '../server/file-store.js';
import {freshVehicle} from '../web/assets/live-data.js';

test('local Route 2 simulator sends two moving positions through the rider API', {timeout:25000}, async t=>{
  const directory=await mkdtemp(path.join(tmpdir(),'coby-sim-'));
  const keys={GPS_DEVICES_JSON:JSON.stringify({'test-bus-01':randomUUID()}),DISPATCH_TOKEN:randomUUID()};
  const server=createNodeServer({...keys,LOCAL_ASSET_CONTENTS:{},BUCKET:new FileStore(directory)});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  const snapshot=async()=> (await fetch(base+'/api/vehicles')).json();
  const child=spawn(process.execPath,[path.resolve('scripts/simulate-gps.mjs'),'--base',base],{cwd:directory,env:keys});
  t.after(async()=>{
    if(child.exitCode===null && !child.signalCode){const done=once(child,'exit');child.kill();await done;}
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    await rm(directory,{recursive:true,force:true});
  });
  const samples=[];
  for await(const chunk of child.stdout){
    if(!/#\d+ /.test(chunk.toString()))continue;
    const body=await snapshot();
    assert.equal(body.status,'live');
    assert.equal(body.vehicles.length,1);
    const [bus]=body.vehicles;
    assert.equal(bus.routeId,'2');
    assert.equal(bus.id,'test-bus-01');
    assert.ok(freshVehicle(bus));
    samples.push(bus);
    if(samples.length===2)break;
  }
  assert.equal(samples.length,2);
  const [a,b]=samples;
  assert.ok(b.timestamp>a.timestamp);
  assert.notDeepEqual([a.lat,a.lon],[b.lat,b.lon]);
});
