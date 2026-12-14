import {validateSettings} from './core.mjs';
const $=id=>document.getElementById(id);
const shared=state=>({version:1,watchlist:state.watchlist,drawings:state.drawings});
export function createSync({getState,applyRemote,toast,isEditing=()=>false}){
  const config=window.TRADINGVIEW_LITE_CONFIG||{};
  const endpoint=config.settingsEndpoint?.trim()||(config.quoteEndpoint?new URL('/settings',config.quoteEndpoint).href:null);
  let sha=null,known=false,busy=false,conflict=false,key='',timer,disposed=false,retryDelay=3000;
  let dirty=localStorage.getItem('tradingview-lite-pending')==='1',last=JSON.stringify(shared(getState()));
  const status=text=>$('sync-status').textContent=text;
  const mark=value=>{dirty=value;try{localStorage.setItem('tradingview-lite-pending',value?'1':'0');}catch{}};
  async function request(method='GET',body){const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),16000);try{const response=await fetch(endpoint,{method,cache:'no-store',credentials:'omit',headers:method==='PUT'?{'Content-Type':'application/json',Authorization:'Bearer '+key}:{},...(body?{body:JSON.stringify(body)}:{}),signal:controller.signal});const data=await response.json();if(!response.ok){const error=new Error(data.error||`HTTP ${response.status}`);error.status=response.status;throw error;}return data;}finally{clearTimeout(timeout);}}
  function validate(raw){const state=validateSettings({...raw,current:getState().current,period:getState().period});return shared(state);}
  async function pull(force=false){
    if(!endpoint||busy||disposed||document.hidden||isEditing())return;
    if(force&&dirty&&!confirm('載入雲端將取代本機尚未同步的自選與繪圖。可先匯出 JSON 備份。繼續？'))return;
    busy=true;status('正在讀取共用 JSON…');
    const before=JSON.stringify(shared(getState()));
    try{const remote=await request();known=true;
      if(isEditing()||JSON.stringify(shared(getState()))!==before){status('本機編輯中，稍後同步');return;}
      if(remote.settings){const value=validate(remote.settings);
        if(dirty&&!force){if(sha!==remote.sha){conflict=true;status('本機有未同步變更，請載入雲端或儲存本機版本');return;}}
        else if(remote.sha!==sha||force){applyRemote(value);last=JSON.stringify(shared(getState()));mark(false);conflict=false;}
      }else if(!dirty){mark(true);}
      sha=remote.sha;status(dirty?'本機變更待同步'+(key?'':' · 請設定同步密碼'):'共用 JSON 已載入 · 每 30 秒檢查');
    }catch(error){status('同步讀取失敗：'+error.message);}finally{busy=false;if(dirty&&key&&!conflict)schedule();}
  }
  function schedule(){clearTimeout(timer);if(endpoint&&key&&!conflict)timer=setTimeout(()=>{if(dirty)push();},retryDelay);}
  async function push(explicit=false){
    if(!endpoint){toast('請先在 web/config.js 設定同步服務網址');return;}
    if(!key){$('sync-dialog').showModal();return;}
    if(busy||disposed){if(!disposed)schedule();return;}
    busy=true;status('正在儲存共用 JSON…');
    try{
      if(!known||conflict){const remote=await request();
        if(remote.settings&&(!explicit||!confirm('以本機自選與繪圖取代目前雲端版本？其他裝置將載入這個版本。'))){conflict=true;status('版本衝突：保留本機，請先載入雲端或手動儲存');return;}
        sha=remote.sha;known=true;conflict=false;
      }
      const settings=validate(shared(getState())),sent=JSON.stringify(settings);
      const response=await request('PUT',{sha,settings});sha=response.sha;retryDelay=3000;
      mark(JSON.stringify(shared(getState()))!==sent);status(dirty?'已儲存，還有新變更待同步':'已儲存 GitHub JSON · 其他裝置將重新載入');
    }catch(error){retryDelay=Math.min(60000,retryDelay*2);if(error.status===409){conflict=true;status('版本衝突：保留本機，請先載入雲端或手動儲存');}else{status('同步失敗：'+error.message);if(error.status===401)key='';}}
    finally{busy=false;if(dirty&&key&&!conflict)schedule();}
  }
  $('sync-connect').addEventListener('click',()=>{if(!endpoint){toast('請先在 web/config.js 設定同步服務網址');return;}$('sync-dialog').showModal();});
  $('sync-dialog').addEventListener('close',()=>{if($('sync-dialog').returnValue==='connect'){key=$('sync-password').value;$('sync-password').value='';if(key)push(true);}else $('sync-password').value='';});
  $('sync-load').addEventListener('click',()=>{if(!endpoint)toast('同步服務尚未設定');else pull(true);});
  $('sync-publish').addEventListener('click',()=>push(true));
  const interval=setInterval(()=>{if(!dirty&&!busy)pull();},30000);
  if(endpoint)pull();else status('僅本機保存 · 設定同步服務後可跨裝置載入');
  return {changed(){const next=JSON.stringify(shared(getState()));if(next===last)return;last=next;mark(true);status(endpoint?'本機已保存 · 等待同步'+(key?'':'密碼'):'本機已保存 · 尚未設定同步服務');schedule();},dispose(){disposed=true;clearTimeout(timer);clearInterval(interval);}};
}
