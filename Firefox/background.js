'use strict';
if (typeof importScripts === 'function' && typeof WORD === 'undefined') importScripts('prompts.js');
const api = globalThis.browser || globalThis.chrome;
const DEFAULT_MODEL = 'gemini-4-hydrogen';
const menus = api.contextMenus;
api.runtime.onInstalled.addListener(async ()=>{
  try { await menus.removeAll();
    menus.create({id:'aramaic-word',title:'פירוש המילות',contexts:['selection']});
    menus.create({id:'aramaic-sentence',title:'פירוש המשפט',contexts:['selection']});
  } catch(e) { console.error('Menu initialization',e); }
});
api.action.onClicked.addListener(()=>api.runtime.openOptionsPage());
menus.onClicked.addListener(async (info,tab)=>{
  if (!['aramaic-word','aramaic-sentence'].includes(info.menuItemId) || !tab?.id) return;
  const frameId=info.frameId ?? 0;
  const payload={type:'aramaic-open',mode:info.menuItemId.endsWith('word')?'word':'sentence',text:info.selectionText||''};
  try {
    await api.scripting.executeScript({target:{tabId:tab.id,frameIds:[frameId]},files:['content.js']});
    await api.tabs.sendMessage(tab.id,payload,{frameId});
  } catch(e) {
    try { await api.storage.local.set({lastFallback:{...payload,reason:'לא ניתן להציג חלונית בדף זה.',time:Date.now()}}); await api.tabs.create({url:api.runtime.getURL('options.html?fallback=1')}); } catch (_) {}
  }
});
function validate(data,schema) {
  if(schema.type==='string') return typeof data==='string' && (!schema.enum || schema.enum.includes(data));
  if(schema.type==='array') return Array.isArray(data) && data.every(v=>validate(v,schema.items));
  if(schema.type==='object') return data!==null && typeof data==='object' && !Array.isArray(data) && schema.required.every(k=>Object.hasOwn(data,k)&&validate(data[k],schema.properties[k]));
  return false;
}

// Persistent per-entry cache; only hashes of surrounding text are retained.
const CACHE_PREFIX='aramaicCache:v1:';
const normalizeCacheText=s=>String(s||'').normalize('NFC').trim().replace(/\s+/gu,' ');
async function cacheId(mode,text,context,scope='context'){
 const bytes=new TextEncoder().encode(JSON.stringify([mode,normalizeCacheText(text),scope,scope==='word'?'':normalizeCacheText(context)]));
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
 return CACHE_PREFIX+hash;
}
const cacheSchema=mode=>mode==='word'?WORD_SCHEMA:SENTENCE_SCHEMA;
const singleWord=(mode,text)=>mode==='word'&&normalizeCacheText(text).split(' ').length===1;
function goodAnswer(mode,data){return mode==='word'?data.words.length>0&&data.words.every(w=>w.certainty==='high'&&(w.contextual.trim()||w.literal.trim())):data.certainty==='high'&&!!(data.translation.trim()||data.literal.trim());}
function validEntry(e){return !!e&&['word','sentence'].includes(e.mode)&&typeof e.text==='string'&&e.text.length>0&&e.text.length<=6000&&['context','word'].includes(e.scope)&&(e.scope!=='word'||singleWord(e.mode,e.text))&&typeof e.model==='string'&&e.model.length<=200&&Number.isFinite(e.savedAt)&&validate(e.data,cacheSchema(e.mode));}
async function cacheRead(id,mode,text,scope){const e=(await api.storage.local.get(id))[id];return validEntry(e)&&e.mode===mode&&normalizeCacheText(e.text)===normalizeCacheText(text)&&e.scope===scope?e:null;}
async function saveEntry(id,e){await api.storage.local.set({[id]:e});}
async function approveWord(msg){const text=normalizeCacheText(msg.text);if(!text||text.length>6000||!singleWord(msg.mode,text)||!validate(msg.data,WORD_SCHEMA)||msg.data.words.length!==1||!(msg.data.words[0].contextual.trim()||msg.data.words[0].literal.trim()))throw Error('אפשר לשמור במילון הכללי רק פירוש של מילה אחת.');const id=await cacheId('word',text,'','word');await saveEntry(id,{mode:'word',text,scope:'word',data:msg.data,model:String(msg.model||'').slice(0,200),savedAt:Date.now()});return {saved:true};}
const isCacheKey=k=>/^aramaicCache:v1:[a-f0-9]{64}$/.test(k);
async function cacheEntries(){const all=await api.storage.local.get(null);return Object.fromEntries(Object.entries(all).filter(([k,v])=>isCacheKey(k)&&validEntry(v)));}
async function cacheManage(msg){
 if(msg.type==='aramaic-cache-count'){const entries=await cacheEntries();return {count:Object.keys(entries).length,approved:Object.values(entries).filter(e=>e.scope==='word').length};}
 if(msg.type==='aramaic-cache-export')return {backup:{format:'aramaic-dictionary',version:1,entries:await cacheEntries()}};
 if(msg.type==='aramaic-cache-clear'){const all=await api.storage.local.get(null);const keys=Object.keys(all).filter(isCacheKey);await api.storage.local.remove(keys);return {count:keys.length};}
 if(msg.type==='aramaic-cache-import'){
  const b=msg.backup;if(!b||b.format!=='aramaic-dictionary'||b.version!==1||!b.entries||typeof b.entries!=='object'||Array.isArray(b.entries))throw Error('קובץ מילון לא תקין.');
  const pairs=Object.entries(b.entries);if(pairs.length>20000)throw Error('הקובץ גדול מדי.');
  const existing=await cacheEntries();const add={};let skipped=0;
  for(const [k,v] of pairs){if(!isCacheKey(k)||!validEntry(v))throw Error('קובץ המילון מכיל רשומה לא תקינה.');if(v.scope==='word'&&k!==await cacheId(v.mode,v.text,'','word'))throw Error('מזהה מילה לא תקין.');if(Object.hasOwn(existing,k)){skipped++;continue;}add[k]={mode:v.mode,text:v.text,scope:v.scope,data:v.data,model:v.model,savedAt:v.savedAt};}
  await api.storage.local.set(add);return {count:Object.keys(add).length,skipped};
 }
}

