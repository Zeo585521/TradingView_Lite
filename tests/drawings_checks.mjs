import assert from 'node:assert/strict';
import {validateDrawings,channelGeometry,rightRay,translateDrawing} from '../web/drawing-model.mjs';
import relay from '../worker/index.mjs';
const drawing={id:'channel-1',code:'2330',type:'channel',color:'#e7b65a',points:[{time:'2026-10-01',price:101.234},{time:'2026-11-02',price:123.456},{time:'2026-11-05',price:140.789}]};
assert.deepEqual(validateDrawings([drawing]),[drawing]);
assert.throws(()=>validateDrawings([{...drawing,points:[...drawing.points.slice(0,2),{time:'2026-02-30',price:100}]}]));
assert.throws(()=>validateDrawings([{...drawing,points:[drawing.points[0],drawing.points[0],drawing.points[2]]}]));
assert.throws(()=>validateDrawings([drawing,drawing]));
assert.equal(validateDrawings([{id:'old',type:'horizontal',code:'2317',price:100}])[0].price,100);
const geo=channelGeometry({x:10,y:20},{x:50,y:40},{x:35,y:70});
assert.equal(geo.b.y-geo.a.y,geo.parallelB.y-geo.parallelA.y);
assert.equal(geo.parallelB.y-geo.b.y,geo.parallelA.y-geo.a.y);
assert.equal(channelGeometry({x:10,y:0},{x:10,y:2},{x:20,y:4}),null);
const ray=rightRay({x:50,y:40},{x:10,y:20},200);assert.equal(ray.a.x,10);assert.equal(ray.b.x,200);assert.equal(ray.b.y,115);
const grid=['2026-10-01','2026-10-02','2026-11-02','2026-11-05','2026-11-06'];
const moved=translateDrawing(drawing,grid,1,7.5);assert.deepEqual(moved.points.map(p=>p.time),['2026-10-02','2026-11-05','2026-11-06']);
for(let i=0;i<3;i++)assert.ok(Math.abs(moved.points[i].price-drawing.points[i].price-7.5)<1e-10);
const clamped=translateDrawing(drawing,grid,100,0);assert.deepEqual(clamped.points.map(p=>p.time),moved.points.map(p=>p.time));
assert.equal(translateDrawing(drawing,[],1,0),null);assert.equal(translateDrawing(drawing,grid,0,-1000),null);
const env={ALLOWED_ORIGIN:'https://test.github.io',GITHUB_REPOSITORY:'test/project',GITHUB_TOKEN:'server-only-test-token',SYNC_KEY:'test-password'};
const settings={version:1,watchlist:['2330','2317'],drawings:[drawing]};
let sha=null,stored=null,calls=0;
const actual=globalThis.fetch;
globalThis.fetch=async(url,options)=>{
  calls++;assert.equal(new URL(url).hostname,'api.github.com');assert.equal(new URL(url).pathname,'/repos/test/project/contents/state/settings.json');
  assert.equal(options.headers.Authorization,'Bearer server-only-test-token');
  if(options.method==='PUT'){
    const body=JSON.parse(options.body);if((body.sha||null)!==sha)return Response.json({}, {status:409});
    stored=JSON.parse(Buffer.from(body.content,'base64').toString('utf8'));sha=String(Number(sha||0)+1).padStart(40,'0');return Response.json({content:{sha}});
  }
  if(!stored)return Response.json({}, {status:404});
  return Response.json({type:'file',encoding:'base64',size:JSON.stringify(stored).length,sha,content:Buffer.from(JSON.stringify(stored)).toString('base64')});
};
const request=(method='GET',body=null,key='test-password')=>new Request('https://relay.test/settings',{method,headers:{Origin:env.ALLOWED_ORIGIN,...(method==='PUT'?{'Content-Type':'application/json',Authorization:'Bearer '+key}:{})},...(body?{body:JSON.stringify(body)}:{})});
try{
 assert.equal((await relay.fetch(request(),{ALLOWED_ORIGIN:env.ALLOWED_ORIGIN})).status,503);
 assert.equal(JSON.stringify(await (await relay.fetch(request(),env)).json()),JSON.stringify({sha:null,settings:null}));
 const before=calls;assert.equal((await relay.fetch(request('PUT',{sha:null,settings},'wrong'),env)).status,401);assert.equal(calls,before);
 const save=await relay.fetch(request('PUT',{sha:null,settings}),env);assert.equal(save.status,200);const first=await save.json();
 const load=await relay.fetch(request(),env);assert.equal(JSON.stringify((await load.json()).settings),JSON.stringify(settings));
 assert.equal((await relay.fetch(request('PUT',{sha:first.sha,settings}),env)).status,200);
 assert.equal((await relay.fetch(request('PUT',{sha:first.sha,settings}),env)).status,409);
 assert.equal((await relay.fetch(request('PUT',{sha,settings:{...settings,drawings:[{...drawing,code:'https://bad'}]}}),env)).status,400);
 const preflight=await relay.fetch(new Request('https://relay.test/settings',{method:'OPTIONS',headers:{Origin:env.ALLOWED_ORIGIN}}),env);
 assert.match(preflight.headers.get('Access-Control-Allow-Headers'),/Authorization/);
}finally{globalThis.fetch=actual;}
console.log('Drawing geometry, JSON validation, GitHub read/write, authentication and stale-version conflict checks passed.');
