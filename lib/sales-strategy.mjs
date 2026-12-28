import { serviceRequest, careRequest } from '../js/service-intent.js';
import { salesTiming, acknowledgement, requestHold, deferredRequest } from '../js/sales-timing.js';
import { salesAdvice } from '../js/sales-advice.js';
export { supplyHold } from '../js/sales-timing.js';
import { priceInquiry, purchaseCondition } from '../js/demand-rules.js';
import { customerVoice } from '../js/customer-voice.js';
import { budgetStatement, understandCustomer } from './customer-understanding.mjs';
// Methods adapted for Chinese comment/DM sales; see vendor/sales-methods/NOTICE.md.
export const SALES_STRATEGY_VERSION = 'harta-sales-5';
export const SALES_SKILLS = Object.freeze({
  opening:{name:'首次沟通',goal:'先回应真实问题，让对方判断我们是否值得继续交流',instruction:'回应对方的具体问题，简短说明自己是另一家商家，透明但不抢着推产品。优先给一个有用、可核对的判断方法；只有影响回答的关键条件未知时才问一个问题。不要索取联系方式或引导下单。不冒充视频作者，不默认对方在问我们的产品。',nextStep:'对方回应后，确认使用场景和所需产品'},
  discovery:{name:'澄清需求',goal:'弄清客户希望改善什么，以及现实限制',instruction:'先答当前问题，再用使用场景、现有做法、希望改善的结果、现实限制和判断标准理解需求。只问会改变建议的一个问题，不做连续盘问；客户已讲过的不要重问。不默认一定要购买或升级，也不把待验证的猜测写成客户的真实动机。',nextStep:'核对使用条件后，缩小到合适产品或规格'},
  matching:{name:'产品匹配',goal:'帮助客户做选择，如实说明适配条件和取舍',instruction:'只比较所选规格。按原话区分谁买、谁用，偏好归属或含义不明就用条件句。把喜欢的细节对应到可核对的差异，说明对使用者的好处和取舍。先给有条件的选择，只问能改变选择的一点。不适合可沿用原方案，不编竞品缺点。',nextStep:'确认客户更看重的差异，并确定规格'},
  objection:{name:'处理顾虑',goal:'确认真实阻碍，再用证据回应',instruction:'把顾虑当成需要理解的信息，不当成必须击破的障碍。贵可能是预算限制，也可能是价值不清或比较不同方案；问清前不下结论。先回应原问题，用同一产品、同一条件的依据说明能证明的范围和顾客如何核对，必要时只问一个诊断问题。尊重明确预算和暂缓决定，不激将、不羞辱、不擅自优惠、不虚构案例。',nextStep:'核实顾虑是否解决，再商量下一步'},
  acknowledging:{name:'自然结束本轮',goal:'尊重对话节奏，让客户保留选择空间',instruction:'对方仅表示收到或感谢，没有新问题。可以简短致意，不重复卖点，不继续追问，不趁机邀约下单。',nextStep:'等待客户有新问题或明确需求时再继续'},
  answering:{name:'先答清楚',goal:'直接回答价格、条件或保障问题，减少不确定性',instruction:'先直接回答当前问题。已知价格说明具体产品、规格和条件，未知就说需核对；客户只问价格或优惠，不据此推断嫌贵或要下单。给一个能自行核对的动作，例如对照同规格报价的包含项。售后、保障、交付也只据已确认资料回答。不先套近乎，不以留电话、加好友或回答一串问题作为答复条件，不强塞产品推荐或购买邀约。问题已答清楚可以结束本轮，不必每次都追问。',nextStep:'让客户判断这些信息是否足够，按其意愿继续'},
  closing:{name:'推进成交',goal:'将购买意愿转为一个明确、可履行的下一步',instruction:'核对产品、规格、数量和交付条件。价格仅来自当前所选规格的价格条件，无规格的产品或服务可使用自身已确认价格。按已确认购买方式建议咨询、报价或下单；没有链接或服务安排就交由人工核对，不虚构订单、库存、支付链接或成交。',nextStep:'人工核对报价和履约条件，记录真实下单结果'},
  followup:{name:'适度跟进',goal:'补充有用信息，确认是否继续',instruction:'未收到回复时只作一次轻量跟进，提供与原需求有关的新帮助，允许对方暂缓。不制造紧迫感，不追问为何不回复，不连续催促。',nextStep:'等待回复；没有回复时停止继续追问'},
});
export function salesStopReason(input) {
  return salesTiming(input).reason||'';
}

