// shots is reader copy, imagePlan is private production guidance. Only legacy
// values with explicit text labels can be split without guessing what to print.
const visualLabel = /(?:画面建议|页面布局|画面|图片|配图|视觉|构图|配色|布局|镜头|拍摄|实拍建议|制作说明|备注|背景|设计|风格|visual|scene|layout|imagePlan)\s*[:：]/i;
const copyLabel = /^(?:文字|上图文字|文案|页面文字|正文)\s*[:：]\s*/;
const pageHeading = /^(?:#{1,6}\s*)?(?:第\s*[0-9一二三四五六七八九十]+\s*页|[Pp]\s*\d+)\s*[:：.、-]?\s*$/;
const pagePrefix = /^(?:第\s*[0-9一二三四五六七八九十]+\s*页|[Pp]\s*\d+)\s*[:：.、-]\s*/;
// Empty lines are collapsed by both the editor and the renderer. A reserved,
// non-printable line keeps each unresolved page beside its original photo.
const missingCopy = /待填写第\s*\d+\s*页上图文字/;
const stageDirection = text => missingCopy.test(text) || visualLabel.test(text) || /(?:^|\n)\s*(?:\d+[.–-]\d+\s*秒|\d+\s*[-–~至]\s*\d+\s*s)\s*[|｜]|(?:^|\n)\s*(?:镜头|分镜)\s*\d+\s*[:：]|(?:^|\n)[^|\n｜]+[|｜][^|\n｜]+[|｜]/i.test(text);

function unresolvedCopy(pages){
  return pages.flatMap((page,i)=>missingCopy.test(page)?[i+1]:[]);
}
function preservePageSlots(result,pages){
  const unresolved=unresolvedCopy(pages);
  if(unresolved.length){
    result.unresolvedPages=unresolved;
    result.warnings.push('请补写第'+unresolved.join('、')+'页的上图文字，原稿已保存在画面建议中。');
  }
  result.shots=unresolved.length===pages.length?'':pages.join('\n');
  return result;
}

function labelledPages(raw) {
  const lines=raw.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
  if(pageHeading.test(lines[0])){
    const groups=[];
    for(const line of lines){
      if(pageHeading.test(line))groups.push([]);
      else groups.at(-1).push(line);
    }
    return groups.map(group=>{
      const i=group.findIndex(line=>copyLabel.test(line));
      if(i<0)return group.some(stageDirection)?'':group.join(' · ');
      if(group.slice(i+1).some(line=>copyLabel.test(line)))return '';
      return group.slice(i).join(' ').replace(copyLabel,'').trim();
    });
  }
  return lines.map((line,i)=>{
    const number=line.match(/^(?:第\s*|[Pp]\s*)?(\d{1,2})(?:\s*页)?[.、:：-]\s*/);
    if(!stageDirection(line)){
      const copy=line.slice(number?.[0].length||0);
      return copyLabel.test(copy)?copy.replace(copyLabel,'').trim():line.replace(pagePrefix,'').trim();
    }
    if(!number||Number(number[1])!==i+1||!visualLabel.test(line))return '';
    return line.match(/[，,。；; \t](?:上图文字|页面文字|文字|文案|正文)\s*[:：]\s*(.+)$/)?.[1]?.trim()||'';
  });
}

export function normalizeImageDraft({shots='',imagePlan='',pagePhotos=''}={}) {
  const warnings=[];
  const result={shots:'',imagePlan:typeof imagePlan==='string'?imagePlan.trim():'',pagePhotos,warnings};
  const structured=Array.isArray(shots);
  const raw=structured?JSON.stringify(shots,null,2):typeof shots==='string'?shots.trim():'';
  if(!raw)return result;
  if(!structured&&missingCopy.test(raw))return preservePageSlots(result,raw.split(/\r?\n/).map(line=>line.trim()).filter(Boolean));
  const [first,second]=raw.split(/\r?\n/,2);
  if(structured||stageDirection(raw)||(pageHeading.test(first)&&copyLabel.test(second))){
    const pages=structured ? shots.map(row=>{
      const text=typeof row==='string'?row:['text','copy','caption','body','文字','文案','上图文字','页面文字','正文']
        .map(key=>row?.[key]).find(v=>typeof v==='string'&&v.trim());
      return text?.trim().replace(copyLabel,'').replace(/\s*\n\s*/g,' ')||'';
    }) : labelledPages(raw);
    if(!result.imagePlan.includes(raw))result.imagePlan=[result.imagePlan,raw].filter(Boolean).join('\n\n');
    if(pages.length&&pages.length<=10)return preservePageSlots(result,pages.map((page,i)=>
      page&&!stageDirection(page)&&!copyLabel.test(page)&&Array.from(page).length<=90?page:'【待填写第'+(i+1)+'页上图文字】'
    ));
    warnings.push('未能安全分离页上文字，原始方案已保存在画面建议中，请手工整理。');
    return result;
  }
  result.shots=raw;
  const blocks=raw.split(/\r?\n[ \t]*\r?\n+/);
  if(blocks.length>1&&blocks.length<=10&&blocks.some(block=>block.includes('\n'))){
    const pages=blocks.map(block=>block.trim().replace(pagePrefix,'').split(/\r?\n/).map(line=>line.trim()).filter(Boolean).join(' · '));
    if(pages.every(page=>page&&Array.from(page).length<=90)){
      result.shots=pages.join('\n');
      warnings.push('已按空行整理逐页文字，请核对每页内容与画面建议。');
    }
  }
  return result;
}

// Manual edits, reused assets and server saves go through the same final gate.
export function parseImagePages(raw) {
  const pages=String(raw || '').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  if(pages.length<1 || pages.length>10)throw new Error('图文需要1至10页，每行填写一页要显示的文字');
  const missing=unresolvedCopy(pages);
  if(missing.length)throw new Error('请补写第'+missing.join('、')+'页的上图文字，替换整行待填写标记后再出图');
  const note=pages.findIndex(page=>stageDirection(page)||copyLabel.test(page));
  if(note>=0)throw new Error('第'+(note+1)+'页含制作说明或文字标签，请只保留上图文字，把说明移至画面建议');
  if(pages.some(page=>Array.from(page).length>90))throw new Error('每页最多90字，请先精简以免文字被裁切');
  return pages;
}

export function imageDraftIssues(fields={}) {
  const issues=[];
  if(fields.cover?.trim()){
    try { coverLines(fields.cover); } catch(error) { issues.push(error.message); }
  }
  if(fields.shots?.trim()||fields.pagePhotos){
    try {
      const lines=parseImagePages(fields.shots),photos=pagePhotos(fields.pagePhotos);
      if(photos.slice(lines.length).some(Boolean))issues.push('图片页数已减少，请重新核对逐页实拍');
      const index=photos.findIndex(p=>p&&stageDirection(p.label));
      if(index>=0)issues.push('第'+(index+1)+'页实拍标注含制作说明，请移至画面建议');
    }catch(error){issues.push(error.message);}
  }
  return issues;
}

// Editorial suggestions only. Repetition can be intentional, e.g. a comparison.
export function imageQualityHints(fields) {
  const pages=parseImagePages(fields.shots),seen=new Map(),hints=[];
  const key=line=>line.replace(/[\p{P}\s]/gu,'').toLowerCase();
  if(fields.cover&&key(fields.cover)===key(pages[0]))hints.push('第 1 页重复封面，可以直接展示第一步');
  pages.forEach((line,i)=>{
    const normalized=key(line);
    if(seen.has(normalized))hints.push('第 '+(i+1)+' 页与第 '+seen.get(normalized)+' 页文字相同，请核对画面是否有新信息');
    else seen.set(normalized,i+1);
  });
  return hints;
}

// Reflow prose at punctuation only, preserving every visible character.
export function paginateProse(raw){
  const text=String(raw||'').trim();
  if(!/[。！？；：，,!?]/.test(text)||stageDirection(text))return null;
  // Break a sentence at a comma only when it cannot fit on its own.
  const sentences=text.match(/[^。！？!?\n]*[。！？!?]+[”’」】）)]*|[^。！？!?\n]+/g)||[];
  const parts=sentences.flatMap(s=>Array.from(s).length<=90?[s]:
    s.match(/[^；，、,：:]+[；，、,：:]*|[；，、,：:]+/g)||[]).map(s=>s.trim()).filter(Boolean);
  if(!parts.length||parts.some(s=>Array.from(s).length>90))return null;
  const pages=[];
  for(const part of parts){
    if(pages.length && Array.from(pages.at(-1)+part).length<=90)pages[pages.length-1]+=part;
    else pages.push(part);
  }
  if(pages.length>10||pages.join('').replace(/\s/g,'')!==text.replace(/\s/g,''))return null;
  return pages.join('\n');
}
// A material bundle must cover every line of the saved image draft.
export function validateImagePageSet(raw, names) {
  const expected=parseImagePages(raw).length, ordered=[...names].sort();
  if(ordered.length!==expected || ordered.some((name,i)=>name!==`page-${String(i+1).padStart(2,'0')}.png`))throw new Error(`图文页不完整：当前文案有 ${expected} 页，请重新生成完整图片`);
  return ordered;
}

