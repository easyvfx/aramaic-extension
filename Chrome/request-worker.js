'use strict';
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

self.onmessage=async e=>{const {key,model,body,timeoutMs}=e.data;self.postMessage(await requestGoogle(key,model,body,timeoutMs));};
