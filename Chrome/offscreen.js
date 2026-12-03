 'use strict';
chrome.runtime.onMessage.addListener((msg,sender,sendResponse)=>{
  if(msg?.type!=='aramaic-internal-transport'||sender.id!==chrome.runtime.id||sender.tab)return;
  const worker=new Worker('request-worker.js');let done=false;
  const timer=setTimeout(()=>finish({ok:false,isTimeout:true,error:'תם הזמן שהוקצב לבקשה: '+(msg.model||'models.list')}),msg.timeoutMs+3000);
  function finish(result){if(done)return;done=true;clearTimeout(timer);worker.terminate();sendResponse(result);}
  worker.onmessage=e=>finish(e.data);worker.onerror=()=>finish({ok:false,error:'שגיאת תהליך התקשורת הפנימי'});
  worker.postMessage({key:msg.key,model:msg.model,body:msg.body,timeoutMs:msg.timeoutMs});return true;
});
