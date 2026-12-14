import {validateDrawings} from './drawing-model.mjs';
export const MAX_WATCHLIST = 20;
export const validCode = value => typeof value === 'string' && /^\d{4,6}$/.test(value);
export function numeric(value) {
  if (value == null || value === '' || typeof value === 'boolean') return null;
  const cleaned = String(value).replaceAll(',', '').trim();
  if (!cleaned) return null;
  const number = Number(cleaned);
  return Number.isFinite(number) && number >= 0 ? number : null;
}
export function taipeiDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Taipei', year:'numeric', month:'2-digit', day:'2-digit'}).format(now);
}
export function monthsBefore(iso, months) {
  const [year,month,day]=iso.split('-').map(Number);
  const start=new Date(Date.UTC(year,month-1-months,1));
  const lastDay=new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+1,0)).getUTCDate();
  start.setUTCDate(Math.min(day,lastDay));
  return start.toISOString().slice(0,10);
}
export function periodStart(iso, period) {
  if(period==='M')return iso.slice(0,7)+'-01';
  if(period==='W'){
    const date=new Date(iso+'T00:00:00Z');
    date.setUTCDate(date.getUTCDate()-(date.getUTCDay()+6)%7);
    return date.toISOString().slice(0,10);
  }
  return iso;
}
export function quoteTiming(quote,historical=null) {
  return {
    price:quote?.last!=null&&quote.tradeTime?`${quote.date} ${quote.tradeTime}`:
      historical?`${historical.time}（歷史收盤）`:'尚未取得',
    snapshot:quote?`${quote.date} ${quote.snapshotTime}`:'尚未取得',
    carried:Boolean(quote?.carried)
  };
}
function dateFromROC(value) {
  const match = /^(\d{2,4})\/(\d{2})\/(\d{2})$/.exec(value || '');
  if (!match) return null;
  const year = Number(match[1]) < 1911 ? Number(match[1]) + 1911 : Number(match[1]);
  const iso = `${year}-${match[2]}-${match[3]}`;
  return Number.isFinite(Date.parse(iso)) ? iso : null;
}
export function parseHistory(data) {
  if (data.stat !== 'OK' || !Array.isArray(data.data)) throw new Error(data.stat || '歷史資料格式不符');
  const fields = data.fields || [];
  const index = Object.fromEntries(['日期','成交股數','開盤價','最高價','最低價','收盤價'].map(name => [name, fields.indexOf(name)]));
  if (Object.values(index).some(i => i < 0)) throw new Error('歷史欄位已變更');
  let skipped = 0;
  const bars = [];
  for (const row of data.data) {
    const bar = {time:dateFromROC(row[index['日期']]), open:numeric(row[index['開盤價']]),
      high:numeric(row[index['最高價']]), low:numeric(row[index['最低價']]), close:numeric(row[index['收盤價']]),
      volume:numeric(row[index['成交股數']]), official:true};
    if (!validBar(bar)) { skipped++; continue; }
    bars.push(bar);
  }
  return {bars, skipped};
}
export function validBar(bar) {
  return Boolean(bar.time) && ['open','high','low','close'].every(k => Number.isFinite(bar[k]) && bar[k] > 0)
    && bar.low <= Math.min(bar.open, bar.close) && bar.high >= Math.max(bar.open, bar.close) && bar.low <= bar.high;
}
function sourceTime(date, time) {
  if (!/^\d{8}$/.test(date || '') || !/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(time || '')) return null;
  const iso = date.slice(0,4)+'-'+date.slice(4,6)+'-'+date.slice(6,8);
  const timestamp = Date.parse(iso+'T'+time+'+08:00');
  return Number.isFinite(timestamp) ? {date:iso, time, timestamp} : null;
}
export function parseQuotes(data) {
  if (data.rtcode !== '0000' || !Array.isArray(data.msgArray)) throw new Error(data.rtmessage || '報價來源回應異常');
  const result = {};
  for (const raw of data.msgArray) {
    if (!validCode(raw.c)) continue;
    const snapshot = sourceTime(raw.d, raw.t);
    if (!snapshot) continue;
    let last = numeric(raw.z);
    let trade = snapshot;
    let priceSource = 'z';
    if (!(last > 0)) {
      last = numeric(raw.trade?.z);
      trade = sourceTime(raw.d, raw.trade?.t);
      priceSource = 'trade.z';
    }
    if (!(last > 0) || !trade) { last = null; trade = null; }
    result[raw.c] = {code:raw.c, name:raw.n || raw.c, date:snapshot.date, snapshotTime:snapshot.time,
      timestamp:snapshot.timestamp, tradeTime:trade?.time || null, last, priceSource,
      open:numeric(raw.o), high:numeric(raw.h), low:numeric(raw.l), previousClose:numeric(raw.y),
      volumeUnits:numeric(raw.v), receivedAt:Date.now(), carried:false};
  }
  return result;
}
export function acceptQuote(previous, next) {
  if (!next || previous && next.timestamp < previous.timestamp) return previous;
  if (next.last == null && previous?.date === next.date && previous.last != null) {
    return {...next, last:previous.last, tradeTime:previous.tradeTime, priceSource:previous.priceSource, carried:true};
  }
  return next;
}
export function mergeBars(history, quote, today = taipeiDate()) {
  const byDate = new Map(history.map(bar => [bar.time, {...bar}]));
  // A published official daily bar always wins over a provisional snapshot.
  if (quote?.date === today && !byDate.has(today)) {
    const live = {time:today, open:quote.open, high:quote.high, low:quote.low, close:quote.last,
      volume:quote.volumeUnits == null ? null : quote.volumeUnits * 1000, official:false};
    if (validBar(live)) byDate.set(today, live);
  }
  return [...byDate.values()].sort((a,b) => a.time.localeCompare(b.time));
}
export function aggregateBars(bars, period) {
  if (period === 'D') return bars;
  const groups = new Map();
  for (const bar of bars) {
    let key = bar.time.slice(0,7);
    if (period === 'W') {
      const date = new Date(bar.time+'T00:00:00Z');
      date.setUTCDate(date.getUTCDate() - (date.getUTCDay()+6)%7);
      key = date.toISOString().slice(0,10);
    }
    const existing = groups.get(key);
    if (!existing) groups.set(key, {...bar,time:period==='W'?key:key+'-01'});
    else {
      existing.high = Math.max(existing.high,bar.high); existing.low = Math.min(existing.low,bar.low);
      existing.close = bar.close; existing.volume = existing.volume == null || bar.volume == null ? null : existing.volume+bar.volume;
      existing.official = existing.official && bar.official;
    }
  }
  return [...groups.values()];
}
export function quoteSymbols(watchlist, current) {
  if (watchlist.length > MAX_WATCHLIST) throw new Error('自選最多 20 檔');
  const codes = [...new Set([...watchlist,current])];
  if (codes.some(code => !validCode(code))) throw new Error('請輸入 4～6 位數的上市證券代碼');
  return codes;
}
export function validateSettings(raw) {
  if (!raw || raw.version !== 1 || !Array.isArray(raw.watchlist) || raw.watchlist.length > MAX_WATCHLIST) throw new Error('JSON 格式不符，或自選超過 20 檔');
  const watchlist = [...new Set(raw.watchlist)];
  if (watchlist.some(code => !validCode(code)) || !validCode(raw.current)) throw new Error('JSON 含無效商品代碼');
  const drawings = validateDrawings(raw.drawings);
  return {version:1, watchlist, current:raw.current, period:['D','W','M'].includes(raw.period)?raw.period:'D', drawings};
}
