import http from 'node:http';import {readFile,readdir} from 'node:fs/promises';import path from 'node:path';import handler from '../server/handler.js';
// Support npm run dev -- --host 127.0.0.1 --port 4174 as well as PORT.
import {parseArgs} from 'node:util';
const {values}=parseArgs({options:{
  host:{type:'string'},port:{type:'string'},strictPort:{type:'boolean'}
}});
const host=values.host ?? process.env.HOST ?? '127.0.0.1';
const port=Number(values.port ?? process.env.PORT ?? 4173);
if(!Number.isInteger(port)||port<1||port>65535)throw Error('Choose a port from 1 to 65535.');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.zip':'application/zip','.md':'text/plain; charset=utf-8','.txt':'text/plain; charset=utf-8'};
const env={LOCAL_ASSET_CONTENTS:{}};for(const key of ['SCPT_VEHICLES_URL','SCPT_VEHICLES_TOKEN','SCPT_ROUTE_MAP','TOMTOM_API_KEY','ADMIN_TOKEN','GPS_DEVICES_JSON','DISPATCH_TOKEN'])if(process.env[key])env[key]=process.env[key];async function assets(){const result={};async function walk(dir){for(const e of await readdir(dir,{withFileTypes:true})){const f=path.join(dir,e.name);if(e.isDirectory())await walk(f);else if(types[path.extname(f)]){const b=await readFile(f),base64=/\.(zip|png)$/.test(f);result['/'+path.relative('web',f).split(path.sep).join('/')]={type:types[path.extname(f)],body:b.toString(base64?'base64':'utf8'),base64};}}}await walk('web');return result;}
const server=http.createServer(async(req,res)=>{try{env.LOCAL_ASSET_CONTENTS=await assets();const url=new URL(req.url,`http://${req.headers.host}`);const parts=[];let size=0;if(!['GET','HEAD'].includes(req.method)){for await(const part of req){size+=part.length;if(size>1500000){res.writeHead(413).end('Payload too large');return;}parts.push(part);}}const request=new Request(url,{method:req.method,headers:req.headers,...(!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(parts)}:{})});const result=await handler.fetch(request,env);res.writeHead(result.status,Object.fromEntries(result.headers));res.end(req.method==='HEAD'?undefined:Buffer.from(await result.arrayBuffer()));}catch{res.writeHead(500,{'Content-Type':'text/plain'}).end('Preview unavailable');}});
server.on('error',error=>{
  if(error.code!=='EADDRINUSE')throw error;
  console.error(`Port ${port} is in use. Stop the other server or try npm run dev -- --port ${port===4174?4175:4174}`);
  process.exitCode=1;
});
server.listen(port,host,()=>console.log(`CobyTransit preview ready at http://${host.includes(':')?'['+host+']':host}:${port}`));