// Legacy bundles can predate the page-count check; keep them accessible but
// disclose missing pages when displaying or exporting them.
export function imagePageSetWarning(raw, names) {
  if(!names.length)return '';
  try {validateImagePageSet(raw,names);return '';} catch(error) {return `已保存素材可能缺页：${error.message}`;}
}

const measurements=/(\d+(?:\.\d+)*(?:[ \t]*(?:厘米|毫米|千克|毫升|公分|小时|分钟|cm|mm|kg|ml|升|克|米|元|%|％))?(?:款)?)/giu;
const words=typeof Intl.Segmenter==='function'?new Intl.Segmenter('zh',{granularity:'word'}):null;
function textTokens(text) {
  const tokens=[];
  for(const section of text.split(measurements).filter(Boolean)){
    const parts=/^\d/.test(section)?[section]:words?Array.from(words.segment(section),s=>s.segment):Array.from(section);
    for(const token of parts){
      if(tokens.length&&(/^[，。！？、：；）】”’,.!?]/.test(token)||/[（【“‘]$/.test(tokens.at(-1))))tokens[tokens.length-1]+=token;
      else tokens.push(token);
    }
  }
  return tokens;
}

export function wrapCanvasText(ctx, text, maxWidth) {
  const lines=[];let line='';
  for(const token of textTokens(text)){
    const pieces=ctx.measureText(token).width>maxWidth?Array.from(token):[token];
    for(const piece of pieces){
      if(line && ctx.measureText(line+piece).width>maxWidth){lines.push(line);line='';}
      line+=piece;
    }
  }
  if(line)lines.push(line);
  return lines;
}

