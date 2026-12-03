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
