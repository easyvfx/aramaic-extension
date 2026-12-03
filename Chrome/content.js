'use strict';
// Shared renderer, embedded in content.js for the isolated page popup.
function renderAnswer(container,mode,data){
  const doc=container.ownerDocument;
  const add=(parent,tag,text,cls)=>{const el=doc.createElement(tag);if(cls)el.className=cls;el.textContent=text;parent.append(el);return el;};
  const clean=v=>String(v||'').trim();
  const norm=v=>clean(v).normalize('NFC').replace(/[\u0591-\u05bd\u05bf-\u05c7\s.,;:!?־–—-]/g,'');
  const different=(a,b)=>clean(a)&&norm(a)!==norm(b);
  const line=(p,label,value)=>{if(!clean(value))return;const r=add(p,'div','','line');add(r,'b',label+' — ');add(r,'span',value);};
  const details=(p,label)=>{const d=add(p,'details','','extra');add(d,'summary',label);return add(d,'div','','extra-body');};
  const confidence={high:'גבוהה',medium:'בינונית',low:'נמוכה'};
  container.replaceChildren();
  if(mode==='word'){
    for(const w of data.words){
      const item=add(container,'section','','entry');
      add(item,'h3',w.lemma && norm(w.lemma)===norm(w.original)?w.lemma:w.original);
      const meaning=clean(w.contextual)||clean(w.literal)||'לא נמצא פירוש ודאי';
      add(item,'div',meaning,'meaning');
      if(clean(w.root))add(item,'div','שורש: '+w.root,'root');
      if(w.certainty!=='high')add(item,'div',w.certainty==='low'?'הפירוש מסופק':'הפירוש תלוי בהקשר','uncertainty');
      const d=details(item,'פירוט נוסף');
      if(different(w.lemma,w.original))line(d,'צורת מילון',w.lemma);
      line(d,'שפה / ניב',w.language);line(d,'חלק דיבר',w.part_of_speech);line(d,'דקדוק',w.morphology);
      if(different(w.segments,w.original))line(d,'פירוק',w.segments);
      if(different(w.literal,meaning))line(d,'תרגום מילולי',w.literal);
      line(d,'חלופות',w.alternatives.filter(a=>different(a,meaning)&&different(a,w.literal)).join(' • '));
      line(d,'הערה',w.note);line(d,'ודאות משוערת',confidence[w.certainty]);
    }
    if(clean(data.note)){const d=details(container,'הערה כללית');add(d,'div',data.note,'line');}
  }else{
    const meaning=clean(data.translation)||clean(data.literal)||'לא נמצא תרגום ודאי';
    add(container,'div',meaning,'meaning');
    if(different(data.explanation,meaning)&&different(data.explanation,data.literal))add(container,'div',data.explanation,'explanation');
    if(data.certainty!=='high')add(container,'div',data.certainty==='low'?'הפירוש מסופק':'הפירוש תלוי בהקשר','uncertainty');
    const d=details(container,'פירוט המילים והמשפט');
    if(different(data.literal,meaning))line(d,'תרגום מילולי',data.literal);
    if(data.breakdown.length){const t=add(d,'table','','breakdown');for(const b of data.breakdown){const r=add(t,'tr','');add(r,'th',b.original);add(r,'td',b.meaning);}}
    line(d,'תחביר',data.grammar);line(d,'אפשרויות נוספות',data.ambiguities.join(' • '));line(d,'ודאות משוערת',confidence[data.certainty]);
  }
}
function renderDiagnostics(container,r){
  const doc=container.ownerDocument,d=doc.createElement('details'),s=doc.createElement('summary'),p=doc.createElement('div');
  d.className='extra diagnostics';s.textContent='מידע טכני';p.className='extra-body';p.textContent='מודל: '+r.model+' | ניסיונות: '+r.attempts+' | זמן: '+(r.elapsedMs/1000).toFixed(1)+' שניות. פירוש אוטומטי, יש לבדוק במקור במקרה של ספק.';d.append(s,p);container.append(d);
}

