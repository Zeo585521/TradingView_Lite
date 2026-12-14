import assert from 'node:assert/strict';
import {numeric,parseHistory,parseQuotes,acceptQuote,mergeBars,quoteSymbols,validateSettings,taipeiDate,aggregateBars,monthsBefore,periodStart,quoteTiming} from '../web/core.mjs';
import relay from '../worker/index.mjs';

assert.equal(numeric('-'),null);assert.equal(numeric(' '),null);assert.equal(numeric('1,234.50'),1234.5);
const historical={stat:'OK',fields:['日期','成交股數','開盤價','最高價','最低價','收盤價'],data:[
 ['115/12/11','2,000','100','110','90','105'],['115/12/10','--','--','--','--','--']]};
const parsed=parseHistory(historical);assert.equal(parsed.skipped,1);assert.equal(parsed.bars[0].time,'2026-12-11');
assert.equal(parsed.bars[0].volume,2000);
const raw={rtcode:'0000',msgArray:[{c:'2330',n:'Test',d:'20261214',t:'11:28:00',z:'-',o:'106',h:'111',l:'103',y:'105',v:'10',trade:{z:'108',t:'11:27:55'}}]};
const q=parseQuotes(raw)['2330'];assert.equal(q.last,108);assert.equal(q.priceSource,'trade.z');assert.equal(q.tradeTime,'11:27:55');
assert.equal(quoteTiming(q).price,'2026-12-14 11:27:55');
assert.equal(quoteTiming(q).snapshot,'2026-12-14 11:28:00');
const carried=acceptQuote(q,{...q,timestamp:q.timestamp+5000,snapshotTime:'11:28:05',last:null,tradeTime:null});
assert.equal(quoteTiming(carried).price,'2026-12-14 11:27:55');
assert.equal(quoteTiming(carried).snapshot,'2026-12-14 11:28:05');
assert.equal(quoteTiming(carried).carried,true);
assert.equal(monthsBefore('2026-05-31',3),'2026-02-28');
assert.equal(monthsBefore('2024-02-29',12),'2023-02-28');
assert.equal(periodStart('2026-12-16','W'),'2026-12-14');
assert.equal(periodStart('2026-12-16','M'),'2026-12-01');
let bars=mergeBars(parsed.bars,q,'2026-12-14');assert.equal(bars.length,2);assert.equal(bars[1].close,108);assert.equal(bars[1].volume,10000);assert.equal(bars[1].official,false);
bars=mergeBars(parsed.bars,{...q,last:109},'2026-12-14');assert.equal(bars.length,2);assert.equal(bars[1].close,109);
const month=aggregateBars(bars,'M');assert.equal(month.length,1);assert.equal(month[0].time,'2026-12-01');
assert.equal(month[0].open,100);assert.equal(month[0].close,109);assert.equal(month[0].high,111);assert.equal(month[0].low,90);assert.equal(month[0].volume,12000);
const week=aggregateBars(bars,'W');assert.equal(week.length,2);assert.equal(week.at(-1).time,'2026-12-14');assert.equal(week.at(-1).close,109);
assert.equal(mergeBars(parsed.bars,{...q,date:'2026-12-11'},'2026-12-14').length,1);
const official={...bars[1],official:true,close:107};assert.equal(mergeBars([...parsed.bars,official],q,'2026-12-14').at(-1).close,107);
assert.equal(acceptQuote(q,{...q,timestamp:q.timestamp-1,last:1}),q);
assert.equal(acceptQuote(q,{...q,timestamp:q.timestamp+5000,last:null}).last,108);
assert.equal(acceptQuote(q,{...q,date:'2026-12-15',timestamp:q.timestamp+86400000,last:null}).last,null);
assert.equal(mergeBars(parsed.bars,{...q,high:100},'2026-12-14').length,1);
const codes=Array.from({length:20},(_,i)=>String(1000+i));assert.equal(quoteSymbols(codes,'2330').length,21);
assert.throws(()=>quoteSymbols([...codes,'9999'],'2330'));
assert.throws(()=>validateSettings({version:1,current:'2330',watchlist:[...codes,'9999']}));
assert.throws(()=>quoteSymbols(['2330','https://evil.example'],'2330'));
assert.equal(taipeiDate(new Date('2026-12-13T16:00:00Z')),'2026-12-14');

const allowed='https://test.github.io';let calls=0;const actualFetch=globalThis.fetch;
globalThis.fetch=async url=>{calls++;assert.equal(new URL(url).host,'mis.twse.com.tw');return new Response(JSON.stringify({...raw,msgArray:[{...raw.msgArray[0],a:'999_888_',b:'1_2_'}]}));};
try{
 const request=origin=>new Request('https://relay.example/quotes?symbols=2330',{headers:{Origin:origin}});
 assert.equal((await relay.fetch(request('https://wrong.example'),{ALLOWED_ORIGIN:allowed})).status,403);assert.equal(calls,0);
 const response=await relay.fetch(request(allowed),{ALLOWED_ORIGIN:allowed});assert.equal(response.status,200);
 assert.equal(response.headers.get('Access-Control-Allow-Origin'),allowed);
 const body=await response.json();assert.equal(body.msgArray[0].trade.z,'108');assert.equal(body.msgArray[0].a,undefined);assert.equal(body.msgArray[0].b,undefined);
 await relay.fetch(request(allowed),{ALLOWED_ORIGIN:allowed});assert.equal(calls,1);
 const invalid=new Request('https://relay.example/quotes?symbols=https://evil.example',{headers:{Origin:allowed}});
 assert.equal((await relay.fetch(invalid,{ALLOWED_ORIGIN:allowed})).status,400);
 assert.equal((await relay.fetch(request(allowed),{})).status,503);
}finally{globalThis.fetch=actualFetch;}
console.log('Core data handling and no-database relay checks passed.');