function coverLines(text) {
  const lines=String(text||'').trim().split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  if(!lines.length||Array.from(text.trim()).length>28)throw new Error('请填写 1 至 28 个字的封面文字');
  if(lines.length>4)throw new Error('封面最多排 4 行，请合并部分换行');
  if(lines.some(line=>stageDirection(line)||copyLabel.test(line)))throw new Error('请把封面制作说明移至封面排版');
  return lines;
}

// Preserve intentional line breaks. For an overflowing line, prefer a natural
// pause near its target width, instead of leaving one word on a line by itself.
export function wrapCoverText(ctx,text,maxWidth) {
  return coverLines(text).flatMap(line=>balancedLines(ctx,line,maxWidth));
}

function balancedLines(ctx,line,maxWidth){
    const width=s=>ctx.measureText(s).width;
    const tokens=textTokens(line),lines=[];
    while(tokens.length&&width(tokens.join(''))>maxWidth){
      const total=width(tokens.join('')),target=total/Math.ceil(total/maxWidth);
      let best=0,penalty=Infinity;
      for(let i=1;i<tokens.length;i++){
        const prefix=tokens.slice(0,i).join(''),size=width(prefix);
        if(size>maxWidth)break;
        const pause=/[，。？！：、,!?]$/.test(prefix)||/^[“「]/.test(tokens[i]);
        const distance=Math.abs(target-size)-(pause?target*0.38:0);
        if(distance<penalty){best=i;penalty=distance;}
      }
      if(!best)break;
      lines.push(tokens.splice(0,best).join(''));
    }
    return [...lines,tokens.join('')];
}

