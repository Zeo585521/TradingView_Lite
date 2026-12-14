import {MAX_WATCHLIST,validCode,parseHistory,parseQuotes,acceptQuote,mergeBars,aggregateBars,taipeiDate,quoteSymbols,validateSettings,monthsBefore,periodStart,quoteTiming} from './core.mjs';
import {createDrawingTools} from './drawings.mjs';
import {createSync} from './sync.mjs';
import {marketPhase,pricePulse,parseCalendar} from './market.mjs';
const $ = id => document.getElementById(id);
const defaults = {version:1,watchlist:['2330','2317','2454','0050'],current:'2330',period:'D',drawings:[]};
let preferences = structuredClone(defaults);
try { const value=localStorage.getItem('tradingview-lite-v1'); if(value) preferences=validateSettings(JSON.parse(value)); } catch { /* Corrupt preferences do not prevent startup. */ }
const quotes = new Map();
const flashes=new Map();
let closedDates=new Set(),calendarYear=0,calendarReady=false,calendarAttempt=0;
const monthly = new Map();
let daily = [], generation=0, historyController=null, quoteController=null;
let quoteBusy=false, paused=false, disposed=false, toastTimer;
let lastQuoteRequest=0, renderedRange=false, lastRequestKey='';
let sourceStatus='等待報價', historyStatus='準備載入歷史資料';
let historyBusy=false,historyExhausted=false,nextMonthOffset=0,historyData=new Map();
let userNavigated=false,pointerHeld=false,backfillTimer,lastBackfill=0;
let initialCutoff=null;
let syncing=null;
function displayedHistory(){
  const start=initialCutoff?periodStart(initialCutoff,preferences.period):null;
  return [...historyData.values()].filter(bar=>!start||bar.time>=start).sort((a,b)=>a.time.localeCompare(b.time));
}
const format = value => Number.isFinite(value) ? value.toLocaleString('zh-TW',{maximumFractionDigits:2}) : '—';
const signClass = change => change>0?'up':change<0?'down':'';
function toast(text) { $('toast').textContent=text; $('toast').hidden=false; clearTimeout(toastTimer); toastTimer=setTimeout(()=>$('toast').hidden=true,3500); }
function save(notify=true) { try{localStorage.setItem('tradingview-lite-v1',JSON.stringify(preferences));}catch{toast('瀏覽器無法保存設定，請匯出 JSON 備份。');}if(notify)syncing?.changed(); }
function setNotice(text='') { $('notice').textContent=text; $('notice').hidden=!text; }

const chart = LightweightCharts.createChart($('chart'),{
  autoSize:true,layout:{background:{type:'solid',color:'#11151b'},textColor:'#8593a8',fontFamily:'system-ui, sans-serif',fontSize:12,attributionLogo:true},
  grid:{vertLines:{color:'#202630'},horzLines:{color:'#202630'}},
  rightPriceScale:{borderColor:'#303845'},timeScale:{borderColor:'#303845',rightOffset:12,timeVisible:false},
  crosshair:{mode:LightweightCharts.CrosshairMode.Normal},localization:{locale:'zh-TW'}
});
const candles=chart.addSeries(LightweightCharts.CandlestickSeries,{upColor:'#f16b78',downColor:'#3ec8a6',wickUpColor:'#f16b78',wickDownColor:'#3ec8a6',borderVisible:false});
const volumes=chart.addSeries(LightweightCharts.HistogramSeries,{priceFormat:{type:'volume'},priceScaleId:'volume',lastValueVisible:false,priceLineVisible:false});
candles.priceScale().applyOptions({scaleMargins:{top:.10,bottom:.24}});
volumes.priceScale().applyOptions({scaleMargins:{top:.82,bottom:0}});
const drawingTools=createDrawingTools({chart,series:candles,host:$('chart').parentElement,toolbar:$('draw-tools'),getState:()=>preferences,getDaily:()=>mergeBars(daily,quotes.get(preferences.current)),onChange:()=>save(),toast});
function fitChart(){const count=candles.data().length;if(count)chart.timeScale().setVisibleLogicalRange({from:-.5,to:count-1+12});}