function requestDetails(query,context=''){
  const {own,conditional}=customerVoice(query);
  const price=priceInquiry(own)||/多少钱|价格|报价|售价|什么价|怎么收费|怎么计费|费用|收费吗|免费|另(?:外)?[收算]|优惠|折扣|能便宜|可以便宜/.test(own);
  const inquiry=serviceRequest(own,context);
  const booking=inquiry?.kind==='booking'||/(?:请|帮我|麻烦|我确认|我想|如何|怎么)[^，,。]{0,10}(?:预约|约一下|报名|试听|到店|安排上门)/.test(own);
  let step=inquiry?.step,template;
  if(booking){
    const action=own.includes('报名')?'报名':'预约';
    step='核对'+action+'渠道和可用时段'+(price?'、费用及包含项':'')+'，确认前不登记为已'+action+'。';
    template='我先核对'+action+'入口和可用时段'+(price?'、费用及包含项':'')+'，确认后再答复你。';
  }else if(inquiry?.kind==='fees'||price){
    step='按实际需求核对报价范围、计价单位、包含项和另收费条件。';
    template='我先核对报价包含哪些项目、计价单位和另收费条件，再给你准确答复。';
  }
  return {own,conditional,price,step,template,kind:inquiry?.kind};
}

export function buildSalesPlan({lead,op,scope,evidence=[],conversation=[],knowledge,openingHint,at=Date.now()}) {
  const latest = [...conversation].reverse().find(m=>m.direction==='inbound')?.text;
  const query = latest || evidence.map(e=>e.text).join('\n');
  const timing=salesTiming({lead,op,evidence,at});
  const stopReason = timing.reason ||
    (careRequest(latest) ? '涉及诊疗求助，请由人工处理，停止营销' : requestHold(latest||''));
  const details=requestDetails(query,evidence.map(e=>e.video||'').join('\n'));
  const {own,conditional,price:priceQuestion,step}=details;
  const sent = conversation.filter(m=>m.direction==='outbound');
  const understanding=understandCustomer({evidence,conversation});
  const exploratory=/先不买|暂时不买|不急.{0,4}买|先不下单|暂不下单|只是看看|先了解|先看看|先比较|不想买/.test(own);
  const buyRequest=!exploratory&&!conditional&&!/(?:不|别|不要|暂不|已经|之前|上次).{0,6}(?:买|下单|付款|订购|购买)|链接.{0,5}(?:打不开|失效|过期)/.test(own)
    && /(?:怎么|如何)(?:买|购买|下单|订购|付款)|(?:下单|付款|购买)链接|(?:就|决定|确认|我要|帮我)(?:买这|订购|下单)/.test(own);
  let skillId = 'discovery';
  if (timing.phase==='followup') skillId='followup';
  else if (!latest && !sent.length) skillId='opening';
  else if (conversation.at(-1)?.direction==='outbound') skillId='followup';
  else if (acknowledgement(query)) skillId='acknowledging';
  else if (conditional||purchaseCondition(own)||!buyRequest&&priceQuestion&&/(?:多少钱|报价多少|怎么收费|多少元|价格是|费用是|有优惠吗)/.test(own)) skillId='answering';
  else if (/太贵|贵了|贵一点|买不起|不放心|担心|考虑一下|再看看|没预算|超出预算|预算(?:最多|上限|只有|有限|不超过)|怕|犹豫/.test(own)) skillId='objection';
  else if (buyRequest) skillId='closing';
  else if (step||/售后|保修|退换|能退|可以退|支持退|包邮|运费|发货|交付|配送|到货|送达|能试听|可以试听/.test(own)) skillId='answering';
  else if (!exploratory&&/区别|比较|哪款|哪个好|适合|推荐|有没有.{0,6}便宜/.test(own)) skillId='matching';
  const missing=[];
  if(!scope?.products.length) missing.push('尚未确定产品，先澄清需求');
  if(['closing','answering'].includes(skillId)&&priceQuestion&&(!scope?.products.length||scope.products.some(p=>p.hasVariants?!(scope.skus||[]).some(s=>s.productId===p.id&&s.priceTerms):!p.priceTerms)))missing.push('规格或报价条件未齐，不能给出确定报价');
  if(!knowledge?.chunks.length)missing.push('未检索到相关补充资料，仅使用当前产品事实');
  const skill={...SALES_SKILLS[skillId]};
  if(!stopReason && step && ['opening','answering'].includes(skillId)){
    skill.nextStep=step;
    skill.instruction+=' '+step;
  }
  const advice=salesAdvice(own,understanding.statements.map(s=>s.quote));
  if(skillId==='followup'){
    skill.nextStep='仅补充一次新信息，然后等待客户主动回复。';
    if(advice)skill.instruction+=' 可补充的核对方法是'+advice.extra;
  }else if(skillId==='objection'){
    skill.nextStep=budgetStatement(understanding.statements.map(s=>s.quote))?'按客户给出的预算剔除非必要项，超出就直说，别重复问预算。':
      /太贵|贵了|买不起|没预算/.test(own)?'拆开必选费用与可选项，让客户比较相同范围的总价。':'根据具体顾虑核对依据与限制。';
  }else if(advice && !step && skillId!=='acknowledging' && skillId!=='closing')skill.nextStep=advice.step;
  const permission={recommend:skillId==='matching'||skillId==='closing',purchase:skillId==='closing',question:['answering','acknowledging','followup'].includes(skillId)?'':understanding.nextQuestion,reason:exploratory?'对方表示仍在了解，尊重其节奏':skillId==='closing'?'本轮原话明确询问购买方式':'问询和回复不等于同意购买'};
  if(stopReason){
    Object.assign(permission,{recommend:false,purchase:false,question:'',reason:stopReason});
    skill.nextStep=stopReason;
  }
  const opening=skillId==='opening'?openingLine(details):'';
  const variant=!stopReason && opening && openingHint && guidedOpening(opening,openingHint.choice,details,permission.question);
  if(variant){
    permission.question=variant.match(/[^。？?]+[？?]$/)?.[0]||'';
    understanding.nextQuestion=permission.question;
    skill.instruction+=openingHint.choice==='ask'?' 先给出有用信息，只在结尾问一个尚未明确的条件。':' 这次先提供具体信息，结尾不追问。';
  }
  return {version:SALES_STRATEGY_VERSION,skillId,...skill,stopReason,missing,understanding,permission,
    ...(skillId==='opening'?{opening:variant||opening}:{}),
    ...(variant?{openingHint}:{}),
    rationale:latest?'依据当前账号和渠道收到的最新咨询':sent.length?'依据本次需求已登记的实际联系记录':'依据已核实的原始评论，尚未收到本次渠道的咨询',
    knowledgeHash:knowledge?.hash||'',references:[...(scope?.products||[]).map(p=>({kind:'product',id:p.id,title:p.name,source:p.source,revision:p.revision})),...(scope?.skus||[]).map(s=>({kind:'sku',id:s.id,title:s.name,source:s.source,revision:s.revision})),...(knowledge?.chunks||[]).map(({score,...r})=>({kind:'document',...r}))]};
}