async function explain(msg) {
  const mode=msg.mode;
  if(!['word','sentence'].includes(mode)) throw Error('מצב לא תקין');
  const text=String(msg.text||'').trim();
  if(!text || text.length>6000 || (mode==='word' && text.split(/\s+/).length>30)) throw Error('יש לסמן טקסט קצר יותר (עד 30 מילים במצב מילון, עד 6,000 תווים).');
  const {key,model=DEFAULT_MODEL,contextEnabled=true,fallbackModel='gemini-3.5-flash-lite'}=await api.storage.local.get(['key','model','contextEnabled','fallbackModel']);
  const context=contextEnabled?String(msg.context||'').slice(0,1800):'';
  const exactId=await cacheId(mode,text,context);
  const generalId=singleWord(mode,text)?await cacheId(mode,text,'','word'):null;
  if(!msg.refresh){
    try{const exact=await cacheRead(exactId,mode,text,'context');const hit=exact||(generalId?await cacheRead(generalId,mode,text,'word'):null);if(hit)return {data:hit.data,model:hit.model,attempts:0,elapsedMs:0,cached:true,cacheScope:hit.scope};}catch(e){console.warn('Cache read failed',e);}
  }
  if(!key) throw Error('לא הוגדר מפתח API. לחצו על הגדרות והוסיפו מפתח Gemini.');
  if(!/^[a-zA-Z0-9._-]+$/.test(model)) throw Error('שם מודל לא תקין');
  const schema=mode==='word'?WORD_SCHEMA:SENTENCE_SCHEMA;
  const prompt=mode==='word'?WORD:SENTENCE;
  const body={systemInstruction:{parts:[{text:prompt}]},contents:[{role:'user',parts:[{text:JSON.stringify({selected_text:text,context})}]}],generationConfig:{responseMimeType:'application/json',responseJsonSchema:schema,maxOutputTokens:8192}};
  if(fallbackModel && !/^[a-zA-Z0-9._-]+$/.test(fallbackModel)) throw Error('שם מודל חלופי לא תקין');
  const timeoutMs=normalizeTimeout((await api.storage.local.get(['timeoutSeconds'])).timeoutSeconds)*1000;
  const plan=[model,fallbackModel && fallbackModel!==model?fallbackModel:model];
  const started=Date.now();let last, firstError;
  for(let i=0;i<plan.length;i++){
    const used=plan[i];
    try {
      const result=await googleRequest(key,used,body,timeoutMs);
      const candidate=result.candidates?.[0];
      if(!candidate || (candidate.finishReason && candidate.finishReason!=='STOP')) throw Error('לא התקבלה תשובה מלאה. סיבת סיום: '+(candidate?.finishReason||result.promptFeedback?.blockReason||'לא ידועה'));
      const raw=(candidate.content?.parts||[]).filter(p=>!p.thought).map(p=>p.text||'').join('');
      let parsed; try{parsed=JSON.parse(raw);}catch{throw Error('המודל לא החזיר JSON תקין.');}
      if(!validate(parsed,schema)) throw Error('תשובת המודל אינה תואמת למבנה הנדרש.');
      let cacheSaved=false,cacheWarning=false;
      if(goodAnswer(mode,parsed)){try{await saveEntry(exactId,{mode,text:normalizeCacheText(text),scope:'context',data:parsed,model:used,savedAt:Date.now()});cacheSaved=true;}catch(e){cacheWarning=true;console.warn('Cache write failed',e);}}
      else if(msg.refresh){try{await api.storage.local.remove(exactId);}catch(e){console.warn('Cache invalidate failed',e);}}
      return {data:parsed,model:used,attempts:i+1,elapsedMs:Date.now()-started,cacheSaved,cacheWarning};
    }catch(e){last=e;
      const transient=e.isTimeout || [500,502,503,504].includes(e.httpStatus);
      if(!transient || i===plan.length-1) {
        if(i>0) throw Error('ניסיון ראשון נכשל: '+firstError+'\nניסיון שני נכשל: '+e.message);
        throw e;
      }
      firstError=e.message;
      await new Promise(resolve=>setTimeout(resolve,1000));
    }
  }
  throw last;
}
function normalizeTimeout(value){const n=Number(value);return Number.isFinite(n)&&n>=15&&n<=120?Math.round(n):60;}
async function googleRequest(key,model,body,timeoutMs=25000){
  const result=await transport(key,model,body,timeoutMs);
  if(!result.ok){const err=Error(result.error);err.httpStatus=result.httpStatus;err.isTimeout=result.isTimeout;throw err;}
  return result.data;
}