function renderCacheActions(container,mode,r,text,refresh){
 const doc=container.ownerDocument,api=globalThis.browser||globalThis.chrome;
 const row=doc.createElement('div');row.className='cache-actions';
 const status=doc.createElement('span');status.className='cache-status';status.setAttribute('role','status');
 status.textContent=r.cached?(r.cacheScope==='word'?'מהמילון האישי':'מהזיכרון המקומי'):(r.cacheSaved?'נשמר מקומית':(r.cacheWarning?'לא נשמר: אחסון לא זמין':''));
 if(status.textContent)row.append(status);
 const btn=(label,fn)=>{const b=doc.createElement('button');b.type='button';b.className='cache-button';b.textContent=label;b.onclick=fn;row.append(b);return b;};
 if(mode==='word'&&String(text).trim().split(/\s+/u).length===1&&r.data.words.length===1&&r.cacheScope!=='word'){
  const save=btn('שמור במילון',async()=>{save.disabled=true;try{const a=await api.runtime.sendMessage({type:'aramaic-cache-approve',mode,text,data:r.data,model:r.model});if(!a?.ok)throw Error(a?.error||'שמירה נכשלה');status.textContent='נשמר לכל ההקשרים';if(!status.parentNode)row.prepend(status);save.remove();}catch(e){status.textContent=e.message;if(!status.parentNode)row.prepend(status);save.disabled=false;}});
  save.title='השתמש בפירוש זה בכל הופעה של המילה, גם בהקשר אחר. אם הפירוש אינו מתאים, לחץ פירוש מחדש.';
 }
 btn('פירוש מחדש',()=>refresh());container.append(row);
}

