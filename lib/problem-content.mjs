import {expandStoryboard} from './reader-edit.mjs';
import {knowledgeTerms} from './sales-knowledge.mjs';
import {unapprovedContact} from './lead-delivery.mjs';

// An observed concern, permission to show a document and permission to
// speak about a decision are independent. Never infer one from another.
export const directConcern = p => p.evidence?.find(e=>['customer','own','external'].includes(e.kind));
export function problemOptions(p) {
  if(p.review?.mode==='guide') return [{id:'guide',type:'guide',title:p.guide.title,reason:p.guide.lines.at(-1)}];
  const options=[...p.angles];
  if(!p.review?.mode || !directConcern(p))return options;
  const subject=p.question.replace(/[？?。]+$/u,'').slice(0,72);
  const add=(id,label,reason)=>options.push({id,type:id,label,title:label+' · '+subject,reason});
  if(!options.some(a=>a.type==='situation'))add('situation','客户处境','把做决定时的两难说清楚，给出能当场问的一句话。');
  if(p.permission?.displayId)add('demonstration','逐项演示','用已获准的资料演示怎么核对，停在材料能回答的那一步。');
  if(p.permission?.choice)add('choice','服务取舍',p.permission.choice.stance);
  return options;
}

// These are editorial prompts, never evidence about the business.
export function questionGuide(quote) {
  const examples=[
    [/报价|加钱|增项|另算|费用|加价|收费|多少钱|超预算/, '报价里哪些要另算', '拿到报价，怎么问清还要付哪些钱？','先问这项按什么单位算，单价里含了哪些？','再问什么情况要另收费，变动由谁确认？','选一项没写清的，请报价人把条件写在旁边。'],
    [/到货|交付|工期|送达|赶得上|发货/,'交付日期怎么算','担心赶不上，先问清日期从哪天算。','说的是发出，还是送到手？','遇到变更，时间怎么算？','把要用的日期写下来，和对方核对一次。'],
    [/保修|维修|退款|退货|退换/,'先问清适用范围','能不能退换或维修，怎么核对？','先问手上这一款适用哪条约定。','再问期限从哪天算，哪些情况例外？','对照原条款，圈出还没说清的一处。'],
  ];
  const match=examples.find(([re])=>re.test(quote));
  if(match)return {title:match[1],lines:match.slice(2)};
  return {title:'做决定前，先问清适用条件',lines:['拿不准这个选择是否适合自己？','先把最在意的那件事写在纸上。','问对方，哪一条适用于我的情况，有什么例外？','请对方指出可以核对的原文。']};
}

// In the absence of evidence no model-supplied service claim, customer story
// or contact route enters the neutral first draft. The normal review still runs.
export function guideDraft(guide,format) {
  const {title,lines}=guide;
  const visuals=['白纸上写下问题','在问题下画一条横线','圈出需要问清的词','在旁边留出记录答案的空位'];
  const base={title,cover:'把条件问清再决定',coverLayout:'纸面上方留出标题位置',shootMaterials:'白纸\n笔'};
  if(format==='article')return {...base,script:lines.join('\n\n')};
  const rows=lines.map((text,i)=>({visual:visuals[i],[format==='image'?'text':'voice']:text}));
  return expandStoryboard({...base,[format==='image'?'pages':'scenes']:rows},format);
}

