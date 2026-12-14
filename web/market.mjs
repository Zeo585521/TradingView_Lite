import {taipeiDate} from './core.mjs';
export function parseCalendar(raw,year){
  if(raw?.stat?.toLowerCase()!=='ok'||Number(raw.queryYear)!==year||!Array.isArray(raw.data))throw new Error('開休市日期格式或年度不符');
  const date=raw.fields?.indexOf('日期'),name=raw.fields?.indexOf('名稱');
  if(!(date>=0&&name>=0))throw new Error('開休市欄位不符');
  const closed=new Set();
  for(const row of raw.data){const day=row[date];if(typeof day!=='string'||!day.startsWith(year+'-')||!/^\d{4}-\d{2}-\d{2}$/.test(day))continue;
    if(!/開始交易|最後交易/.test(row[name]||''))closed.add(day);
  }
  return closed;
}
export function marketPhase(now=new Date(),closed=new Set()){
  const date=taipeiDate(now),weekday=new Date(date+'T00:00:00Z').getUTCDay();
  if(weekday===0||weekday===6||closed.has(date))return {key:'post',label:'盤後',reason:closed.has(date)?'交易所公告休市':'週末休市'};
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Taipei',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now).split(':').map(Number);
  const minute=parts[0]*60+parts[1];
  return minute<540?{key:'pre',label:'盤前',reason:'普通交易尚未開盤'}:minute<810?{key:'open',label:'盤中',reason:'普通交易時段'}:{key:'post',label:'盤後',reason:'普通交易已收盤'};
}
export function pricePulse(previous,next,now=new Date(),closed=new Set()){
  if(marketPhase(now,closed).key!=='open'||!previous||!next||next.carried||next.date!==taipeiDate(now)||previous.date!==next.date||next.timestamp<previous.timestamp||!(previous.last>0)||!(next.last>0))return null;
  return next.last>previous.last?'up':next.last<previous.last?'down':null;
}