const palettes={paper:['#f2f0e9','#25211f','#b31b5e'],ink:['#191715','#f5f2e9','#ed8bad'],rose:['#9e1e54','#fff9f6','#ffc8d7']};
export function makeCover(text,theme='paper',image=null,createCanvas=()=>document.createElement('canvas')) {
  const canvas=createCanvas();canvas.width=900;canvas.height=1200;
  const ctx=canvas.getContext('2d');if(!ctx)throw new Error('浏览器无法制作封面');
  const [background,ink,accent]=palettes[theme]||palettes.paper;
  const pad=70, width=900-pad*2;
  let lines, size=image?84:104;
  for(;size>=48;size-=4){
    ctx.font='bold '+size+'px sans-serif';
    lines=wrapCoverText(ctx,text,width);
    if(lines.length<=4&&lines.every(s=>ctx.measureText(s).width<=width))break;
  }
  if(size<48)throw new Error('封面文字排不下，请精简文字或调整换行');
  const leading=Math.round(size*1.28),height=leading*lines.length;
  const start=image?1200-height-80:(1200-height)/2;
  if(image){
    const scale=Math.max(900/image.naturalWidth,1200/image.naturalHeight);
    const w=image.naturalWidth*scale,h=image.naturalHeight*scale;
    ctx.drawImage(image,(900-w)/2,(1200-h)/2,w,h);
    const shade=ctx.createLinearGradient(0,start-190,0,start);
    shade.addColorStop(0,'rgba(0,0,0,0)');shade.addColorStop(1,'rgba(0,0,0,.72)');
    ctx.fillStyle=shade;ctx.fillRect(0,start-190,900,height+270);
  }else{
    ctx.fillStyle=background;ctx.fillRect(0,0,900,1200);
    ctx.fillStyle=accent;ctx.fillRect(pad,start-54,88,9);
  }
  ctx.textBaseline='middle';ctx.fillStyle=image?'#fff':ink;
  lines.forEach((line,i)=>{
    if(!image && lines.length>1 && i===lines.length-1)ctx.fillStyle=accent;
    ctx.fillText(line,pad,start+(i+0.5)*leading);
  });
  return canvas.toDataURL('image/png');
}

export function productionInventory(customer={},acquisition={}) {
  const saved=(acquisition.deliveryAssets||[]).filter(a=>a.customerId===customer.id).map(({id,originalName,mime})=>({id,originalName,mime}));
  const files=(customer.materials||[]).filter(a=>typeof a?.id==='string'&&(a.id.includes(':')||customer.materialBatchId)&&['图片','视频'].includes(a.kind)).map(a=>({id:'material:'+(a.id.includes(':')?a.id:customer.materialBatchId+':'+a.id),originalName:a.name,mime:a.kind==='图片'?'image/jpeg':'video/mp4'}));
  return [...saved,...files];
}
export function photoNotes(raw) {
  return pagePhotos(raw).flatMap((p,i)=>p?.id?['第'+(i+1)+'页实拍 · '+p.name+(p.label?' · '+p.label:'')]:[]).join('\n');
}
export function pagePhotos(raw) {
  if(!raw)return [];
  const rows=JSON.parse(raw);
  if(!Array.isArray(rows)||rows.length>10||rows.some(p=>p && (typeof p.id!=='string'||typeof p.name!=='string'||typeof p.label!=='string'||p.label.length>32||!['left','center','right'].includes(p.point))))throw new Error('逐页实拍设置无效，请重新选择');
  return rows;
}
// Preserve the writer's words. A short opening question or statement can
// carry the page, while the rest of the text provides the example or answer.
function drawTextPage(ctx,text,ink,accent,index,total){
  const lead=text.match(/^.{3,23}?[。！？?!][”’」]*|^.{3,14}?[：:](?=[“「])/u)?.[0];
  const split=lead && text.length-lead.length>=5 && !/^[，,、；;。！？”’」]/.test(text.slice(lead.length));
  const heading=split?lead:text, body=split?text.slice(lead.length):'';
  for(let size=92;size>=48;size-=4){
    const titleFont='bold '+size+'px sans-serif';
    ctx.font=titleFont;
    const lines=balancedLines(ctx,heading,760).flatMap(line=>wrapCanvasText(ctx,line,760));
    if(lines.some(line=>ctx.measureText(line).width>760))continue;
    const bodySize=Math.min(56,size-4),bodyFont='500 '+bodySize+'px sans-serif';
    ctx.font=bodyFont;
    const rest=body?balancedLines(ctx,body,760).flatMap(line=>wrapCanvasText(ctx,line,760)):[];
    const step=Math.ceil(size*1.36),spacing=Math.ceil(bodySize*1.54);
    const height=lines.length*step+(body?54+spacing*rest.length:0);
    if(height>840)continue;
    let y=Math.round(627-height/2);
    ctx.fillStyle=body?accent:ink;ctx.font=titleFont;
    for(const line of lines){ctx.fillText(line,70,y,760);y+=step;}
    y+=54;
    ctx.fillStyle=ink;ctx.font=bodyFont;
    for(const line of rest){ctx.fillText(line,70,y,760);y+=spacing;}
    const segment=(760+10)/total;
    for(let i=0;i<total;i++){
      ctx.fillStyle=i===index?accent:ink;
      ctx.fillRect(70+i*segment,1110,segment-10,i===index?8:2);
    }
    return;
  }
  throw new Error('第'+(index+1)+'页文字排不下，请缩短后重试');
}

