import { demandLanguage, demandTime } from './demand-rules.js';
import { isRealEvidence } from './evidence-kind.js';
import { careRequest, sharedInquiry } from './service-intent.js';
import { refusedContact } from './contact-boundaries.js';
export const qualificationVersion = 'intent-rules-7';
/** @returns {import('../vendor/openfind/shared/types.ts').LeadAssessment} */
export function intentScore(
  body,
  createdAt = '',
  context = '',
  now = Date.now(),
) {
  const evidence = [];
  const exclusions = [];
  const limitations = [];
  const { ageDays } = demandTime(createdAt, now);
  const fresh =
    ageDays === null
      ? 0
      : ageDays <= 3
        ? 30
        : ageDays <= 7
          ? 24
          : ageDays <= 30
            ? 12
            : ageDays <= 90
              ? 3
              : 0;
  evidence.push({
    label: ageDays === null ? '评论日期缺失或异常，待核实' : `评论距今 ${ageDays} 天`,
    excerpt: createdAt || '无原始日期',
    points: fresh,
  });
  const raw = body.normalize('NFKC').replace(/🔗/gu, '链接');
  const sharedDemand = demandLanguage(raw, context);
  const { inquiry, text } = sharedDemand;
  // A veterinary staff directory can list multiple departments. Department
  // labels alone say nothing about the reader's condition. Keep actual case
  // details and the full text of the question subject to the usual checks.
  const directory = /(?:动物|宠物)(?:医疗|医院|诊所).{0,8}(?:团队|科室|介绍)/.test(context);
  const topic = directory ? context.replace(/(?:^|[|｜&、])\s*(?:肿瘤科|骨科)\s*(?=[|｜&、]|$)/gm,' ') : context;
  const sensitive =
    /hpv|hiv|艾滋|宫颈|尖锐湿疣|癌症|肿瘤|感染(?!力)|确诊|治疗|病情|抑郁|焦虑症|怀孕|孕\d*周|\d+周.{0,10}生|🤰|不孕|性取向|宗教信仰|脱发|米诺(?!骨牌)|骨科|足弓塌陷/iu.test(
      raw + '\n' + String(topic).normalize('NFKC'),
    );
  const resolved = sharedDemand.resolved ||
    /我买了(?![^，,。]{0,14}[，,。].{0,5}(?:想|要|怎么)预约)|我买的.{0,30}(?:残留|怎么|问题|坏)/.exec(
      text.replace(/(?:还没|没|未)买/g, '尚未购'),
    );
  const seller = sharedDemand.seller;
  const path = sharedDemand.purchasePath ||
    /链接.{0,6}(?:给|发|分享)|(?:有|给|发).{0,4}链接(?:吗|么|[?？])|(?:求|蹲)个?链接|(?:在)?哪(?:里|儿)?买(?:的|到)?|怎么预约|如何预约|怎么买|想订|想下单|求联系方式|怎么联系|^.{0,16}链接[?？!！。]?$/.exec(
      text,
    );
  const sharing =
    /(?:静电消除器|封口器|洗手刷|罐头固定器|头箍|刷瓶豆|地毯|沙发|灯|花瓶).{0,12}(?:分享|推荐)(?:一?下|一下吗)|(?:分享|推荐)(?:一?下).{0,12}(?:牌子|品牌)|什么牌子.{0,12}推荐|线上还是线下买/.exec(
      text,
    );
  const serviceContext = /装修|软装|设计|改造|客厅|家居/.test(context);
  const service =
    serviceContext &&
    /(?:能|可以)?.{0,3}帮我设计|给我设计|求改|求设计|求改造|想找.{0,5}设计|找设计师/.exec(text);
  const costComparison =
    /(?:硬装|软装|装修|装的|花了).{0,16}\d+(?:\.\d+)?\s*(?:w|万|元|块).{0,8}(?:吗|么|[?？])/i.exec(
      text,
    );
  const vague =
    /有没有实物图|有实物图|好些个都是我很需要|我也想要|想要同款|好想要|这种怎么改|适合什么风格/.exec(
      text,
    );
  const plannedPurchase =
    !/(?:不|没)(?:想|会|打算|准备|计划|要去)|假如|如果|要是|听说|他说|她说|朋友说/.test(text) &&
    /(?:要去|准备去|打算去|计划去)[^。！？?\n]{0,24}买(?:花|灯|地毯|沙发|花瓶|家具|一|个|这|同款)/.exec(
      text,
    );
  const demand =
    plannedPurchase ||
    sharedDemand.demand ||
    path ||
    sharing ||
    service ||
    /多少钱|求报价|报价多少|什么价|多少价|问价|价格多少|费用多少|怎么收费|想买|想做|想订|准备买|准备装修|求推荐|需要一个|需要一套|哪里有卖|还没买/.exec(
      text,
    );
  let intentType =
    path || sharing
      ? 'purchase'
      : service
        ? 'service'
        : demand
          ? 'purchase'
          : costComparison || vague
            ? 'interest'
            : 'discussion';
  if (inquiry && !costComparison) intentType = inquiry.priority ? (inquiry.kind==='purchase'?'purchase':'service') : 'interest';
  const uncommitted = /(?:老板|客户|对方|公司).{0,4}(?:说|表示|通知).{0,4}(?:不买了|不需要了|取消|已选别家)/.test(raw) ||
    /(?:投资.{0,16}(?:生意|收益|回报)|纯交流|只是看看|只想了解|先了解|暂不考虑|预算.{0,4}(?:没定|未定|待定))/.test(text) ||
    (/预算/.test(text) && !inquiry?.priority && !path && !sharedDemand.scenario && !/我要买|想买|要订|能做|想做/.test(text)) ||
    (sharedDemand.conditional && !sharedDemand.scenario && !inquiry?.priority && !/[?？]|吗|能否/.test(text)) ||
    /^(?:求助|想了解|求推荐|预算|求方案)[!。?\s]*$/.test(text);
  if(uncommitted && demand)intentType='interest';
  if (sharedDemand.scenario && !costComparison) {
    // With equal recency a specific constraint outranks a bare request for a link (+20).
    evidence.push({ label:'具体适配、交付或替换需求，仍需核对条件', excerpt:sharedDemand.scenario[0], points:25 });
  }
  if (plannedPurchase)
    evidence.push({ label: '本人明确表达前往采购的计划，未证实下单', excerpt: body, points: 10 });
  if (demand && !costComparison)
    evidence.push({
      label: inquiry?.reason || (service ? '主动请求设计或改造服务' : '明确表达产品需求或询价'),
      excerpt: body,
      points: 35,
    });
  if ((path || sharing || service || inquiry?.priority) && !costComparison)
    evidence.push({
      label: inquiry ? '有具体服务意向，尚未确认预约或付款' : service ? '请求为本人提供方案，付费意愿未证实' : '询问商品获取、分享或购买渠道',
      excerpt: body,
      points: 20,
    });
  if (costComparison) {
    intentType = 'interest';
    evidence.push({ label: '询问既有装修成本，不等于新购买或委托', excerpt: body, points: 15 });
    limitations.push('缺少本人的采购计划或委托请求，可能仅在比较成本');
  }
  if (vague && !demand && !costComparison)
    evidence.push({ label: '有兴趣或信息需求，尚无明确购买路径', excerpt: body, points: 15 });
  if (/今天|明天|这周|本周|近期|最近|急需|着急|马上/.test(text) && demand && !costComparison)
    evidence.push({ label: '表达近期计划', excerpt: body, points: 10 });
  if (resolved) {
    exclusions.push(`已购买、售后、已解决或不再需要：${resolved[0]}`);
    intentType = 'resolved';
  }
  if (sharedDemand.reported) {
    exclusions.push('仅有转述或引用，缺少本人需求');
    intentType = 'discussion';
  }
  if (seller) {
    exclusions.push(`疑似推广而非购买咨询：${seller[0]}`);
    intentType = 'discussion';
  }
  if (refusedContact({}, [{text:raw}])) {
    exclusions.push('本人已明确拒绝联系');
    intentType = 'resolved';
  }
  if (careRequest(body, context)) {
    exclusions.push('涉及具体诊疗或紧急求助，仅供人工处理，不作为营销线索');
    intentType = 'restricted';
  } else if (sensitive) {
    exclusions.push('涉及健康等敏感主题，不建立个人营销画像；仅作公开内容研究');
    intentType = 'restricted';
  }
  if (!body.trim()) exclusions.push('没有文字内容，无法判断购买需求');
  let score = evidence.reduce((sum, e) => sum + e.points, 0);
  if (sharedDemand.priceOnly) {
    limitations.push('仅有问价，先核对商品和使用场景');
    score = Math.min(score, 49);
  }
  if (intentType === 'discussion') score = Math.min(score, 15);
  if (intentType === 'interest') score = Math.min(score, 49);
  if (ageDays === null) score = Math.min(score, 40);
  if (ageDays !== null && ageDays > 30) score = Math.min(score, 45);
  if (exclusions.length) score = 0;
  score = Math.min(99, score);
  if (intentType === 'purchase')
    limitations.push('仅能证明咨询或兴趣，未确认下单、预算、购买时间及与本业务的匹配');
  if (intentType === 'service') limitations.push('可能寻求免费建议，未证实付费委托或预算');
  if (ageDays !== null && ageDays > 7)
    limitations.push('超出本流程近7天窗口，不自动加入本次候选；需人工确认需求是否仍存在');
  const verdict = {
    purchase: inquiry?.reason || '购买渠道或产品咨询',
    service: inquiry?.reason || '设计或改造服务咨询',
    interest: inquiry?.reason || '一般兴趣，待确认购买计划',
    discussion: '普通讨论，无购买证据',
    resolved: '已购买、售后或需求已结束',
    restricted: '敏感主题，仅供内容研究',
  }[intentType];
  return {
    version: qualificationVersion,
    ...(inquiry && !exclusions.length && !costComparison ? {inquiry:uncommitted ? {...inquiry,priority:false} : inquiry} : {}),
    assessedAt: new Date(now).toISOString(),
    score,
    intentType,
    verdict,
    limitations,
    stage:
      intentType === 'restricted'
        ? 'restricted'
        : intentType === 'resolved'
          ? 'resolved'
          : intentType === 'discussion'
            ? 'discussion'
            : intentType === 'interest'
              ? 'considering'
              : 'demand',
    recommended: score >= 50 && !exclusions.length,
    ageDays,
    withinSevenDays: demandTime(createdAt, now).recent,
    evidence,
    exclusions,
    reason:
      exclusions.join('；') ||
      `${verdict} · ${evidence.map((e) => e.label).join(' · ')}${ageDays !== null && ageDays > 30 ? ' · 较早信息，需人工确认需求是否仍存在' : ''}`,
  };
}
/** @param {import('../vendor/openfind/shared/types.ts').Comment} c
 * @param {import('../vendor/openfind/shared/types.ts').Comment[]} comments */
