import { createHash, randomInt, randomUUID } from 'node:crypto';
import { z } from 'zod';

const text=z.string().trim().min(1);
const conditions=z.object({
  platform:text.max(80),goal:text.max(200),format:z.enum(['image','video']),
  materials:z.array(text.max(500)).min(1).max(100),conditions:text.max(1000),
}).strict();
const checks={image:{bundle:'下载包与成稿相符'},video:{opening:'开场试拍可用',answer:'答案镜头试拍可用'}};
const arms=['A','B'];
const hash=value=>createHash('sha256').update(value).digest('hex');
const lock=(topic,brief,A,B)=>hash(JSON.stringify([topic,brief,A,B]));

export function prepareBlindReview(pairs, {synthetic=false, flip=()=>randomInt(2)}={}) {
  if (!Array.isArray(pairs) || !pairs.length || pairs.length>100) throw Error('每批需要 1–100 组同题成稿');
  const session=randomUUID(), ids=new Set();
  const reviewer=[],key=[];
  for (const pair of pairs) {
    for (const field of ['id','topic','baseline','candidate']) {
      if (typeof pair?.[field]!=='string' || !pair[field].trim() || pair[field].length>40000) throw Error('每组需有唯一编号、题目及两份成稿');
    }
    if (ids.has(pair.id)) throw Error('稿件组编号重复');
    ids.add(pair.id);
    const id=randomUUID();
    const [A,B]=flip()?['candidate','baseline']:['baseline','candidate'];
    const shared={id,topic:pair.topic};
    if(pair.brief!==undefined){
      const parsed=conditions.safeParse(pair.brief);
      if(!parsed.success)throw Error('请为两稿提供同一份平台、目标、形式、素材版本清单和制作条件');
      shared.brief=parsed.data;
      shared.lock=lock(pair.topic,shared.brief,pair[A],pair[B]);
    }
    reviewer.push({...shared,A:pair[A],B:pair[B]});
    const copies=Object.fromEntries(['baseline','candidate'].map(arm=>[arm,{
      text:pair[arm],sha256:hash(pair[arm]),
    }]));
    key.push({...shared,pairId:pair.id,A,B,copies});
  }
  return {reviewer:{session,synthetic,cases:reviewer},key:{session,synthetic,cases:key}};
}

export function decodeBlindReview(key, report) {
  if (key.session!==report.session || !Array.isArray(report.rows)) throw Error('评审记录与本次分组不匹配');
  const reader=report.readerArm;
  if(reader!==undefined && !arms.includes(reader))throw Error('读者分组无效');
  const entries=new Map(key.cases.map(c=>[c.id,c])),seen=new Set();
  function minutes(value) {
    if (value===null) return null;
    if (typeof value!=='number' || !Number.isFinite(value) || value<0 || value>10080) throw Error('分钟数无效');
    return value;
  }
  const note=value=>text.max(1000).nullable().parse(value);
  const results=report.rows.map(row=>{
    const entry=entries.get(row.id);
    if (!entry || seen.has(row.id)) throw Error('盲评编号无效');
    seen.add(row.id);
    const {pairId,topic,brief}=entry;
    if(brief || row.lock || entry.lock){
      if(!brief || !entry.lock || row.lock!==entry.lock || entry.lock!==lock(topic,brief,entry.copies[entry.A].text,entry.copies[entry.B].text))
        throw Error('评审条件或稿件版本不匹配');
    }
    const versions={baseline:hash(entry.copies.baseline.text),candidate:hash(entry.copies.candidate.text)};
    for(const arm of Object.keys(versions))if(versions[arm]!==entry.copies[arm].sha256)throw Error('稿件版本不匹配');
    const result={pairId,topic,versions,...(brief?{brief,lock:entry.lock}:{})};
    if(reader)return {...result,version:entry[reader],judgment:note(row.judgment)};
    if(![null,'A','B','tie','neither'].includes(row.choice))throw Error('盲评选择无效');
    const times={},inspection={};
    for (const side of arms) {
      const arm=entry[side], data=row[side];
      times[arm]={editMinutes:minutes(data?.editMinutes),shootMinutes:minutes(data?.shootMinutes)};
      if(brief){
        times[arm].reshootMinutes=minutes(data.reshootMinutes);
        inspection[arm]={};
        for(const name of Object.keys(checks[brief.format])){
          const value=data[name];
          if(![null,'pass','fail'].includes(value))throw Error('实物核对状态无效');
          inspection[arm][name]=value;
        }
      }
    }
    if(brief && row.choice==='neither' && !row.reason?.trim())throw Error('请记录两稿都弃用的理由');
    return {...result,choice:entry[row.choice]||row.choice,times,...(brief?{inspection,reason:note(row.reason??null)}:{})};
  });
  return {session:key.session,synthetic:key.synthetic,rows:results};
}