// Adapt only an optional final question. Preserve the useful answer and
// never import another buyer's words, prices or personal details.
function guidedOpening(line,choice,{own,kind},question){
  if(/联系|私信|电话|微信/.test(own))return;
  const match=line.match(/^([^?？]+。)([^。?？]+[?？])?$/);
  if(!match || match[1].length<7)return;
  if(choice==='tell')return match[1];
  if(match[2])return line;
  if(!question && ['booking','enrollment','visit'].includes(kind) &&
    !/时间|时段|点|日期|周|星期|礼拜|今天|明天|后天|最近|月底|上午|下午|晚上|[0-9一二三四五六七八九十]+[月日号天:：]/.test(own))
    question='你更方便哪个时段？';
  if(question)return line+question;
}

// Public sourcing posts are not direct messages to this business. Offer
// a useful check without claiming stock, availability or a previous exchange.
function openingLine({template,kind,own}){
  if(/留个?联系方式|怎么联系|联系哪里/.test(own))
    return '可以先在这里核对服务范围和可约时段。公开评论里不用留下个人联系方式。';
  return salesAdvice(own)?.first || template || ({
    project:/周[一二三四五六日天末]|今天|明天|下个月|近期|\d+[号日]/.test(own)
      ?'我先核对你提到的时间能否安排，以及提前需要准备什么。'
      :'我先核对这项服务的接待条件和准备事项。你计划什么时候安排？',
    visit:'出发前，建议先确认具体门店、可接待时段和是否需要提前预约。',
    referral:'如果还在选服务商，可以先对照服务范围、实际接待人和费用包含项。',
    options:'我先核对可选方案的适用条件和具体由谁提供服务。',
    later:'可以先了解准备事项和提前多久预约，等时间确定再排期。',
    commission:'比较报价时，建议把包含的工作、验收标准和额外收费分开看。我先核对服务范围和排期。',
    enrollment:'选课前建议先核对课时、可约时段和改期条件。我先确认可选时段和费用。',
    location:'我先核对具体地址和到达方式，以免你白跑一趟。',
    reach:'上门前要先确认服务区域和可能的路费。我先核对这两项。'
  })[kind] || '想先确认一下，有哪项条件是一定要满足的？这样可以先排除不适合的方案。';
}

