import {settingsRequest} from './settings.mjs';
/* Fixed TWSE relay and optional GitHub JSON sync. No database or KV. */
const memory = new Map();
const inFlight = new Map();
const calls = [];
const upstream = 'https://mis.twse.com.tw/stock/api/getStockInfo.jsp';

function headers(origin) {
  return {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',
    'Access-Control-Allow-Origin':origin,'Vary':'Origin','X-Content-Type-Options':'nosniff'};
}
function reply(data,status,origin) { return new Response(JSON.stringify(data),{status,headers:headers(origin)}); }
async function fetchQuote(codes,key) {
  const now=Date.now();
  const cached=memory.get(key);
  if(cached&&now-cached.savedAt<4500)return cached.body;
  if(inFlight.has(key))return inFlight.get(key);
  while(calls.length&&now-calls[0]>=5000)calls.shift();
  if(calls.length>=20)throw new Error('rate-limit');
  calls.push(now);
  const task=(async()=>{
    const url=new URL(upstream);
    url.search=new URLSearchParams({ex_ch:codes.map(code=>`tse_${code}.tw`).join('|'),json:'1',delay:'0'});
    const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),7000);
    try{
      const response=await fetch(url,{signal:controller.signal,redirect:'error'});
      if(!response.ok)throw new Error('upstream-status');
      const raw=await response.text();
      if(raw.length>2_000_000)throw new Error('upstream-size');
      const parsed=JSON.parse(raw);
      if(parsed.rtcode!=='0000'||!Array.isArray(parsed.msgArray))throw new Error('upstream-data');
      const fields=['c','n','d','t','z','o','h','l','y','v'];
      const quotes=parsed.msgArray.map(item=>{
        const quote=Object.fromEntries(fields.map(name=>[name,item[name]??null]));
        if(item.trade&&typeof item.trade==='object')quote.trade={t:item.trade.t,z:item.trade.z};
        return quote;
      });
      const body=JSON.stringify({rtcode:'0000',msgArray:quotes});
      memory.set(key,{body,savedAt:Date.now()});
      if(memory.size>32)memory.delete(memory.keys().next().value);
      return body;
    }finally{clearTimeout(timeout);}
  })();
  inFlight.set(key,task);
  try{return await task;}finally{inFlight.delete(key);}
}
export default {
  async fetch(request,env) {
    const url=new URL(request.url);
    if(url.pathname==='/health')return Response.json({app:'tradingview-lite-quotes',database:false});
    const origin=request.headers.get('Origin')||'';
    const allowed=(env.ALLOWED_ORIGIN||'').split(',').map(value=>value.trim()).filter(Boolean);
    if(!allowed.length)return reply({error:'ALLOWED_ORIGIN is not configured'},503,'null');
    if(!allowed.includes(origin))return reply({error:'Origin not allowed'},403,'null');
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{...headers(origin),'Access-Control-Allow-Methods':'GET, PUT, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization'}});
    if(url.pathname==='/settings')return settingsRequest(request,env,(body,status)=>reply(body,status,origin));
    if(url.pathname!=='/quotes')return reply({error:'Not found'},404,origin);
    if(request.method!=='GET')return reply({error:'Method not allowed'},405,origin);
    const codes=[...new Set((url.searchParams.get('symbols')||'').split(','))].sort();
    if(codes.length<1||codes.length>21||codes.some(code=>!/^\d{4,6}$/.test(code)))return reply({error:'Expected 1-21 TWSE security codes'},400,origin);
    try{
      const body=await fetchQuote(codes,codes.join(','));
      return new Response(body,{status:200,headers:headers(origin)});
    }catch(error){
      const limit=error.message==='rate-limit';
      return reply({error:limit?'Too many requests; wait for next refresh':'TWSE quote unavailable; retain last valid data'},limit?429:502,origin);
    }
  }
};