const escapeHtml=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const comment=(name,label)=>`<label>${label}<textarea data-note="${name}" rows="2" maxlength="1000"></textarea></label>`;

function operatorCard(row,i) {
  const {brief}=row;
  const briefText=brief?`<p>${escapeHtml([brief.platform,brief.format==='image'?'图文':'视频',brief.goal,brief.conditions].join(' · '))}</p><details><summary>共用素材</summary><pre>${escapeHtml(brief.materials.join('\n'))}</pre></details>`:'';
  const times=[['editMinutes','改稿'],['shootMinutes','实拍']];
  if(brief)times.push(['reshootMinutes','补拍']);
  const sides=arms.map(arm=>{
    const inspection=Object.entries(checks[brief?.format]||{}).map(([key,label])=>
      `<label class="check">${label}<select data-check="${key}"><option value="">未核对</option><option value="pass">是</option><option value="fail">否</option></select></label>`).join('');
    const timers=times.map(([key,label])=>`<div class="time"><label>${label}分钟<input type="number" data-time="${key}" min="0" max="10080" step="any" inputmode="decimal"></label><button type="button" data-clock aria-label="${arm} 稿${label}计时" aria-pressed="false">开始计时</button></div>`).join('');
    return `<section data-arm="${arm}"><h3>稿件 ${arm}</h3><pre>${escapeHtml(row[arm])}</pre>${inspection}<details><summary>记录用时</summary>${timers}</details></section>`;
  });
  const choices=[['A','A 稿'],['B','B 稿'],['tie','两稿相当'],['neither','都不采用']].map(([value,label])=>`<label><input type="radio" name="choice-${i}" value="${value}"> ${label}</label>`).join('');
  return `<h2>${escapeHtml(row.topic)}</h2>${briefText}<div class="pair">${sides.join('')}</div><fieldset><legend>首稿愿意采用哪一份？</legend>${choices} <button type="button" data-clear>清除选择</button></fieldset>${brief?comment('reason','选择理由（两稿都弃用时必填）'):''}`;
}