export function commentThread(c, comments) {
  const scoped = comments.filter(
    (x) =>
      x.noteId === c.noteId &&
      x.source === c.source &&
      (!c.platform || !x.platform || c.platform === x.platform),
  );
  let root = c;
  const seen = new Set([c.id]);
  const byId = new Map(scoped.map(x => [x.id,x]));
  for (let i = 0; i < 8 && root.parentId; i++) {
    const parent = byId.get(root.parentId);
    if (!parent || seen.has(parent.id)) break;
    seen.add(parent.id);
    root = parent;
  }
  // Some platforms nest the buyer's follow-up underneath the seller's reply.
  const replies = scoped.filter(x => {
    if (x.id === c.id || x.id === root.id) return false;
    let parent = x.parentId;
    for (let i = 0; i < 8 && parent; i++) {
      if (parent === c.id) return true;
      if (parent === root.id) return false;
      parent = byId.get(parent)?.parentId;
    }
    return false;
  });
  return { root, replies, parent: c.parentId ? byId.get(c.parentId) : undefined };
}

// Only a later statement by this author in this conversation closes the
// request. Never infer completion from the seller's answer or a namesake.
export function laterDecision(c, replies, now) {
  const start = Date.parse(c.createdAt);
  if (!c.authorId || !Number.isFinite(start)) return;
  return replies.find(x => {
    const at = Date.parse(x.createdAt);
    return x.authorId === c.authorId && at > start && at <= now &&
      (refusedContact({}, [{text:x.body}]) || demandLanguage(x.body).resolved);
  });
}
/** @param {import('../vendor/openfind/shared/types.ts').Comment} c
 * @param {import('../vendor/openfind/shared/types.ts').Note} [note]
 * @param {number} [now]
 * @param {import('../vendor/openfind/shared/types.ts').Comment[]} [comments]
 * @returns {import('../vendor/openfind/shared/types.ts').LeadAssessment} */
