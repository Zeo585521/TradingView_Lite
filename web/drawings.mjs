import {periodStart} from './core.mjs';
import {channelGeometry,rightRay,translateDrawing,validateDrawings} from './drawing-model.mjs';
const NS='http://www.w3.org/2000/svg';
export function createDrawingTools({chart,series,host,toolbar,getState,getDaily,onChange,toast}) {
  const svg=document.createElementNS(NS,'svg');svg.id='drawing-layer';svg.setAttribute('aria-label','商品繪圖');host.append(svg);
  const hint=document.getElementById('draw-hint');
  let tool='select',pending=[],hover=null,selected=null,drag=null,frame=0,lastSignature='',disposed=false,clipboard=null;
  host.tabIndex=0;
  const buttons=toolbar.querySelectorAll('[data-tool]');
  const pointCount={horizontal:1,trend:2,channel:3,rectangle:2};
  const node=(type,attrs,parent=svg)=>{const n=document.createElementNS(NS,type);for(const [k,v]of Object.entries(attrs))n.setAttribute(k,v);parent.append(n);return n;};
  function mode(next){tool=next;pending=[];hover=null;drag=null;buttons.forEach(b=>b.classList.toggle('active',b.dataset.tool===tool));svg.style.pointerEvents=tool==='select'?'none':'auto';svg.style.touchAction=tool==='select'?'auto':'none';chart.applyOptions({handleScroll:tool==='select',handleScale:tool==='select'});lastSignature='';paint();}
  function xy(point){const x=chart.timeScale().timeToCoordinate(periodStart(point.time,getState().period));const y=series.priceToCoordinate(point.price);return x==null||y==null?null:{x,y};}
  function anchor(event){const rect=svg.getBoundingClientRect(),x=event.clientX-rect.left,y=event.clientY-rect.top;
    if(x<0||x>chart.timeScale().width()||y<0||y>chart.panes()[0].getHeight())return null;
    const time=chart.timeScale().coordinateToTime(x),price=series.coordinateToPrice(y);
    if(time==null||price==null||price<=0)return null;
    const iso=typeof time==='string'?time:`${time.year}-${String(time.month).padStart(2,'0')}-${String(time.day).padStart(2,'0')}`;
    // coordinateToTime snaps X to an existing candle. Y remains entirely free.
    const source=getDaily().find(bar=>periodStart(bar.time,getState().period)===iso);
    return source?{time:source.time,price}:null;
  }
  function cursor(event){const rect=svg.getBoundingClientRect();return {logical:chart.timeScale().coordinateToLogical(event.clientX-rect.left),price:series.coordinateToPrice(event.clientY-rect.top)};}
  function grid(){return series.data().map(bar=>{const source=getDaily().find(p=>periodStart(p.time,getState().period)===bar.time);return source?.time;}).filter(Boolean);}
  function beginDrag(item,event,index=null){
    if(tool!=='select'||event.button!==0)return;
    event.preventDefault();event.stopPropagation();host.focus({preventScroll:true});selected=item.id;
    drag={id:item.id,index,before:structuredClone(item),start:cursor(event),grid:grid()};
    svg.setPointerCapture(event.pointerId);svg.style.touchAction='none';lastSignature='';paint();
  }
  function shape(item,preview=false){
    const g=node('g',{'data-drawing':item.id||'preview','data-type':item.type,stroke:item.color||toolbar.querySelector('#draw-color').value,'stroke-width':selected===item.id?2.5:1.7,fill:'none'});
    if(!preview){g.style.pointerEvents=tool==='select'?'stroke':'none';g.style.cursor='move';g.addEventListener('pointerdown',e=>beginDrag(item,e));}
    const line=(a,b)=>node('line',{x1:a.x,y1:a.y,x2:b.x,y2:b.y},g);
    const ray=(a,b)=>{const r=rightRay(a,b,chart.timeScale().width());line(r.a,r.b);return r;};
    let points=[];
    if(item.type==='horizontal'){const y=series.priceToCoordinate(item.price);if(y==null)return;line({x:0,y},{x:chart.timeScale().width(),y});node('text',{x:8,y:y-6,fill:item.color||'#e7b65a',stroke:'none','font-size':12},g).textContent=item.price.toFixed(2);points=[{x:Math.max(12,chart.timeScale().width()/2),y}];}
    else {points=item.points.map(xy);if(points.some(p=>!p))return;
      if(item.type==='rectangle'&&points.length>=2){const [a,b]=points;node('rect',{x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.abs(a.x-b.x),height:Math.abs(a.y-b.y),fill:item.color||'#e7b65a','fill-opacity':.08},g);}
      else if(item.type==='channel'&&points.length===3){const geo=channelGeometry(...points);
        if(geo){const first=rightRay(geo.a,geo.b,chart.timeScale().width()),second=rightRay(geo.parallelA,geo.parallelB,chart.timeScale().width());
          node('polygon',{points:[first.a,first.b,second.b,second.a].map(p=>`${p.x},${p.y}`).join(' '),fill:item.color||'#e7b65a','fill-opacity':.07,stroke:'none'},g);
          line(first.a,first.b);line(second.a,second.b);
        }else {line(points[0],points[1]);node('text',{x:Math.max(4,Math.min(points[0].x+8,chart.timeScale().width()-210)),y:Math.max(16,points[0].y-10),fill:item.color||'#e7b65a',stroke:'none','font-size':11},g).textContent='通道端點同根 K · 請切換較短週期';}
      }else if(points.length>=2)ray(points[0],points[1]);
    }
    if(selected===item.id&&!preview)points.forEach((p,index)=>{const handle=node('circle',{cx:p.x,cy:p.y,r:6,fill:'#11151b','stroke-width':2,'data-handle':index},g);handle.style.pointerEvents='all';handle.style.cursor='move';handle.addEventListener('pointerdown',e=>beginDrag(item,e,index));});
  }
  function paint(){
    svg.replaceChildren();const state=getState();
    svg.setAttribute('width',host.clientWidth);svg.setAttribute('height',chart.panes()[0].getHeight());
    for(const item of state.drawings.filter(d=>d.code===state.current))shape(item);
    const points=[...pending,...(hover?[hover]:[])];
    if(tool!=='select'&&points.length){if(tool==='horizontal')shape({type:tool,price:points[0].price},true);else shape({type:tool,points:points.slice(0,pointCount[tool])},true);}
    hint.hidden=tool==='select';hint.textContent=tool==='channel'?['點第一點：通道起點','點第二點：決定趨勢方向','點第三點：決定平行線寬度'][pending.length]:tool==='horizontal'?'點一下放置水平線':pending.length?'點第二點完成繪圖':'點第一點開始繪圖';
    document.getElementById('draw-delete').disabled=!state.drawings.some(d=>d.id===selected&&d.code===state.current);
    document.getElementById('drawing-count').textContent=`${state.drawings.filter(d=>d.code===state.current).length} 個繪圖`;
  }
  svg.addEventListener('pointermove',event=>{
    if(drag){const item=getState().drawings.find(d=>d.id===drag.id);if(!item)return;
      if(drag.index==null){const now=cursor(event);if(now.logical==null||now.price==null||drag.start.logical==null||drag.start.price==null)return;
        const next=translateDrawing(drag.before,drag.grid,Math.round(now.logical)-Math.round(drag.start.logical),now.price-drag.start.price,time=>periodStart(time,getState().period));if(next)Object.assign(item,next);
      }else{const p=anchor(event);if(!p)return;if(item.type==='horizontal')item.price=p.price;else item.points[drag.index]=p;}paint();
    }else if(tool!=='select'){const p=anchor(event);if(p){hover=p;paint();}}
  });
  function endDrag(cancel=false){if(!drag)return;const d=drag;drag=null;const list=getState().drawings,item=list.find(x=>x.id===d.id);
    if(!item)return;
    if(cancel||item.type==='channel'&&item.points[0].time===item.points[1].time)Object.assign(item,d.before);else if(JSON.stringify(item)!==JSON.stringify(d.before))onChange();svg.style.touchAction=tool==='select'?'auto':'none';paint();}
  svg.addEventListener('pointerup',event=>{if(drag){endDrag();return;}if(tool==='select')return;const p=anchor(event);if(!p)return;
    if(tool==='channel'&&pending.length===1&&pending[0].time===p.time){toast('第二點請選不同日期');return;}
    pending.push(p);hover=null;if(pending.length===pointCount[tool]){
      const state=getState();if(state.drawings.length>=1000){toast('繪圖最多 1000 個');mode('select');return;}
      const item={id:crypto.randomUUID(),code:state.current,type:tool,color:document.getElementById('draw-color').value};
      if(tool==='horizontal')item.price=p.price;else item.points=pending;
      state.drawings.push(item);selected=item.id;onChange();mode('select');host.focus({preventScroll:true});
    }else paint();
  });
  svg.addEventListener('pointercancel',()=>endDrag(true));
  buttons.forEach(b=>b.addEventListener('click',()=>mode(b.dataset.tool)));
  document.getElementById('draw-delete').addEventListener('click',()=>{const state=getState(),index=state.drawings.findIndex(d=>d.id===selected&&d.code===state.current);if(index>=0){state.drawings.splice(index,1);selected=null;onChange();paint();}});
  document.getElementById('draw-clear').addEventListener('click',()=>{const state=getState();if(!state.drawings.some(d=>d.code===state.current)||!confirm(`刪除 ${state.current} 的所有繪圖？`))return;state.drawings.splice(0,state.drawings.length,...state.drawings.filter(d=>d.code!==state.current));selected=null;onChange();paint();});
  document.getElementById('draw-color').addEventListener('input',event=>{const item=getState().drawings.find(d=>d.id===selected);if(item){item.color=event.target.value;onChange();paint();}});
  function paste(item){
    if(disposed||drag||tool!=='select')return;
    const state=getState();if(state.drawings.length>=1000){toast('繪圖最多 1000 個');return;}
    const p0=series.coordinateToPrice(20),p1=series.coordinateToPrice(32);
    const next=translateDrawing(item,grid(),1,p0!=null&&p1!=null?p1-p0:0,time=>periodStart(time,state.period));
    if(!next){toast('此範圍無法保持繪圖座標，請切回較短週期或補載歷史');return;}
    next.id=crypto.randomUUID();next.code=state.current;state.drawings.push(next);selected=next.id;onChange();paint();host.focus({preventScroll:true});toast('已貼上繪圖 · X 仍對齊 K 棒');
  }
  const editable=target=>target instanceof Element&&Boolean(target.closest('input,textarea,select,[contenteditable=true],dialog'));
  async function shortcuts(event){
    if(editable(event.target)||event.repeat)return;
    if(event.key==='Escape'){endDrag(true);mode('select');return;}
    if(!(event.ctrlKey||event.metaKey)||event.altKey||drag||pending.length||!host.contains(document.activeElement))return;
    const key=event.key.toLowerCase();
    if(key==='c'){
      const item=getState().drawings.find(d=>d.id===selected&&d.code===getState().current);if(!item)return;
      event.preventDefault();clipboard=structuredClone(item);
      try{await navigator.clipboard.writeText(JSON.stringify({tradingViewLiteDrawing:1,drawing:item}));}catch{/* In-page copy remains available without clipboard permission. */}
      toast('已複製繪圖');
    }else if(key==='v'){
      if(!host.contains(document.activeElement)&&!clipboard)return;
      event.preventDefault();let item=clipboard;
      try{const text=await navigator.clipboard.readText();if(text.length>10000)return;const value=JSON.parse(text);if(value.tradingViewLiteDrawing!==1)return;item=validateDrawings([value.drawing])[0];}catch{/* Use this page's copied drawing when clipboard access is unavailable. */}
      if(item)paste(structuredClone(item));
    }
  }
  window.addEventListener('keydown',shortcuts);
  // Includes price-axis scaling, which has no price-range subscription in this chart version.
  function tick(){if(disposed)return;const state=getState(),range=chart.timeScale().getVisibleLogicalRange();const signature=JSON.stringify([state.current,state.period,range,host.clientWidth,host.clientHeight,series.priceToCoordinate(1),series.priceToCoordinate(100),state.drawings]);if(signature!==lastSignature){lastSignature=signature;paint();}frame=requestAnimationFrame(tick);}
  frame=requestAnimationFrame(tick);mode('select');
  return {isEditing:()=>Boolean(drag||pending.length),reset(){endDrag(true);selected=null;mode('select');},dispose(){disposed=true;cancelAnimationFrame(frame);window.removeEventListener('keydown',shortcuts);},repaint:paint};
}