function renderChart(fit=false){
  const merged=mergeBars(daily,quotes.get(preferences.current));
  const bars=aggregateBars(merged,preferences.period);
  candles.setData(bars.map(bar=>({time:bar.time,open:bar.open,high:bar.high,low:bar.low,close:bar.close,
    ...(!bar.official?{color:bar.close>=bar.open?'#c05d69':'#349a84'}:{})})));
  volumes.setData(bars.filter(bar=>bar.volume!=null).map(bar=>({time:bar.time,value:bar.volume/1000,color:bar.close>=bar.open?'#f16b784b':'#3ec8a64b'})));
  if(fit&&bars.length){fitChart();renderedRange=true;}
  const latest=merged.at(-1);
  $('bar-state').textContent=latest&&!latest.official?'今日為盤中快照 · 尚非正式日收盤':'原始股價 · 未還原';
}
function renderHeader(){
  const code=preferences.current,q=quotes.get(code);
  if(document.activeElement!==$('code'))$('code').value=code;
  document.title=`${code} ${q?.name||'上市證券'} · TradingView Lite`;
  $('favorite').textContent=preferences.watchlist.includes(code)?'移出自選':'加入自選';
  const latest=daily.at(-1);
  const timing=quoteTiming(q,latest);
  $('price-time').textContent=timing.price;$('snapshot-time').textContent=timing.snapshot;$('carried-note').hidden=!timing.carried;
  $('price-time').title='此價格對應的來源時間（台灣時間），不是本機請求時間';
  $('open').textContent=format(q?.open??latest?.open);$('high').textContent=format(q?.high??latest?.high);$('low').textContent=format(q?.low??latest?.low);
  $('volume').textContent=q?.volumeUnits!=null?`${format(q.volumeUnits)} 張`:(latest?.volume!=null?`${format(latest.volume/1000)} 千股`:'—');
  $('refresh-status').textContent=sourceStatus;$('history-status').textContent=historyStatus;
  for(const button of $('periods').querySelectorAll('button'))button.classList.toggle('active',button.dataset.period===preferences.period);
}
function renderWatchlist(){
  $('count').textContent=`${preferences.watchlist.length} / ${MAX_WATCHLIST}`;
  $('watch-items').replaceChildren();
  for(const code of preferences.watchlist){
    const q=quotes.get(code),button=document.createElement('button');
    button.className='watch-row'+(code===preferences.current?' active':'');button.type='button';
    const pulse=flashes.get(code);if(pulse&&pulse.until>Date.now())button.classList.add('flash-'+pulse.direction);
    const title=document.createElement('span'),strong=document.createElement('strong'),name=document.createElement('small');
    title.className='watch-title';strong.className='watch-code';
    const mark=document.createElement('span');mark.className='market-mark';
    const ticker=document.createElement('span');ticker.textContent=code;strong.append(mark,ticker);
    name.textContent=q?.name||'上市證券';title.append(strong,name);
    const price=document.createElement('span');price.className='watch-price';
    const value=document.createElement('span');value.textContent=format(q?.last);
    price.append(value);
    const percent=document.createElement('span');percent.className='watch-change';
    if(q?.last!=null&&q.previousClose>0){const change=(q.last/q.previousClose-1)*100;percent.textContent=`${change>0?'+':''}${change.toFixed(2)}%`;percent.classList.add(signClass(change)||'flat');}
    else percent.textContent='—';
    button.append(title,price,percent);button.addEventListener('click',()=>selectSymbol(code));$('watch-items').append(button);
  }
  if(!preferences.watchlist.length){const empty=document.createElement('p');empty.className='muted';empty.textContent='查詢商品後，按「加入自選」。';$('watch-items').append(empty);}
  updateSessionLabels();
}
function updateSessionLabels(){
  const phase=marketPhase(new Date(),closedDates);
  for(const mark of $('watch-items').querySelectorAll('.market-mark')){mark.textContent=phase.label;mark.dataset.phase=phase.key;mark.title=phase.reason+(calendarReady?'':' · 休市日曆尚未取得，暫依一般時段');}
  loadCalendar();
}
async function loadCalendar(){
  const year=Number(taipeiDate().slice(0,4));
  if(calendarYear===year||Date.now()-calendarAttempt<1800000)return;
  calendarYear=year;calendarReady=false;calendarAttempt=Date.now();closedDates=new Set();
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),10000);
  try{const url=new URL('https://www.twse.com.tw/rwd/zh/holidaySchedule/holidaySchedule');url.search=new URLSearchParams({date:year+'0101',response:'json'});
    const response=await fetch(url,{signal:controller.signal,credentials:'omit'});if(!response.ok)throw new Error('calendar');
    closedDates=parseCalendar(await response.json(),year);calendarReady=true;
  }catch{calendarYear=0;}finally{clearTimeout(timeout);if(!disposed){const phase=marketPhase(new Date(),closedDates);for(const mark of $('watch-items').querySelectorAll('.market-mark')){mark.textContent=phase.label;mark.dataset.phase=phase.key;mark.title=phase.reason+(calendarReady?'':' · 休市日曆尚未取得，暫依一般時段');}}}
}
function historyMonths(count){
  const [year,month]=taipeiDate().split('-').map(Number);
  return Array.from({length:count},(_,index)=>{const date=new Date(Date.UTC(year,month-1-index,1));return date.toISOString().slice(0,7).replace('-','')+'01';});
}
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function historyJson(url,parent){
  const controller=new AbortController();const abort=()=>controller.abort();
  if(parent.aborted)throw new DOMException('Aborted','AbortError');
  parent.addEventListener('abort',abort,{once:true});const timeout=setTimeout(abort,12000);
  try{const response=await fetch(url,{signal:controller.signal,credentials:'omit'});if(!response.ok)throw new Error(`HTTP ${response.status}`);return await response.json();}
  finally{clearTimeout(timeout);parent.removeEventListener('abort',abort);}
}
async function loadHistory(reset=true){
  if(!reset&&(historyBusy||historyExhausted))return;
  if(reset){
    historyController?.abort();historyController=new AbortController();generation++;
    historyData=new Map();nextMonthOffset=0;historyExhausted=false;userNavigated=false;
    initialCutoff=monthsBefore(taipeiDate(),Number($('months').value));
    daily=[];renderedRange=false;historyStatus='歷史資料載入中';$('loading').hidden=false;setNotice();renderChart();renderHeader();
  }
  const controller=historyController,token=generation,code=preferences.current;
  // One extra month provides complete week/month boundaries near the cutoff.
  const count=reset?Number($('months').value)+2:6;
  if(!reset)initialCutoff=null;
  let skipped=0,failures=0;historyBusy=true;lastBackfill=Date.now();
  for(let offset=0;offset<count;offset++){
    if(controller.signal.aborted||token!==generation)return;
    const month=historyMonths(nextMonthOffset+1).at(-1);
    if(month<'20100101'){historyExhausted=true;break;}
    try{
      const key=code+':'+month;
      let parsed=monthly.get(key);
      // In-memory cache only; no market data is written to localStorage or JSON.
      if(!parsed||Date.now()-parsed.savedAt>60000){
        const url=new URL('https://www.twse.com.tw/rwd/zh/afterTrading/STOCK_DAY');
        url.search=new URLSearchParams({date:month,stockNo:code,response:'json'});
        parsed={...parseHistory(await historyJson(url,controller.signal)),savedAt:Date.now()};monthly.set(key,parsed);
        // Follow conservative spacing for the historical report service.
        await delay(1800);
      }
      if(controller.signal.aborted||token!==generation)return;
      for(const bar of parsed.bars)historyData.set(bar.time,bar);skipped+=parsed.skipped;
    }catch(error){
      if(controller.signal.aborted||token!==generation)return;
      failures++;
      setNotice(`部分歷史資料未取得：${error.name==='AbortError'?'請求逾時':error.message}。保留已載入資料，可稍後重新選擇期間重試。`);
      // Stop after failures to avoid hammering a rate-limited upstream.
      break;
    }
    nextMonthOffset++;
    const previousBars=aggregateBars(mergeBars(daily,quotes.get(code)),preferences.period);
    const previousFirst=previousBars[0]?.time;
    const range=chart.timeScale().getVisibleLogicalRange();
    daily=displayedHistory();
    const newBars=aggregateBars(mergeBars(daily,quotes.get(code)),preferences.period);
    const addedBefore=previousFirst?newBars.filter(bar=>bar.time<previousFirst).length:0;
    historyStatus=`歷史 ${daily.length} 根`+(!reset?' · 補載中':offset<count-1?' · 載入中':'')+(skipped?` · 排除 ${skipped} 筆缺值`:'');
    $('loading').hidden=daily.length>0;renderChart(reset&&!userNavigated);renderHeader();
    if((!reset||userNavigated)&&range&&addedBefore>0)chart.timeScale().setVisibleLogicalRange({from:range.from+addedBefore,to:range.to+addedBefore});
  }
  if(token!==generation)return;
  historyBusy=false;$('loading').hidden=true;
  historyStatus=`歷史 ${daily.length} 根`+(failures?' · 部分區間未取得':historyExhausted?' · 已至來源最早範圍':' · 左拖可補載');
  if(!daily.length)setNotice('目前沒有可顯示的歷史日 K。此版先支援證交所上市股票／一般 ETF，請確認代碼或稍後重試。');
  renderHeader();
  if(!failures)setTimeout(maybeBackfill,300);
}
function maybeBackfill(){
  const range=chart.timeScale().getVisibleLogicalRange();
  if(disposed||document.hidden||drawingTools.isEditing()||!userNavigated||historyBusy||historyExhausted||!range||range.from>20||Date.now()-lastBackfill<2000)return;
  loadHistory(false);
}
$('chart').addEventListener('wheel',()=>{userNavigated=true;},{passive:true});
$('chart').addEventListener('pointerdown',()=>{pointerHeld=true;});
$('chart').addEventListener('pointermove',()=>{if(pointerHeld)userNavigated=true;});
window.addEventListener('pointerup',()=>{pointerHeld=false;});
chart.timeScale().subscribeVisibleLogicalRangeChange(()=>{clearTimeout(backfillTimer);backfillTimer=setTimeout(maybeBackfill,250);});
function quoteEndpoint(){
  const configured=window.TRADINGVIEW_LITE_CONFIG?.quoteEndpoint?.trim();
  if(configured)return configured;
  return ['127.0.0.1','localhost'].includes(location.hostname)?new URL('/api/quotes',location.href).href:null;
}
async function refreshQuotes(){
  if(disposed||paused||document.hidden||quoteBusy||Date.now()-lastQuoteRequest<4800)return;
  const endpoint=quoteEndpoint();
  if(!endpoint){sourceStatus='報價服務尚未設定';renderHeader();setNotice('GitHub Pages 的歷史日 K 可直接使用；五秒報價需要先設定無資料庫的 API 轉接網址，詳見專案 README。');return;}
  const codes=quoteSymbols(preferences.watchlist,preferences.current),key=[...codes].sort().join(',');
  quoteController=new AbortController();const controller=quoteController;
  const timer=setTimeout(()=>controller.abort(),9000);quoteBusy=true;lastQuoteRequest=Date.now();lastRequestKey=key;
  try{
    const url=new URL(endpoint,location.href);url.searchParams.set('symbols',codes.join(','));
    const response=await fetch(url,{signal:controller.signal,credentials:'omit',cache:'no-store'});
    if(!response.ok)throw new Error(`HTTP ${response.status}`);
    const data=parseQuotes(await response.json());
    if(disposed||key!==quoteSymbols(preferences.watchlist,preferences.current).sort().join(','))return;
    for(const [code,q]of Object.entries(data)){
      const previous=quotes.get(code),next=acceptQuote(previous,q),direction=pricePulse(previous,next,new Date(),closedDates);
      quotes.set(code,next);if(direction)flashes.set(code,{direction,until:Date.now()+900});
    }
    const current=quotes.get(preferences.current);
    const date=current?.date||'';
    sourceStatus=current?`資料 ${date} ${current.snapshotTime} · 最近成交 ${current.tradeTime||'—'}`:'本次沒有目前商品的報價';
    if(current?.carried)sourceStatus+=' · 沿用有效成交價';
    $('batch-info').textContent=`每批 1 次請求 · ${codes.length} 檔`;
    renderHeader();renderWatchlist();renderChart(!renderedRange&&daily.length>0);
  }catch(error){
    if(disposed)return;
    sourceStatus=error.name==='AbortError'?'報價逾時，保留最後有效資料':`報價暫時失敗 (${error.message})，保留最後有效資料`;
    renderHeader();
  }finally{clearTimeout(timer);quoteBusy=false;if(quoteController===controller)quoteController=null;}
}
function selectSymbol(code){
  if(!validCode(code)){toast('請輸入 4～6 位數的上市證券代碼。');return;}
  if(code===preferences.current&&daily.length)return;
  quoteController?.abort();preferences.current=code;drawingTools.reset();daily=[];save();sourceStatus='等待此商品報價';
  renderHeader();renderWatchlist();loadHistory();
  // New symbols join the next scheduled batch; no extra request burst on rapid switching.
}
$('search').addEventListener('submit',event=>{event.preventDefault();selectSymbol($('code').value.trim());});
$('favorite').addEventListener('click',()=>{
  const index=preferences.watchlist.indexOf(preferences.current);
  if(index>=0)preferences.watchlist.splice(index,1);
  else{if(preferences.watchlist.length>=MAX_WATCHLIST){toast('自選清單最多 20 檔，請先移出一檔。');return;}preferences.watchlist.push(preferences.current);}
  quoteController?.abort();save();renderHeader();renderWatchlist();
});
$('periods').addEventListener('click',event=>{const period=event.target.dataset.period;if(!period)return;userNavigated=false;preferences.period=period;drawingTools.reset();daily=displayedHistory();save();historyStatus=`日資料 ${daily.length} 筆 · ${period==='D'?'日':period==='W'?'週':'月'} K`;renderHeader();renderChart(true);});
$('months').addEventListener('change',()=>loadHistory());
$('fit').addEventListener('click',fitChart);
$('pause').addEventListener('click',()=>{paused=!paused;$('pause').textContent=paused?'恢復報價':'暫停報價';if(paused){quoteController?.abort();sourceStatus='報價已暫停';renderHeader();}else refreshQuotes();});
$('export').addEventListener('click',()=>{const blob=new Blob([JSON.stringify(preferences,null,2)],{type:'application/json'});const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download=`tradingview-lite-${taipeiDate()}.json`;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);});
$('import').addEventListener('click',()=>$('file').click());
$('file').addEventListener('change',async event=>{
  const file=event.target.files[0];if(!file)return;
  try{if(file.size>500000)throw new Error('JSON 檔案過大');const next=validateSettings(JSON.parse(await file.text()));if(!confirm('以此 JSON 取代目前自選、繪圖與顯示設定？'))return;preferences=next;drawingTools.reset();daily=[];save();quoteController?.abort();renderHeader();renderWatchlist();loadHistory();toast('已匯入設定');}
  catch(error){toast(`匯入失敗：${error.message}`);}finally{event.target.value='';}
});
document.addEventListener('visibilitychange',()=>{if(document.hidden)quoteController?.abort();else refreshQuotes();});
window.addEventListener('pagehide',()=>{disposed=true;clearInterval(poller);clearTimeout(backfillTimer);quoteController?.abort();historyController?.abort();drawingTools.dispose();syncing?.dispose();});
window.addEventListener('pageshow',event=>{if(event.persisted)location.reload();});
renderHeader();renderWatchlist();loadHistory();refreshQuotes();
syncing=createSync({getState:()=>preferences,isEditing:drawingTools.isEditing,applyRemote:value=>{drawingTools.reset();preferences.watchlist=value.watchlist;preferences.drawings=value.drawings;save(false);renderWatchlist();renderHeader();},toast});
const poller=setInterval(()=>{updateSessionLabels();refreshQuotes();},5000);
// Diagnostic counters for automated checks; never contain authentication data.
window.tradingViewLiteState=()=>({current:preferences.current,historyBars:daily.length,watchlistCount:preferences.watchlist.length,
  quotes:quotes.size,quoteBusy,requestKey:lastRequestKey,paused,sourceStatus,historyStatus,historyBusy,nextMonthOffset,
  latestBar:aggregateBars(mergeBars(daily,quotes.get(preferences.current)),preferences.period).at(-1),currentQuote:quotes.get(preferences.current),period:preferences.period});