async function listModels(){
 const {key}=await api.storage.local.get(['key']);if(!key)throw Error('יש לשמור מפתח API תחילה.');
 const result=await googleRequest(key,null,null);
 return (result.models||[]).filter(m=>m.supportedGenerationMethods?.includes('generateContent')).map(m=>String(m.name).replace(/^models\//,''));
}
api.runtime.onMessage.addListener((msg,sender,sendResponse)=>{
  if(sender.id!==api.runtime.id) return;
  if(msg?.type==='aramaic-settings'){api.runtime.openOptionsPage();sendResponse({ok:true});return;}
  if(msg?.type==='aramaic-models'){listModels().then(models=>sendResponse({ok:true,models}),e=>sendResponse({ok:false,error:e.message}));return true;}
  if(msg?.type==='aramaic-cache-approve'){approveWord(msg).then(r=>sendResponse({ok:true,...r}),e=>sendResponse({ok:false,error:e.message}));return true;}
  if(['aramaic-cache-count','aramaic-cache-export','aramaic-cache-clear','aramaic-cache-import'].includes(msg?.type)){cacheManage(msg).then(r=>sendResponse({ok:true,...r}),e=>sendResponse({ok:false,error:e.message}));return true;}
  if(msg?.type!=='aramaic-explain')return;
  explain(msg).then(result=>sendResponse({ok:true,...result}),e=>sendResponse({ok:false,error:e.message||'שגיאה'}));return true;
});

async function requestGoogle(key,model,body,timeoutMs){
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),timeoutMs);
  const root='https://generativelanguage.googleapis.com/v1beta/models';
  try{
    const resp=await fetch(root+(model?'/'+encodeURIComponent(model)+':generateContent':''),{method:model?'POST':'GET',headers:{'Content-Type':'application/json','x-goog-api-key':key},...(model?{body:JSON.stringify(body)}:{}),signal:controller.signal});
    if(!resp.ok){
      const code=resp.status;let details;try{details=(await resp.json()).error;}catch(e){if(e.name==='AbortError')throw e;}
      const message=String(details?.message||'').split(key).join('[REDACTED]').replace(/AIza[\w-]+/g,'[REDACTED]').slice(0,600);
      const label=({400:'בקשה לא תקינה',401:'מפתח API לא תקין',403:'אין הרשאה למודל או למפתח',404:'המודל לא נמצא',429:'חריגה ממכסה או מגבלת קצב',503:'השירות אינו זמין כרגע'})[code]||'שגיאת שירות';
      return {ok:false,httpStatus:code,error:`${label} (HTTP ${code}, ${model||'models.list'})${details?.status?' — '+String(details.status):''}${message?'\n'+message:''}`};
    }
    return {ok:true,data:await resp.json()};
  }catch(e){if(e.name==='AbortError')return {ok:false,isTimeout:true,error:'תם הזמן שהוקצב לבקשה ('+(timeoutMs/1000)+' שניות): '+(model||'models.list')};return {ok:false,error:'תקלה בתקשורת או בתשובת Google. בדקו חיבור אינטרנט והרשאות.'};}finally{clearTimeout(timer);}
}

const transport=requestGoogle;