export function salesTemplate(plan,scope,business){
  const {skillId,understanding}=plan;
  const query=understanding.currentQuestion;
  const context=understanding.statements.map(s=>s.quote);
  const {own}=customerVoice(query);
  const advice=salesAdvice(own,context);
  if(skillId==='opening')return `你好，我是${business}这边的。${plan.opening}`;
  if(skillId==='acknowledging')return '不客气。';
  if(skillId!=='followup' && deferredRequest(own))return '好的，我按你说的时间再联系，这之前就不打扰了。';
  if(skillId==='closing'){
    const price=/多少钱|报价|价格|费用|怎么收费/.test(own)?answerTemplate('多少钱',scope).replace(/。?$/,'。'):'';
    const steps='购买方式和交付条件还需要核对，确认后再把步骤发给你。';
    return price.length+steps.length<=300?price+steps:'我先核对完整报价、购买入口和交付条件。';
  }
  if(skillId==='followup')return advice?.extra||'如果还在考虑，可以先把必须满足的条件和可选项分开，暂时不需要也没关系。';
  if(skillId==='answering'){
    const answer=answerTemplate(own,scope);
    if(advice && (answer===unknownReply || (!priceInquiry(own) && !/报名|预约|售后|退换|保修|发货|配送|送达/.test(own) &&
      /上门|安装|试课|试听|开发|租金|求租|房租|采购|系统|软件|网站|小程序|外包/.test(own))))return advice.first;
    return answer;
  }
  if(/先看看|先了解|只是看看|考虑一下|再看看|先不买|暂时不买/.test(own))return '好的，你先考虑，有需要再找我就好。';
  if(skillId==='objection'){
    if(budgetStatement(context))return '我会按你说的预算区分必选和可选项。必要的部分如果超了，我会直接说明。';
    if(/太贵|贵了|超出预算|买不起|没预算/.test(own))return '可以先把可选项分开，看看必要部分的总价。你更想控制总支出，还是想了解差价具体在哪？';
    if(/售后|保修|退换|担心|怕/.test(own))return '这点值得在决定前确认。我先核对适用条件和例外，没写清的地方不会当作有保障。';
  }
  if(skillId==='matching')return '先排除不符合使用条件的选项，再比较同一条件下的差别。'+(understanding.nextQuestion||'哪项使用条件是必须满足的？');
  return advice?.first || understanding.nextQuestion || '我先按你提到的条件核对适用范围，不确定的地方会单独说明。';
}

const unknownReply='收到你的问题，具体信息还需核对后给你准确答复。';
export function answerTemplate(query,scope){
  if(!priceInquiry(query)){
    const {template}=requestDetails(query);
    if(template)return template;
    if(/能退|可以退|支持退|退换|保修|售后/.test(query))return '我先核对这款适用的售后条款、期限和例外，再给你准确答复。';
    if(/到货|送达|送不到|发货|交付|配送/.test(query))return '发货时间和实际送达时间要分开看。我先核对发货排期和配送时效，再确认能否赶上。';
    if(/另算|另收|包含|包括/.test(query))return '我先核对报价里的包含项、另收费条件和计价单位。';
    return unknownReply;
  }
  const product=scope?.products.length===1?scope.products[0]:null;
  const item=product?.hasVariants ? (scope.skus.length===1?scope.skus[0]:null) : product;
  const discount=/优惠|折扣|便宜/.test(query);
  const pending=discount?'优惠要按当前规格和活动条件核对，暂时还不能确认。':'需要先核对具体规格、计价单位和包含项，才能确认报价。';
  if(!item?.priceTerms||!item.source)return pending;
  // Keep the complete terms. Cutting at the character limit can drop a restriction.
  const name=item===product?product.name:product.name+' · '+item.name;
  const reply=name+'，'+item.priceTerms+(discount&&!/优惠|折扣|折/.test(item.priceTerms)?'。优惠条件还需核对。':'');
  return reply.length<=300?reply:pending;
}