export function problemInstruction(source) {
  if(!source?.approach)return '';
  const a=source.approach;
  const common='首句就说出一项真实顾虑或期待，保留条件和否定。开头保留问题的具体词，中段用获准片段中的原词给读者一个能亲自核对的动作。结尾只留一个与本篇目标相符的下一步。不能扮演客户、编亲历、用样张担保效果、指控同行或虚构行业惯例。内部分析、授权信息和来源编号不进入正文。';
  if(a.type==='guide')return common+'只写提问方法，用纸笔示意。不得出现本店能力、案例、邀约、实拍凭证或结果承诺。';
  const direction=a.type==='choice'
    ? '服务取舍：从这次实际选择看出主张，写清为什么这样做、做了什么、哪里不适用。'+(a.choice.subject==='team'?'这是团队行动，不能转成个人亲历。':'个人经历仅限获准的原句，不扩写成客户故事。')
    : a.type==='demonstration'?'逐项演示：首镜或首图点出顾虑，中段沿获准样张的具体行或步骤，拍清检查位置和条件。只展示脱敏部分。'
    : a.type==='situation'?'从客户处境写起。指出做选择时两个容易混淆的条件，给出可照读的问法。不得替客户编造损失、身份、情绪。'
    : '沿所选标题与角度展开，把反差落到条件、范围或做法上。';
  return common+direction+(a.displayId?'只可展示 displayId 对应的引文范围。':'可以纸笔示意，不展示内部文件。')+
    '只有 choice 可叙述经营者经历。付费信息流先明确适用对象和限制，再给已配置的本平台入口。自然内容优先让人能自己判断，未配置入口就停在自查。';
}

export function problemContentIssues(source,item,customer,platform) {
  if(!source?.problemId)return [];
  const a=source.approach;
  const visible=['title','cover','hook','body','script','cta','shots','caption','imagePlan','shootMaterials','coverLayout','visual'].map(k=>item[k]||'').join('\n');
  const issues=[];
  const check=(re,msg)=>{
    const hit=visible.match(re)?.[0];
    if(hit)issues.push('「'+hit+'」'+msg);
  };
  check(/(?:零|0|无)\s*(?:恶意)?增项|(?<!会)(?:绝不|不会|不再|从不|保证不|不可能|永不)(?:再|有|出现|产生|额外|中途|任何|一分钱)*(?:加钱|加价|增项|多收|收费)|一口价包干/u,'不能从报价样张或提问推出，请改为核对增项条件。');
  if(!a)return issues;
  check(/(?:上周|昨天|曾经|之前|有一位|有个|一位)(?:来过的|接待的|老)?(?:业主|客户|顾客)|(?:客户|顾客|业主)(?:都说|反馈说|告诉我|亲口说)|(?:帮|替|给).{0,8}(?:客户|顾客|业主).{0,5}省/u,'缺少公开案例依据，请改为读者可以自己核对的动作。');
  if(a.choice?.subject!=='personal')check(/我(?!们)(?:曾经?|亲自|亲手|当年|经手|接待|遇到|给客户|帮客户|上次|坚持|做过|签过|吃过亏|把|会给|逐项|当时|负责)/u,'缺少本人经历授权，请按实际主体改写。');
  // Check the copy itself, not just a title or a mention in the shot list.
  const copy=item.script||item.body;
  if(copy && ['demonstration','choice'].includes(a.type)){
    const [first,...rest]=copy.split(/[。！？!?\n]/u).filter(s=>s.trim());
    const shares=(part,ref)=>[...knowledgeTerms(ref||'')].some(t=>t.length>=2&&part.includes(t));
    if(!shares((item.hook||'')+(first||''),source.question+' '+(directConcern(source)?.quote||'')))
      issues.push('开头缺少原问题的具体顾虑，请保留一个原词。');
    const anchor=a.choice?.action||source.answerEvidence.find(e=>e.id===a.displayId)?.quote;
    if(!shares(rest.join(' '),anchor))issues.push('正文请用获准片段中的具体词，说明要核对的位置或实际做过的动作。');
  }
  if(a.type==='guide'){
    check(/本店|我店|我们|我司|本公司|这份样张|展示.{0,6}(?:样张|合同|订单)|免费|赠送|私信|预约|到店|保证|包干/u,'超出中性核对指南范围，请只保留读者可自行询问的问题。');
  }
  if(!a.displayId)check(/(?:展示|摊开|翻开|拍摄|拍出|拿出|实拍|出示|特写).{0,10}(?:样张|本店报价|客户合同|客户原单)/u,'没有展示许可，请改用手写示意。');
  if(unapprovedContact(visible,customer,platform))issues.push('使用了本平台未确认的联系入口，请改成具体自查动作。');
  return issues;
}