export function makeImagePages(raw, theme = 'paper', createCanvas = () => document.createElement('canvas'), photos=[]) {
  const pages=parseImagePages(raw);
  if(photos.slice(pages.length).some(Boolean))throw new Error('图片页数已减少，请重新核对逐页实拍');
  const [background,ink,accent]=palettes[theme] || palettes.paper;
  return pages.map((text,index)=>{
    const canvas=createCanvas();canvas.width=900;canvas.height=1200;
    const ctx=canvas.getContext('2d');if(!ctx)throw new Error('浏览器无法制作图文图片');
    ctx.fillStyle=background;ctx.fillRect(0,0,900,1200);ctx.fillStyle=accent;ctx.fillRect(70,94,88,9);
    ctx.font='bold 30px sans-serif';ctx.textBaseline='top';ctx.fillText(`${String(index+1).padStart(2,'0')} / ${String(pages.length).padStart(2,'0')}`,70,125);
    const photo=photos[index];
    if(photo?.image){
      if(photo.label&&stageDirection(photo.label))throw new Error('第'+(index+1)+'页实拍标注含制作说明，请移至画面建议');
      const img=photo.image,scale=Math.min(760/img.naturalWidth,540/img.naturalHeight);
      const width=img.naturalWidth*scale,height=img.naturalHeight*scale,x=(900-width)/2,y=197+(540-height)/2;
      ctx.drawImage(img,x,y,width,height);
      if(photo.label){
        const markX=x+width*({left:0.22,center:0.5,right:0.78}[photo.point]||0.5);
        ctx.fillStyle=accent;ctx.beginPath();ctx.arc(markX,y+height*0.5,15,0,2*Math.PI);ctx.fill();
        ctx.fillStyle=ink;ctx.font='bold 30px sans-serif';ctx.fillText('● '+photo.label,70,753,760);
      }
      ctx.fillStyle=ink;ctx.font='bold 44px sans-serif';
      let lines=wrapCanvasText(ctx,text,760);
      if(lines.length>6){ctx.font='bold 40px sans-serif';lines=wrapCanvasText(ctx,text,760);}
      if(lines.length>6)throw new Error('第'+(index+1)+'页的实拍说明过长，请精简文字');
      lines.forEach((line,i)=>ctx.fillText(line,70,818+i*55,760));
      return {number:index+1,url:canvas.toDataURL('image/png')};
    }
    drawTextPage(ctx,text,ink,accent,index,pages.length);
    return {number:index+1,url:canvas.toDataURL('image/png')};
  });
}