export function assertSalesDraft(text,scope,additionalFacts='',customerStatements=[]) {
  if(/你(?:其实|内心|骨子里)|你真正(?:想要|需要)|不买.{0,6}(?:后悔|吃亏)|为.{0,8}好就|连.{0,8}都舍不得|相信我就(?:买|下单)/.test(text))throw new Error('不要替客户断言隐秘动机，或通过羞辱、恐惧催促购买');
  if(text.length>300)throw new Error('销售草稿超过 300 字，请重新生成');
  const matches = value => [...value.matchAll(/(?:[¥￥]\s*([\d,]+(?:\.\d+)?)|([\d,]+(?:\.\d+)?|[零〇一二两三四五六七八九十百千万]+)\s*(?:元|块|RMB|CNY))/gi)].map(m=>({amount:String(m[1]||m[2]).replaceAll(',',''),start:m.index,end:m.index+m[0].length}));
  const prices=value=>matches(value).map(m=>m.amount);
  const isBudget=(value,m)=>/预算(?:是|为|最多|上限|不超过|只有|大约|约)?\s*$/.test(value.slice(Math.max(0,m.start-18),m.start))||/^(?:的)?预算/.test(value.slice(m.end,m.end+4));
  const budget=budgetStatement(customerStatements);
  const customerBudgets=new Set(matches(budget).filter(m=>isBudget(budget,m)).map(m=>m.amount));
  const terms = [...(scope?.skus||[]),...(scope?.products||[]).filter(p=>p.hasVariants===false)].map(s=>s.priceTerms||'').join('\n');
  const known = new Set(prices(terms));
  if(matches(text).some(m=>isBudget(text,m)?!customerBudgets.has(m.amount):!known.has(m.amount)))throw new Error('报价或预算缺少依据，请核对当前价格条件与客户原话');
  const facts=[...(scope?.products||[]),...(scope?.skus||[])].map(p=>[p.facts,p.attributes].filter(Boolean).join(' ')).join('\n')+'\n'+additionalFacts;
  const affirmative = value => value.split(/[，,。！？\n；]/).filter(s=>!/(?:你|您|客户).{0,12}(?:提到|希望|想找|想要|需要|问的)|^(?:如果|若).{0,10}(?:必须|需要|要求)|[吗呢]$/.test(s)&&!/(?:未|没|不)(?:明确|确认|确定|支持|标注|注明|写)|是否|待核|需核|不能确定|不保证/.test(s));
  const offer = /(?:[一二三四五六七八九十零点\d.]+折|没有优惠|暂无优惠|无优惠|保证不加价|保证不涨价|全场免单)/g;
  const supported = new Set(affirmative(terms).filter(s=>!/(?:不打|不享|取消|已过期|已结束|除外|不适用|不参加|未提供)/.test(s)).flatMap(s=>s.match(offer)||[]));
  if(affirmative(text).some(s=>s.match(offer)?.some(t=>!supported.has(t))))throw new Error('优惠或价格保证缺少所选规格的现行条款，请改为待核对');
  const noDrill=/(?:免|无需|不用)打孔|不需要.{0,8}打孔/;
  if(affirmative(text).some(s=>noDrill.test(s))&&!affirmative(facts).some(s=>noDrill.test(s)))throw new Error('免打孔能力没有产品资料的明确支持，请改为待核对');
  if(/点击.{0,12}(?:主页|商品|链接)|(?:主页|小黄车|购物车).{0,12}(?:下单|购买)|(?:进入|打开).{0,8}商品页/.test(text)&&!/(?:主页|商品页|小黄车|购物车|下单链接|购买链接)/.test(facts))throw new Error('购买入口没有资料支持，请明确说明需核实购买方式');
  if(/非充电式|不能充电|不支持充电/.test(text)&&!/非充电式|不能充电|不支持充电/.test(facts))throw new Error('插座供电不能证明不支持充电，删除未经确认的否定参数');
  if(/没有(?:额外的)?优惠权限|无权优惠/.test(text))throw new Error('未提供折扣授权信息，不能把未知写成没有优惠权限');
  if(/很合适|非常适合|最适合|完全适合|放心买|闭眼入/.test(text))throw new Error('适配条件尚需核实，请用有条件的建议代替确定适合的保证');
  if(/(?:店内|店里|本店|我们)(?:目前)?(?:仅|只有|只上架)|暂无其他款式|没有其他款式/.test(text))throw new Error('本次产品范围不代表全部商品，不能断言店内仅有这些产品');
  if(/保证成交|保证有效|百分百有效|已(?:经)?(?:为|帮|给)[你您]下单|已经下单成功|付款成功|最后[一二三\d]+件|仅剩[一二三\d]+件/.test(text)
    ||affirmative(text).some(s=>/已(?:经)?(?:为|帮|给)[你您](?:预约|报名)|(?:预约|报名)成功/.test(s)))throw new Error('草稿包含未经核实的结果或库存承诺');
}