(()=>{
  'use strict';
  if(globalThis.__aramaicPopupInstalled)return;
  globalThis.__aramaicPopupInstalled=true;
  const api=globalThis.browser||globalThis.chrome;
  let host=null, serial=0, keyHandler=null;
  const close=()=>{serial++;host?.remove();host=null;if(keyHandler)document.removeEventListener('keydown',keyHandler,true);keyHandler=null;};
  api.runtime.onMessage.addListener(msg=>{
    if(msg?.type!=='aramaic-open')return;
    const selection=window.getSelection();
    let rect=null,context='';
    if(selection?.rangeCount && selection.toString().trim()){
      const range=selection.getRangeAt(0);rect=range.getBoundingClientRect();
      const node=range.commonAncestorContainer;const el=node.nodeType===1?node:node.parentElement;
      if(el && !el.closest('input,textarea,[contenteditable="true"]')){
        const block=el.closest('p,li,blockquote,td,article,div')||el;
        const s=block.textContent||'';const i=s.indexOf(msg.text);context=i>=0?s.slice(Math.max(0,i-500),i+msg.text.length+500):'';
      }
    }
    close();
    host=document.createElement('div');host.style.cssText='all:initial!important;position:fixed!important;z-index:2147483647!important;display:block!important;';
    const shadow=host.attachShadow({mode:'closed'});
    const style=document.createElement('style');style.textContent=`.cache-actions{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:8px;font-size:11px;color:#58636d}.cache-actions .cache-button{font:inherit;padding:2px 6px;background:transparent;color:#52616d;border:1px solid #d5dbe0;border-radius:5px;cursor:pointer}.cache-status{font-size:11px;color:#58636d}*{box-sizing:border-box} .panel{direction:rtl;font:15px/1.55 Arial,sans-serif;color:#20242a;background:#fff;border:1px solid #b5bdc7;border-radius:12px;box-shadow:0 8px 36px #0003;width:min(340px,calc(100vw - 24px));max-height:min(560px,calc(100vh - 24px));overflow:auto;padding:12px;text-align:right} header{display:flex;align-items:center;justify-content:space-between;gap:8px} button{font:inherit;color:#263d52;background:#f3f5f7;border:1px solid #ccd2d9;border-radius:6px;padding:5px 9px;cursor:pointer} button.active{background:#263d52;color:white} .original{font-size:19px;font-weight:bold;white-space:pre-wrap;overflow-wrap:anywhere;margin:10px 0} .actions{display:flex;gap:6px;flex-wrap:wrap;margin:5px 0 8px}.line{margin:5px 0;overflow-wrap:anywhere}.entry{border-top:1px solid #e0e4e8;padding:8px 0}.entry:first-child{border-top:none}.meaning{font-size:19px;font-weight:700;color:#174b55;margin:6px 0 12px}h3{font-size:19px;margin:0}.breakdown{width:100%;border-collapse:collapse;margin:10px 0}.breakdown td,.breakdown th{border-bottom:1px solid #e0e4e8;text-align:right;padding:6px}.breakdown th{width:35%}.status{color:#596472}.error{color:#a12323} footer{margin-top:12px;color:#68737f;font-size:11px} .extra{margin:5px 0;font-size:13px;color:#58636d}.extra summary{cursor:pointer;user-select:none;line-height:1.5}.extra-body{padding:5px 8px 3px;overflow-wrap:anywhere}.extra-body .line{margin:3px 0}.root,.uncertainty{font-size:13px;color:#58636d;margin:3px 0}.uncertainty{color:#94591e}.explanation{margin:4px 0 8px;font-size:14px}.diagnostics{font-size:11px;margin-top:8px}.entry h3{margin:0;font-size:19px}.entry .meaning{margin:3px 0 5px}.entry{padding:5px 0}.entry:first-child{border-top:none}.meaning{margin:4px 0 6px;overflow-wrap:anywhere}`;
    const panel=document.createElement('div');panel.className='panel';panel.setAttribute('role','dialog');panel.setAttribute('aria-label','פירוש הטקסט');
    const make=(parent,tag,text,cls)=>{const el=document.createElement(tag);el.textContent=text;if(cls)el.className=cls;parent.append(el);return el;};
    const header=make(panel,'header','');make(header,'b','מפרש ארמית');const x=make(header,'button','✕');x.setAttribute('aria-label','סגור');x.onclick=close;
    const original=make(panel,'div',msg.text,'original');const actions=make(panel,'div','','actions');const word=make(actions,'button','פירוש המילות');const sentence=make(actions,'button','פירוש המשפט');const settings=make(actions,'button','הגדרות');settings.onclick=()=>api.runtime.sendMessage({type:'aramaic-settings'});
    const out=make(panel,'div','','status');out.setAttribute('aria-live','polite');
    shadow.append(style,panel);document.documentElement.append(host);
    const place=()=>{if(!host)return;const w=panel.offsetWidth,h=panel.offsetHeight;const left=Math.max(12,Math.min(innerWidth-w-12,rect&&rect.width?rect.right-w:(innerWidth-w)/2));let top=rect&&(rect.width||rect.height)?rect.bottom+8:Math.max(12,(innerHeight-h)/2);if(top+h>innerHeight-12&&rect&&rect.top-h-8>=12)top=rect.top-h-8;top=Math.max(12,Math.min(top,innerHeight-h-12));host.style.setProperty('left',left+'px','important');host.style.setProperty('top',top+'px','important');};
    async function run(mode,refresh=false){const request=++serial;word.className=mode==='word'?'active':'';sentence.className=mode==='sentence'?'active':'';original.hidden=false;out.className='status';out.textContent='מנתח את הטקסט…';place();try{const r=await api.runtime.sendMessage({type:'aramaic-explain',mode,text:msg.text,context,refresh});if(request!==serial)return;if(!r?.ok)throw Error(r?.error||'לא התקבלה תשובה');out.className='';renderAnswer(out,mode,r.data);original.hidden=mode==='word';renderCacheActions(out,mode,r,msg.text,()=>run(mode,true));renderDiagnostics(out,r);}catch(e){if(request!==serial)return;out.className='error';out.textContent=e.message;}place();}
    out.addEventListener('toggle',place,true);word.onclick=()=>run('word');sentence.onclick=()=>run('sentence');keyHandler=e=>{if(e.key==='Escape')close();};document.addEventListener('keydown',keyHandler,true);run(msg.mode);
  });
})();
