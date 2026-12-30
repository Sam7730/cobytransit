import http from 'node:http';import {loadWebAssets} from './assets.mjs';import handler from '../server/handler.js';
// Support npm run dev -- --host 127.0.0.1 --port 4174 as well as PORT.
import {parseArgs} from 'node:util';
const {values}=parseArgs({options:{
  host:{type:'string'},port:{type:'string'},strictPort:{type:'boolean'}
}});
const host=values.host ?? process.env.HOST ?? '127.0.0.1';
const port=Number(values.port ?? process.env.PORT ?? 4173);
if(!Number.isInteger(port)||port<1||port>65535)throw Error('Choose a port from 1 to 65535.');
const env={LOCAL_ASSET_CONTENTS:{}};for(const key of ['SCPT_VEHICLES_URL','SCPT_VEHICLES_TOKEN','SCPT_ROUTE_MAP','TOMTOM_API_KEY','ADMIN_TOKEN','GPS_DEVICES_JSON','DISPATCH_TOKEN'])if(process.env[key])env[key]=process.env[key];
const server=http.createServer(async(req,res)=>{try{env.LOCAL_ASSET_CONTENTS=await loadWebAssets();const url=new URL(req.url,`http://${req.headers.host}`);const parts=[];let size=0;if(!['GET','HEAD'].includes(req.method)){for await(const part of req){size+=part.length;if(size>1500000){res.writeHead(413).end('Payload too large');return;}parts.push(part);}}const request=new Request(url,{method:req.method,headers:req.headers,...(!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(parts)}:{})});const result=await handler.fetch(request,env);res.writeHead(result.status,Object.fromEntries(result.headers));res.end(req.method==='HEAD'?undefined:Buffer.from(await result.arrayBuffer()));}catch{res.writeHead(500,{'Content-Type':'text/plain'}).end('Preview unavailable');}});
server.on('error',error=>{
  if(error.code!=='EADDRINUSE')throw error;
  console.error(`Port ${port} is in use. Stop the other server or try npm run dev -- --port ${port===4174?4175:4174}`);
  process.exitCode=1;
});
server.listen(port,host,()=>console.log(`CobyTransit preview ready at http://${host.includes(':')?'['+host+']':host}:${port}`));
