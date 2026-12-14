const dateOK = value => typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value+'T00:00:00Z')) && new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
export function validateDrawings(raw) {
  if(raw==null)return [];
  if(!Array.isArray(raw)||raw.length>1000)throw new Error('繪圖最多 1000 個');
  const ids=new Set();
  return raw.map(item=>{
    if(!item||!/^\d{4,6}$/.test(item.code)||!['horizontal','trend','channel','rectangle'].includes(item.type))throw new Error('繪圖商品或類型無效');
    const id=typeof item.id==='string'?item.id.slice(0,80):'';
    if(!id||ids.has(id))throw new Error('繪圖識別碼無效或重複');ids.add(id);
    const color=/^#[0-9a-f]{6}$/i.test(item.color||'')?item.color:'#e7b65a';
    if(item.type==='horizontal'){
      if(!Number.isFinite(item.price)||item.price<=0)throw new Error('水平線價格無效');
      return {id,code:item.code,type:item.type,color,price:item.price};
    }
    const count=item.type==='channel'?3:2;
    if(!Array.isArray(item.points)||item.points.length!==count||item.points.some(p=>!p||!dateOK(p.time)||!Number.isFinite(p.price)||p.price<=0))throw new Error('繪圖座標無效');
    if(item.type==='channel'&&item.points[0].time===item.points[1].time)throw new Error('通道前兩點需在不同日期');
    return {id,code:item.code,type:item.type,color,points:item.points.map(p=>({time:p.time,price:p.price}))};
  });
}
// Geometry is based on chart coordinates, matching its trading-day spacing.
export function channelGeometry(a,b,c) {
  if(Math.abs(b.x-a.x)<.01)return null;
  const slope=(b.y-a.y)/(b.x-a.x),offset=c.y-(a.y+slope*(c.x-a.x));
  return {a,b,parallelA:{x:a.x,y:a.y+offset},parallelB:{x:b.x,y:b.y+offset}};
}
export function rightRay(a,b,right) {
  if(Math.abs(b.x-a.x)<.01)return {a,b};
  const left=a.x<=b.x?a:b,other=a.x<=b.x?b:a;
  return {a:left,b:{x:right,y:left.y+(other.y-left.y)/(other.x-left.x)*(right-left.x)}};
}
// Shift every anchor by the same integer number of candle slots and price delta.
export function translateDrawing(item,grid,steps,priceDelta,key=time=>time) {
  const next=structuredClone(item);
  if(item.type==='horizontal'){next.price+=priceDelta;return next.price>0?next:null;}
  const indices=item.points.map(p=>grid.findIndex(time=>key(time)===key(p.time)));
  if(indices.some(i=>i<0))return null;
  const shift=Math.max(-Math.min(...indices),Math.min(Math.round(steps),grid.length-1-Math.max(...indices)));
  next.points=item.points.map((p,i)=>({time:shift===0?p.time:grid[indices[i]+shift],price:p.price+priceDelta}));
  if(item.type==='channel'&&next.points[0].time===next.points[1].time)return null;
  return next.points.every(p=>p.price>0)?next:null;
}
