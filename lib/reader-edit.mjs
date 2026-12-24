import {parseShots,videoChecks} from '../js/video-shots.js';
import {normalizeImageDraft} from '../js/image-pages.js';

// A measurement in a question, a hypothetical worked example, or a camera
// direction is different from prescribing one clearance to every reader.
const dimension=/(?<![\d.])(?:\d+(?:\.\d+)?|[一二两三四五六七八九十百]+)\s*(?:厘米|毫米|公分|cm|mm)(?![a-z])/giu;
const plain=term=>term.toLowerCase().replace(/\s+/g,'').replace(/厘米|公分/g,'cm').replace(/毫米/g,'mm');
export function unsupportedMeasurements(text,material=''){
  const found=new Set();
  const sources=String(material).split(/[。！？\n]/);
  const supported=new Set(sources.flatMap(line=>{
    if(/未确认|没有依据|待核实|尚不明确|不保证|仅示意|并非|不适用/.test(line))return [];
    return (line.match(dimension)||[]).map(plain);
  }));
  for(const line of String(text||'').split(/[。！？!?\n]/)){
    if(!/(?:减[去掉]?|加上|留(?:足|出|下)?|至少|必须|超过|小于|大于|不低于|不高于|以内|余量|间隙|净[宽深高]|[+\-−])/.test(line))continue;
    if(/(?:假设|举例|示例|比如你家|仅作演示|以实测为准的示意|并非|不要固定|没有统一|是否需要)/.test(line))continue;
    for(const term of line.match(dimension)||[])if(!supported.has(plain(term)))found.add(term);
  }
  return [...found];
}

// Require the claimed effect and the variant to occur together in a
// source. Merely listing two colours or finishes is not a comparison.
export function unsupportedVariants(text,material=''){
  const variants=/(?:黑|白|红|橙|黄|绿|蓝|紫|灰|银|金|粉|棕)(?:色|釉|款)|(?:基础|标准|高级|升级|加厚|轻薄|旗舰)款/g;
  const effects=/(?:更加?|最|明显|尤其|格外|比较)(?:明显|清晰|耐用|耐磨|防滑|结实|显眼|牢固|轻便|保温|透光|容易看[到见]|容易辨认)|一眼就能看[见到]|清透|透光性好/g;
  const sources=String(material).split(/[。！？\n]/);
  const result=new Set();
  for(const line of String(text).split(/[；;。！\n]/)){
    if(/[？?]|是否|不能|不一定|并非|不代表|未确认|待核实/.test(line))continue;
    for(const variant of line.match(variants)||[]){
      for(const effect of line.match(effects)||[]){
        if(!sources.some(s=>s.includes(variant)&&s.includes(effect)&&!/[？?]|未确认|不代表|不一定|并非|待核实/.test(s)))
          result.add(line.trim().slice(0,120));
      }
    }
  }
  return [...result];
}

const labels=/(业务资料建议|业务资料|关键问题|动作演示|关键差异|限制条件|款式选择|目标人群|核心卖点|行动指令|转化路径|用户痛点|核心利益点|场景痛点|建议文案|视觉建议|情绪价值)\s*[:：]/;
const slogans=/(?:仪式感拉满|专属的温度|满满的心意|闭眼冲|妥妥的|独一无二的惊喜|传递你的心意|承载着满满|爱意满满|氛围感拉满|让生活更美好)/g;
const filler=/(?:欢迎(?:在)?评论区(?:分享|留言|讨论)|评论区聊聊|点赞收藏不迷路|关注我[，,]?(?:带你|下期)|记得点赞|喜欢的朋友点个赞|别忘了点赞)/;
export function readerEdits(fields,format){
  const issues=[];
  const body=fields.script||fields.body||'';
  const shots=fields.shots||'';
  const pages=format==='image'?normalizeImageDraft({shots}).shots.split(/\r?\n/):[];
  const copy=[fields.title,fields.cover,body,...pages].filter(Boolean).join('\n');
  if(fields.cover && fields.title && fields.cover.trim()===fields.title.trim())issues.push('封面重复了标题，改为能看见的细节或一句短问句。');
  const label=copy.match(labels);
  if(label)issues.push('删去正文中的内部标签“'+label[0]+'”，换成读者会说的句子。');
  if((copy.match(slogans)||[]).length>=2)issues.push('用能看见的一处差别或一句具体例子替换重复赞美。');
  if(filler.test(copy))issues.push('删掉泛泛索取互动的结尾，停在读者能照做的选择或问题上。');
  if(format==='image'){
    if(pages.length===1 && pages[0] && body.length>pages[0].length*3 && pages[0].length<=90)
      issues.push('图卡只写了开场。把正文能照用的例子和判断也交付到页内。');
    if(pages.length>6 && pages.filter(p=>p.length<20).length>4)
      issues.push('内容拆得太碎。把同一个例子和解释合在一张，删掉过场页。');
    if(pages.length>1 && pages.filter(p=>p.length>60).length>pages.length/2)
      issues.push('多数图卡超过60字，优先留下动作和原话。每张只说一句判断和一个例子，删除推断心理和服务流程。');
    const crowded=pages.findIndex(p=>Array.from(p).length>90||/[，、；：,;:]$/.test(p.trim()));
    if(crowded>=0)issues.push('第 '+(crowded+1)+' 页过长或在半句话处切页。按完整意思分页，同步重排画面建议。');
    const plan=fields.imagePlan?.match(/^\s*(?:[Pp]|第\s*)?\d{1,2}\s*(?:页|[.、:：])/gm);
    if(plan && plan.length>=2 && pages[0] && plan.length!==pages.length)
      issues.push('画面建议与页数不一致，封面单独放在 coverLayout，正文逐页一一对应。');
    if(pages.length>1 && /^(?:想一想|问自己|先试试|试试看)?[。！？]?$/.test(pages.at(-1)))issues.push('删除没有新信息的尾页。');
  }
  if(format==='video' && shots){
    const timeline=videoChecks(fields);
    issues.push(...timeline.blocks,...timeline.tips.filter(t=>/试读|逐项核对数量|口播与完整脚本不一致/.test(t)));
    const rows=parseShots(shots);
    if(rows.length>=3 && rows.every(r=>r.voice) && rows.map(r=>r.voice).join('').replace(/\s/g,'')!==body.replace(/\s/g,''))
      issues.push('逐镜口播按顺序连起来应与完整脚本相同，别漏掉结尾。');
    if(rows.length>=3 && rows.every(s=>s.start!=null) && body.length>=35 && !rows.some(s=>s.voice) && !/无口播|纯字幕|现场声|屏幕字|字幕[:：]/.test(shots))
      issues.push('逐镜注明口播原句。无口播时写字幕或现场声。');
  }
  return issues;
}