// Build separate offline pages. Neither the other arm nor the source brief is
// embedded in a reader's page, even in hidden controls or script data.
export function blindReviewPage(review,readerArm=null) {
  if(readerArm!==null && !arms.includes(readerArm))throw Error('读者分组无效');
  const title=readerArm?'读者反馈':'创作盲评';
  const cards=review.cases.map((row,i)=>{
    const content=readerArm?`<h2>作品 ${i+1}</h2><pre>${escapeHtml(row[readerArm])}</pre>${comment('judgment','看完后，你能做出什么具体判断？没看明白也请直说。')}`:operatorCard(row,i);
    return `<article data-id="${escapeHtml(row.id)}" data-lock="${escapeHtml(row.lock||'')}">${content}</article>`;
  }).join('');
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>
  :root{font:16px/1.55 system-ui,sans-serif;color:#201e22;background:#f5f3ee}body{max-width:${readerArm?680:1060}px;margin:auto;padding:clamp(1rem,4vw,3rem)}h1,h2,h3{line-height:1.23}article{border-top:2px solid #242127;padding:1.4rem 0;overflow-wrap:anywhere}.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1rem;margin-top:1rem}section{background:white;border:1px solid #cbc7c0;padding:1.1rem}h3{margin:0}pre{font:inherit;white-space:pre-wrap;overflow-wrap:anywhere}fieldset{border:0;padding:1rem 0}fieldset label{margin-right:1rem}button,input,textarea,select{font:inherit}textarea{display:block;width:100%;box-sizing:border-box;padding:.4rem}.check{display:flex;justify-content:space-between;margin:.6rem 0}button{padding:.4rem .65rem;border:1px solid #555;background:white;cursor:pointer}button[aria-pressed=true]{background:#20202c;color:white}.time{margin-top:.65rem;display:flex;align-items:end;gap:.6rem;flex-wrap:wrap}.time input{display:block;width:7rem}summary{cursor:pointer}#save{background:#252448;color:white;padding:.6rem 1.2rem}#status{margin-left:.6rem}@media(max-width:650px){.pair{grid-template-columns:1fr}}:focus-visible{outline:3px solid #1a49c0;outline-offset:2px}</style>
  <main><h1>${title}</h1>${review.synthetic?'<p>合成样稿练习</p>':''}<p>可跳过题目。${readerArm?'':'请先记录首稿选择，再核对实物和用时。'}</p>${cards}<button id="save" type="button">下载我的评审记录</button><span id="status" role="status"></span></main>
  <script>
  const clocks=new Map(),status=document.querySelector('#status'),readerArm=${JSON.stringify(readerArm)};
  document.addEventListener('click',e=>{
    const btn=e.target.closest('button');if(!btn)return;
    if(btn.hasAttribute('data-clear')){const checked=btn.closest('article').querySelector('input:checked');if(checked)checked.checked=false;}
    if(btn.hasAttribute('data-clock')){
      const input=btn.parentElement.querySelector('input'),start=clocks.get(btn);
      if(start===undefined){clocks.set(btn,Date.now());input.readOnly=true;btn.textContent='停止计时';btn.setAttribute('aria-pressed','true');}
      else{input.value=(Number(input.value||0)+(Date.now()-start)/60000).toFixed(2);clocks.delete(btn);input.readOnly=false;btn.textContent='开始计时';btn.setAttribute('aria-pressed','false');}
    }
    if(btn.id!=='save')return;
    if(clocks.size){status.textContent='请先停止正在运行的计时。';return;}
    for(const input of document.querySelectorAll('[data-time]'))if(!input.checkValidity()){input.closest('details').open=true;input.reportValidity();return;}
    const rows=[];
    for(const node of document.querySelectorAll('[data-id]')){
      const row={id:node.dataset.id};
      if(node.dataset.lock)row.lock=node.dataset.lock;
      const note=node.querySelector('[data-note]');
      if(note)row[note.dataset.note]=note.value.trim()||null;
      if(!readerArm){
        row.choice=node.querySelector('input:checked')?.value||null;
        if(row.lock && row.choice==='neither' && !row.reason){status.textContent='请记录两稿都弃用的理由。';note.focus();return;}
        for(const arm of node.querySelectorAll('[data-arm]')){
          const data=row[arm.dataset.arm]={};
          for(const input of arm.querySelectorAll('[data-time]'))data[input.dataset.time]=input.value===''?null:input.valueAsNumber;
          for(const input of arm.querySelectorAll('[data-check]'))data[input.dataset.check]=input.value||null;
        }
      }
      rows.push(row);
    }
    const blob=new Blob([JSON.stringify({session:${JSON.stringify(review.session)},readerArm:readerArm||undefined,rows},null,2)],{type:'application/json'}),a=document.createElement('a');
    a.href=URL.createObjectURL(blob);a.download=readerArm?'读者反馈-'+readerArm+'.json':'评审记录.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);status.textContent='已导出当前记录。';
  });
  </script></html>`;
}