export function assessComment(c, note, now = Date.now(), comments = []) {
  const { root, parent, replies } = commentThread(c, comments);
  // Ignore author answers on unrelated branches of the same thread.
  const authorReplies = replies.filter(
    (x) => !!x.authorId && !!note?.authorId && x.authorId === note.authorId && Date.parse(x.createdAt) >= Date.parse(c.createdAt) && Date.parse(x.createdAt) <= now,
  );
  const result = intentScore(
    c.body,
    c.createdAt,
    [
      note ? [note.title, note.body, ...(note.tags || [])].join('\n') : '',
      root.id !== c.id ? root.body : '',
      parent && parent.id!==root.id ? parent.body : '',
      ...authorReplies.map((x) => x.body),
    ].join('\n'),
    now,
  );
  result.threadEvidence = [
    ...(root.id !== c.id ? [{ commentId: root.id, role: '所属主评论', text: root.body }] : []),
    ...(parent && parent.id!==root.id ? [{commentId:parent.id,role:'直接回复的评论',text:parent.body}] : []),
    ...authorReplies
      .slice(0, 4)
      .map((x) => ({ commentId: x.id, role: '作者回复（回复不等于已成交）', text: x.body })),
  ];
  if (result.stage !== 'restricted' && c.authorId && c.authorId === note?.authorId) {
    const reason = '作品作者自己的评论或回复，不作为潜在购买客户';
    return {
      ...result,
      score: 0,
      stage: 'discussion',
      intentType: 'discussion',
      verdict: '作者回复',
      recommended: false,
      reason,
      exclusions: [...result.exclusions, reason],
    };
  }
  const decision = !result.exclusions.length && laterDecision(c, replies, now);
  if (decision) {
    const reason = '同一人在后续回复中已结束这次需求或明确拒绝联系';
    return {...result, stage:'resolved', intentType:'resolved', recommended:false, score:0, reason,
      verdict:'需求已结束或拒绝联系', exclusions:[reason],
      threadEvidence:[...result.threadEvidence,{commentId:decision.id,role:'本人后续回应',text:decision.body}]};
  }
  if (!result.exclusions.length && !result.inquiry && result.intentType === 'discussion') {
    const subject = c.parentId ? parent?.body : note?.title;
    const inquiry = sharedInquiry(c.body,subject,!!c.parentId);
    if (inquiry && !intentScore(subject, '', '', now).exclusions.length) {
      return {...result,inquiry,intentType:'interest',stage:'considering',recommended:false,
        reason:inquiry.reason,verdict:inquiry.reason};
    }
  }
  if (
    !result.exclusions.length &&
    root.id !== c.id &&
    /我也想要|我也要|同求|蹲一个|求同款/.test(c.body)
  ) {
    const parent = intentScore(root.body, root.createdAt, note?.title || '', now);
    if (parent.intentType === 'purchase' && parent.recommended) {
      result.intentType = 'purchase';
      result.stage = 'demand';
      result.verdict = '跟随主评论询问同款';
      result.score = Math.min(99, 30 + 35 + 20);
      if (result.ageDays === null) result.score = 40;
      else if (result.ageDays > 30) result.score = 45;
      result.recommended = result.score >= 50;
      result.evidence.push({ label: '同一评论串的明确商品请求', excerpt: root.body, points: 55 });
      result.limitations = ['商品指代来自所属主评论，仍需核实具体型号及购买计划'];
      result.reason = `回复「${c.body}」承接主评论「${root.body}」，支持同款购买兴趣，未证实下单`;
    }
  }
  if (
    result.intentType === 'service' && !result.inquiry &&
    !!c.authorId &&
    authorReplies.length &&
    replies.some(
      (x) =>
        x.authorId === c.authorId &&
        Date.parse(x.createdAt) > Date.parse(c.createdAt) && Date.parse(x.createdAt) <= now &&
        /好的|谢谢|明白|收到/.test(x.body),
    )
  ) {
    result.threadEvidence?.push(
      ...replies
        .filter(
          (x) =>
            x.authorId === c.authorId &&
            Date.parse(x.createdAt) > Date.parse(c.createdAt) && Date.parse(x.createdAt) <= now &&
            /好的|谢谢|明白|收到/.test(x.body),
        )
        .map((x) => ({ commentId: x.id, role: '原评论者后续回应', text: x.body })),
    );
    result.recommended = false;
    result.score = Math.min(result.score, 49);
    result.reason = '已收到作者的具体改造建议并致谢，暂无继续委托或付费请求';
    result.limitations?.push('只能确认曾咨询，不能认定仍需服务');
  }
  if (!result.exclusions.length && c.semantic) result.semantic = c.semantic;
  return result;
}

// Saved Harta evidence and the live platform reader use the same thread contract.
export function savedComment(s) {
  const source=s.sourceType==='search_summary' && !s.searchVerification ? 'summary' : 'live';
  return {id:s.recordId||s.id,source,platform:s.platform,noteId:s.workId,parentId:s.parentRecordId,
    authorId:s.authorId,body:s.text||'',createdAt:s.publishedAt,signal:s};
}
export function assessSavedSignal(s,work,signals,now=Date.now()){
  const thread=!s.workId ? [] : signals.filter(row=>row.customerId===s.customerId && row.workId===s.workId &&
    row.sourceType!=='request_post' && isRealEvidence(row)).map(savedComment);
  return assessComment(savedComment(s),work && {...work,body:work.description},now,thread);
}
