import {expandStoryboard} from './reader-edit.mjs';
import {knowledgeTerms} from './sales-knowledge.mjs';
import {unapprovedContact} from './lead-delivery.mjs';
import {scopeConflict} from '../js/business-scope.js';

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

// A question is a prompt for checking conditions, never an endorsement.
// A public paraphrase must stay anchored in the selected concern and cannot
// introduce new numbers, contact details, or claims about the seller.
export function publicQuestion(quote, proposed=quote) {
  const text=String(proposed).trim().replace(/[？?。！!]+$/u,'').trim();
  if(text.length<2 || text.length>59 ||
     /[。！？!?；;｜|@<>\[\]\r\n]|https?:|www\.|\d{6}|微信|电话|住址|身份证|邮箱|先生|女士|小区|单元|号楼|本店|我店|我们|我司|本公司|我家|本人|免费|赠送|私信|预约|到店|保证|包干|(?:零|0|无)增项|加群|留言|扫码|联系我|点击链接|^我/u.test(text))return '';
  if(!/[？?]$/.test(proposed.trim())&&!/吗|呢|谁|怎么|怎样|多少|哪|几|能否|是否|会不会|能不能|可不可以|什么|何时|如何|要不要|有没有|该不该|为什么/u.test(text))return '';
  if(proposed!==quote){
    const terms=knowledgeTerms(quote);
    if(![...knowledgeTerms(text)].some(t=>t.length>=2&&terms.has(t)&&!['可以','什么','怎么','如何','多少','能不','不能','是否','能否'].includes(t)))return '';
    if((text.match(/\d+(?:\.\d+)?/g)||[]).some(n=>!(quote.match(/\d+(?:\.\d+)?/g)||[]).includes(n)))return '';
  }
  return text+'？';
}

// Route the decision before incidental words. A refund before shipping is a
// cancellation question. A construction schedule has no dispatch date.
const checks=[
  [/退款|退货|退换|能退|可退|退订|退钱|取消订单|撤单/, '还能不能退，先查哪一步', '订单进度','退改条件',
   '先问现在走到哪一步，按下单、确认方案还是开始制作来判定？',
   '再问这一步能否取消，若有扣款，按哪条约定计算？',
   '把当前进度和对应的退改条款放在一起，问清再决定。'],
  [/保修|质保|返修/, '维修前先核对保修范围', '起算日期','保修范围',
   '先问保修从哪天起算，按付款、收货还是验收日期？',
   '再问这次出现的问题属于哪一项，哪些情况要另外付费？',
   '把故障现象写在对应条款旁，请售后逐项核对。'],
  [/工期|完工|开工|竣工|(?:施工|装修|安装).{0,10}(?:多久|几天|周|个月|时间)/, '工期怎么算，先问起止日', '开工日','验收日',
   '先问从哪天算开工，量尺、备料和进场各在哪一天？',
   '再问最后一天是做完施工，还是已经验收？变更会顺延多久？',
   '把计划启用的日期标在排期上，请施工方圈出可能顺延的步骤。'],
  [/刮花|划花|划痕|耐磨|耐刮|磨损|抓痕/, '怕刮花，怎么核对材质', '接触物','表面材质',
   '先问容易留下痕迹的那一面，用的是什么材质和表面处理？',
   '再问耐磨说明里用了什么东西摩擦，和日常接触的是同一种吗？',
   '把使用场景和测试条件并排写下，不一样的地方请对方另行说明。'],
  [/弯腰|够不着|太高|太矮|高度|做高|做低/, '高度合不合适，先试个动作', '使用者','操作位置',
   '先问标的高度量到哪里，有没有把面板厚度算进去？',
   '再问能否按这个高度做个标记，让常用的人比一下平时的动作？',
   '记下哪一步还要弯腰或抬手，带着这个动作再核对尺寸。'],
  [/报价|加钱|增项|另算|费用|加价|收费|多少钱|价格|超预算/, '报价里哪些要另算', '计价单位','另收费条件',
   '先问这项按什么单位算，单价里含了哪些？',
   '再问什么情况要另收费，变动由谁确认？',
   '选一项没写清的，请报价人把条件写在旁边。'],
  [/到货|交付|送达|赶得上|发货|到手|快递/, '交付日期怎么算', '发出日期','收到日期',
   '先问给出的日期是发出时间，还是预计收到的时间？',
   '再问从哪一步开始计时，遇到变更要重新排期吗？',
   '把要用的日期和预计收到的日期放在一起，问清中间还要等哪一步。'],
  [/装得下|能装下|放得下|放不下|尺寸|宽度|长度|深度/, '尺寸合不合适怎么核对', '可用空间','实际占用',
   '先问标的尺寸量的是哪两点，是否包括突出的部分？',
   '再问装好以后，使用时还要给哪些动作留位置？',
   '把最窄处的实测值和实际占用放在一起，请对方核对。'],
  [/还是|相比|区别|选哪|纠结|换成|替代|平替/, '两个选项，拿什么比较', '同一场景','不同限制',
   '先挑一个常用的场景，问两种选法在这一步有什么区别？',
   '再问各自在哪种情况下不适用，能指给我看对应的说明吗？',
   '把答案并排写下，先划掉无法满足必要条件的选项。'],
];
export function questionGuide(quote, proposed=quote) {
  const question=publicQuestion(quote,proposed);
  if(!question)throw new Error('请保留原问题里的具体对象，写成一句不含身份、联系方式或承诺的公开问法');
  const match=checks.find(([pattern])=>pattern.test(question));
  const [,title,left,right,...steps]=match||[null,'这件事，怎么核对适用条件','适用条件','例外情况',
    '先问这件事要满足哪些条件，缺一项会有什么不同？',
    '再问最容易忽略的例外，能指出对应的原文或操作步骤吗？',
    '把条件和例外分别写下，圈出和自己有关的一项，请对方核对。'];
  return {title:!match&&Array.from(question).length<=20?question:title,lines:[question,...steps],labels:[left,right]};
}

// In the absence of evidence no model-supplied service claim, customer story
// or contact route enters the neutral first draft. The normal review still runs.
export function guideDraft(guide,format) {
  const {title,lines}=guide;
  const [left,right]=guide.labels||['适用条件','例外情况'];
  const visuals=['在白纸顶端写下问题，圈出要核对的词','纸面画两栏，左栏写「'+left+'」','在右栏写「'+right+'」，用笔尖指向两栏之间','在未核对的一栏画问号，留空给实际答复'];
  const base={title,cover:left+'和'+right,coverLayout:'手写问题在上，两栏分别留出核对位置',shootMaterials:'白纸\n笔'};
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
  if(!source?.problemId&&!customer?.businessScope)return [];
  const copyFields=['title','cover','hook','body','script','cta','shots','caption','liveOpen','liveSegments','liveInteraction','liveOffer','liveClose'];
  const visibleCopy=copyFields.map(k=>item[k]||'').join('\n');
  const conflict=scopeConflict(customer?.businessScope,visibleCopy);
  const issues=conflict?[conflict]:[];
  if(!source?.problemId)return issues;
  const a=source.approach;
  const visible=[visibleCopy,item.imagePlan,item.shootMaterials,item.coverLayout,item.visual].join('\n');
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
