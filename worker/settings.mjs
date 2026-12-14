import {validateSettings} from '../web/core.mjs';
function shared(raw){const value=validateSettings({...raw,current:raw?.watchlist?.[0]||'2330',period:'D'});return {version:1,watchlist:value.watchlist,drawings:value.drawings};}
const decode=value=>new TextDecoder().decode(Uint8Array.from(atob(value.replace(/\s/g,'')),c=>c.charCodeAt(0)));
const encode=value=>{const bytes=new TextEncoder().encode(value);let result='';for(const byte of bytes)result+=String.fromCharCode(byte);return btoa(result);};
export async function settingsRequest(request,env,respond){
  const repo=env.GITHUB_REPOSITORY||'',branch=env.GITHUB_BRANCH||'main',path=env.SETTINGS_PATH||'state/settings.json';
  if(!/^[\w.-]+\/[\w.-]+$/.test(repo)||!env.GITHUB_TOKEN||!env.SYNC_KEY)return respond({error:'GitHub sync is not configured'},503);
  if(!/^[\w./-]+\.json$/.test(path)||path.split('/').some(p=>p==='..'||!p))return respond({error:'Invalid server settings path'},503);
  if(!['GET','PUT'].includes(request.method))return respond({error:'Method not allowed'},405);
  if(request.method==='PUT'){
    const supplied=request.headers.get('Authorization')||'';
    // Compare hashes with fixed-length work; never return secrets to clients.
    const hash=async s=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)));
    const [a,b]=await Promise.all([hash(supplied),hash('Bearer '+env.SYNC_KEY)]);let difference=0;for(let i=0;i<a.length;i++)difference|=a[i]^b[i];
    if(difference)return respond({error:'同步密碼不正確'},401);
  }
  const url=`https://api.github.com/repos/${repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}`;
  const headers={'Accept':'application/vnd.github+json','Authorization':'Bearer '+env.GITHUB_TOKEN,'X-GitHub-Api-Version':'2022-11-28','User-Agent':'TradingView-Lite'};
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),12000);
  try{
    if(request.method==='GET'){
      const response=await fetch(url+'?ref='+encodeURIComponent(branch),{headers,signal:controller.signal,redirect:'error',cache:'no-store'});
      if(response.status===404)return respond({sha:null,settings:null},200);
      if(!response.ok)return respond({error:'GitHub 讀取失敗',status:response.status},502);
      const file=await response.json();
      if(file.type!=='file'||file.encoding!=='base64'||file.size>500000)return respond({error:'GitHub JSON 格式或大小無效'},502);
      return respond({sha:file.sha,settings:shared(JSON.parse(decode(file.content)))},200);
    }
    if(Number(request.headers.get('Content-Length'))>500000)return respond({error:'JSON 過大'},413);
    const reader=request.body?.getReader();if(!reader)return respond({error:'JSON 無效'},400);
    let size=0,parts=[];while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>500000){await reader.cancel();return respond({error:'JSON 過大'},413);}parts.push(value);}
    const bytes=new Uint8Array(size);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length;}
    let input,settings;try{input=JSON.parse(new TextDecoder().decode(bytes));settings=shared(input.settings);if(input.sha!==null&&!/^[0-9a-f]{40,64}$/.test(input.sha||''))throw new Error('sha');}catch{return respond({error:'設定 JSON 無效'},400);}
    const text=JSON.stringify(settings,null,2)+'\n';
    if(new TextEncoder().encode(text).length>500000)return respond({error:'設定與繪圖 JSON 超過 500 KB，請先刪減或匯出備份'},413);
    const payload={message:'Save watchlist and chart drawings [skip ci]',branch,content:encode(text),...(input.sha?{sha:input.sha}:{})};
    const response=await fetch(url,{method:'PUT',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:controller.signal,redirect:'error'});
    if(response.status===409||response.status===422)return respond({error:'雲端版本已變動，請先載入或確認以本機取代'},409);
    if(!response.ok)return respond({error:'GitHub 寫入失敗',status:response.status},502);
    const saved=await response.json();return respond({sha:saved.content.sha},200);
  }catch{return respond({error:'GitHub 同步暫時失敗，保留本機資料'},502);}finally{clearTimeout(timeout);}
}