// Keep text and shot direction together at the model boundary. The editable
// fields stay independent once handed to the creator.
export function storyboardRequest(mode,requested){
  const cards=mode==='image' && ['shots','imagePlan','script'].every(k=>requested.includes(k));
  const scenes=mode==='video' && ['shots','hook','cta','script'].every(k=>requested.includes(k));
  if(!cards && !scenes)return null;
  const derived=cards?['shots','script','imagePlan']:['shots','hook','cta','script'];
  const keys=[...requested.filter(k=>!derived.includes(k)),cards?'pages':'scenes'];
  const instruction=cards?
    'pages 是3至5项的数组，避免说明书腔。每项 {"text":"可直接上图的一到两句话，最多45字","visual":"仅描述这一页怎么拍或排版"}。各页 text 按顺序合起来就是发布正文。开头直接给能照读的例句或演示动作。用“你”或直接对话，不写“若”“此时”“话语权”“允许对话自然中断”等说教旁白。像对朋友说话，写出犹豫的那一下，少用“适合…的人”“建议先确认”。不要根据产品名称或外观猜性能与个性。每页换一个细节，不归纳性格，不做心理分析，不用抽象总结。':
    'scenes 是3至6项的数组，每项 {"visual":"一个能拍的动作","voice":"一句台词，尽量在18字内","seconds":4}。seconds 为计划秒数，留出演示时间。台词连读就是口播，首句用眼前动作切入，末句给一个简短的自查问题。保留对象的完整称呼，不用单字简称。把变化拍出来，只描述看到的现象，不推断尺寸和因果，不编解决后的结果，不列服务介绍。结尾只问一个具体的二选一问题，不说“请描述”。';
  return {keys,instruction:instruction+'封面在12字内，写一个标题没说的细节，不能重复标题。其余字段用字符串。不要另写 '+derived.join('、')+'。'};
}

export function expandStoryboard(value,mode){
  if(!value || typeof value!=='object')return value;
  const image=mode==='image',rows=image?value.pages:value.scenes;
  if(!Array.isArray(rows))return value;
  const valid=s=>typeof s==='string' && s.trim() && !/[\r\n｜|]/.test(s.trim());
  const key=image?'text':'voice';
  if(rows.length<(image?1:3)||rows.length>(image?10:20) ||
    rows.some(r=>!valid(r?.[key]) || !valid(r.visual) || (image && Array.from(r.text.trim()).length>90)))
    throw new Error('逐页或逐镜内容不完整，请重试');
  const lines=rows.map(row=>row[key].trim());
  if(image)return {...value,script:lines.join('\n\n'),shots:lines.join('\n'),
    imagePlan:rows.map((row,i)=>'第'+(i+1)+'页：'+row.visual.trim()).join('\n')};
  let time=0;
  const shots=rows.map(({visual,seconds},i)=>{
    const start=time;
    // A rehearsal estimate for new narration only. Honour longer action holds.
    const length=Array.from(lines[i].replace(/[\s\p{P}]/gu,'')).length;
    time+=Math.max(Number.isFinite(seconds)&&seconds<=300?Math.ceil(seconds):0,Math.ceil(length/4),2);
    if(time>999)throw new Error('生成的分镜超出短视频时间范围，请精简');
    return start+'-'+time+'秒｜'+visual.trim()+'｜口播：'+lines[i];
  });
  return {...value,script:lines.join(''),hook:lines[0],cta:lines.at(-1),shots:shots.join('\n')};
}
