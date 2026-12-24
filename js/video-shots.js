// Free-form shooting notes remain editable. Only explicit time intervals are
// authoritative. Pace is a rehearsal hint, never a platform duration limit.
const timeRange = /^(?:(?:镜头|分镜|场景)\s*\d+\s*[.、：:|｜]?\s*)?[【[(（]?\s*(\d{1,3}(?:[:：]\d{2})?(?:\.\d+)?)\s*(?:秒|s)?\s*[-–—~～至到]+\s*(\d{1,3}(?:[:：]\d{2})?(?:\.\d+)?)(?:\s*(?:秒|s)|(?=\s|[|｜:：)）\]】]))/i;
const seconds = value => value.split(/[:：]/).reduce((v,n)=>v*60+Number(n),0);
const words = text => text.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu,'');
const han = text => (text.match(/\p{Script=Han}/gu)||[]).length;
const digits = '零一二三四五六七八九十';
const count = s => Number(s)||digits.indexOf(s);

export function parseShots(raw='') {
  return raw.split(/\r?\n/).map(s=>s.trim()).filter(Boolean).map((line,i)=>{
    const range=line.match(timeRange);
    const parts=line.slice(range?.[0].length||0).replace(/^[\s:：|｜)）\]】]+/,'').split(/[|｜]/).map(s=>s.trim());
    const voice=line.match(/(?:口播|台词|旁白)\s*[:：]\s*([^|｜]+?)(?=[，,；;]\s*(?:道具|字幕|音效|画面|屏幕字)\s*[:：]|[|｜]|$)/)?.[1]?.trim().replace(/^[“「"](.+)[”」"]$/,'$1');
    return {index:i+1, visual:parts[0]||'',voice:voice||'',start:range?seconds(range[1]):null,end:range?seconds(range[2]):null};
  });
}

// Legacy handoffs have only a printable document. Never infer timings from
// the shooting guide (which repeats the first shot) or the spoken script.
export function legacyVideoShots(notes='') {
  const blocks=notes.replace(/\r\n/g,'\n').split(/\n\n+/);
  const found=blocks.filter(block=>/^(?:视频分镜|画面与分镜 \/ 图文逐页内容)\n/.test(block));
  if(found.length!==1)return '';
  const shots=found[0].slice(found[0].indexOf('\n')+1).trim();
  return shots==='（未填写）'?'':shots;
}

export function footageReview(raw,duration) {
  const actual=Number.isFinite(duration)&&duration>0?duration:null;
  const shots=parseShots(raw);
  const rows=shots.map(({index,start,end,visual,voice})=>({
    index,start,end,visual:visual||voice,
    seekable:actual!=null&&start!=null&&end>start&&start<actual,
    truncated:actual!=null&&start!=null&&end>start&&end>actual,
  }));
  // Untimed or inconsistent sections do not establish a total runtime.
  const planned=shots.length&&shots.every((s,i)=>s.start!=null&&s.end>s.start&&(!i||s.start>=shots[i-1].end))
    ?shots.at(-1).end:null;
  const delta=planned!=null&&actual!=null?Number((actual-planned).toFixed(2)):null;
  return {rows,planned,actual,delta};
}

export function videoChecks(fields) {
  const shots=parseShots(fields.shots);
  const script=fields.script||fields.body||'';
  const blocks=[],tips=[];
  let last=null;
  const pace=(label,text,span)=>{
    const length=han(text);
    // Above six Chinese characters/second the speaker has little room for pauses.
    if(span>0 && length>span*6)tips.push(label+'共 '+length+' 个汉字，安排 '+Number(span.toFixed(2))+' 秒，请试读并缩短口播或延长镜头');
  };
  const seen=new Map();
  for(const shot of shots){
    const {start,end,visual,voice,index}=shot;
    const action=words(visual.replace(/^画面[:：]/,''));
    if(action.length>=4 && seen.has(action))tips.push('第 '+index+' 镜与第 '+seen.get(action)+' 镜画面相同，请确认是否需要重复');
    if(action)seen.set(action,index);
    if(start==null)continue;
    if(end<=start)blocks.push('第 '+index+' 镜结束时间必须晚于开始时间');
    if(last && start<last.end)blocks.push('第 '+index+' 镜与第 '+last.index+' 镜时间重叠，请按拍摄顺序调整');
    if(voice)pace('第 '+index+' 镜',voice,end-start);
    last=shot;
  }
  if(shots.length && shots.every(s=>s.start!=null) && !blocks.length)pace('完整口播',script,last.end-shots[0].start);
  const voices=shots.filter(s=>s.voice);
  if(voices.length && script){
    const text=words(script);
    const mismatch=voices.find(s=>words(s.voice).length>=6&&!text.includes(words(s.voice)));
    if(mismatch)tips.push('第 '+mismatch.index+' 镜口播与完整脚本不一致，请核对拍摄用词');
  }
  const promise=[fields.title,fields.cover,fields.coverLayout,fields.hook].join(' ').match(/(?:先查|只看|这|只需|分为|记住|记好|教你|做好|只做|先做)\s*([1-9一二两三四五六七八九十])\s*(?:件事|点|步|处|个方法|个动作)/);
  const actual=script.match(/(?:做|分成|有|查|看|只讲|分为|完成|只需|只要)\s*(?:这|以下)?\s*([1-9一二两三四五六七八九十])\s*(?:件事|点|步|处|个方法|个动作)/);
  const steps=[...script.matchAll(/第\s*([1-9一二三四五六七八九十])\s*(?:步|点|处|个动作)/g)].map(m=>count(m[1]));
  const listed=steps.length>=2 && steps.every((step,i)=>step===i+1) ? steps.length : null;
  if(promise){
    const expected=count(promise[1].replace('两','二'));
    if(actual && count(actual[1].replace('两','二'))!==expected)
      tips.push('封面或开场写了“'+promise[0]+'”，正文写了“'+actual[0]+'”，请逐项核对数量');
    else if(listed && listed!==expected)
      tips.push('封面或开场写了“'+promise[0]+'”，口播列出 '+listed+' 项，请逐项核对数量');
  }
  const first=words(voices[0]?.voice||''),opening=words(fields.hook||'');
  if(voices[0]?.index===1 && first.length>=6 && opening.length>=6 && !opening.includes(first) && !first.includes(opening))
    tips.push('开场与第 1 镜口播不同，请确认第一句话和画面');
  if(shots.length>=3 && !voices.length && words(script).length>=6){
    const content=words([fields.title,fields.cover,script].join(' '));
    const aligned=shots.some(s=>[...words(s.visual).matchAll(/(?=(\p{L}{2}))/gu)].some(m=>content.includes(m[1])));
    if(!aligned)tips.push('分镜与正文缺少共同的物件或动作，请核对镜头能否演示正文的判断');
  }
  return {blocks,tips};
}
