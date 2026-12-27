import { customerVoice } from './customer-voice.js';
import { serviceRequest, supplierLanguage } from './service-intent.js';
// Keep independent refusals and actual purchases in the same message.
const conditionalDecline=/(?:如果|假如|要是|倘若|万一|若是)[^。！？!?\n]{1,40}?(?:就|那)(?:算了|(?:先|暂时)?不(?:买|订|签|下单|考虑)了?)/g;
export const withoutConditionalDecision = text => text.replace(conditionalDecline,clause=>clause.replace(/(?:算了|不(?:买|订|签|下单|考虑)了?)$/,''));
export const purchaseCondition = text => withoutConditionalDecision(text)!==text;

// Remove conversational padding only. A size, deadline or booking request
// accompanying a price question must survive as a separate buying signal.
export function priceInquiry(value) {
  const text=String(value).normalize('NFKC').trim()
    .replace(/^(?:请问|问一下|想了解|一下|礼貌|这个|这款|大概|你好|您好|亲|老板|姐妹|[, ])+/, '')
    .replace(/(?:老板|姐妹|谢谢|亲|[啊呀呢吗哦?!。~,\s])+$/, '');
  return /^(?:多少钱(?:一[个件套米斤])?|什么价(?:格)?|多少一[个件套米斤]|(?:价格|费用|报价)(?:是?多少)?|求报价|求价|问价|怎么收费|怎么计费|有没有优惠|有优惠|有折扣|能便宜点?|可以便宜点?)$/.test(text);
}

// Shared by platform acquisition, saved evidence and the review queue.
export function demandLanguage(value = '', context = '') {
  const original = String(value).normalize('NFKC');
  const {own,conditional}=customerVoice(original);
  const text = own.replaceAll('，',',');
  const inquiry=serviceRequest(text,context);
  const resolved = /(?:最后|还是|决定|就|已经)(?:算了|放弃了|打消了念头)|(?:不是|并非|没有|不需要|不想|不再|无需|不打算)(?:再)?(?:求购|求租|采购|报名|预订)|(?:买过了|买完了|已完成交易|已签约|已经签约|已经成交|已经定了|已经不需要)|(?:已(?:经)?(?:租到|租好|租出|买到|收到了|收到货|报了名|报名成功|订好|约好)|(?:^|[\s,。!])已(?:收|出|结单|结束)(?=$|[\s,。!])|不再(?:需要|求购|求租)|(?:上次|当时|之前).{0,8}花了多少钱|申请退款|要求退货)|(?:已经|刚刚|刚|早就|已)(?:买到|买了|买好|购买|下单|预约|解决|找到|选好)|买好了|问题解决了|(?:^|[，,。！!\s])解决了(?:$|[，,。！!\s])|不用了|不需要了|(?:挑|选|订|定)了(?:一|另)?家(?:合适的|合适|靠谱的)?(?:医院|诊所|店|公司|机构|服务商)|(?:取消|不想|不用|不准备|不打算)(?:再|提前)?预约|预约(?:过了|好了|成功|.{0,5}(?:怎么|如何)取消)|(?:不准备|不打算|不想)做了|不买了|不想买|不打算买|不要链接|不用给.{0,2}链接|不问价|已成交|先不签了|暂不签约|(?:已经|已|决定)(?:选了?|定了?|订了?|找了?|买了?)(?:别家|其他家|另一家)/.exec(withoutConditionalDecision(text));
  // A trailing invitation to bidders differs from an unsolicited contact pitch.
  const seeking = inquiry?.priority && ['purchase','rental','commission'].includes(inquiry.kind)
    && /(?:求购|求租|采购|想找|寻找|急寻|求推荐|项目).{2,60}(?:私信我|私我)/.test(text);
  const seller = supplierLanguage(text) || (!seeking && /加我|私我|私信我/.exec(text)) || /(?:帮大家|帮你|帮您)预约|(?:^|本店|我这)支持预约(?![吗么嘛?])|预约的.{0,4}(?:找我|联系我)|看我主页|看主页|欢迎来店|源头工厂|承接批量|厂家直销|我这有(?:货|现货|售|卖|提供)|我家有(?:货|现货|售|卖|提供)|专业代办|专业承接|(?:欢迎|本店|我们店).{0,5}预约|招代理|招商加盟|有的亲|发给你链接/.exec(text);
  const reported = original.trim() && !text.trim();
  const purchasePath = /链接.{0,3}(?:给|发)(?:我|一个|个|一下)|(?:有|给|发).{0,4}链接(?:吗|么|[?？])|(?:求|蹲)个?链接|(?:在)?哪(?:里|儿)?买(?:的)?|怎么预约|如何预约|怎么买|想订|想下单|求联系方式|怎么联系|(?:在哪个|在哪家)医院|(?:约|订)(?:的)?哪家/.exec(text);
  const priceOnly = priceInquiry(text);
  const provider = /(?:有(?:没有)?(?:人|师傅|商家|团队|公司)(?:能|会|可以)?|谁能)(?:做|接单?|修|装|上门)(?:吗|么|[?？])/u.exec(text);
  const project = provider && /(?:(?:换|修|安装|翻新|定制|改造|清洗|搬运|设计|改装)[\p{L}\d]{1,16}|[\p{L}\d]{2,16}(?:更换|维修|安装|翻新|定制|改造|清洗|搬运|设计|改装))[，,。\s]*$/u.exec(text.slice(0,provider.index));
  const seekingService = project && [project[0]+provider[0]];
  const scenario = seekingService || /(?:想|要|需要|打算|能不能|能否).{0,10}(?:改造|换|改装|定制|上门|送达|安装|维修).{0,18}(?:吗|[?？]|能|可以|时间)|(?:能|可以|适合|支持).{0,8}(?:装下|放下|放进去|容纳|兼容|适配|送到|到货|上门|单独改|单独换|发货|赶上).{0,20}(?:吗|么|[?？]|今天|明天)|(?:单独|只)(?:拆换|改装|更换|维修|换).{0,10}(?:行不行|可以吗|能做吗|能接吗)|(?:有没有|求|想找|推荐).{0,14}(?:靠谱|替代|平替|换一家|师傅|能接单)|(?:换一家|找替代|求平替|求购|求助.{0,12}推荐)/.exec(text);
  const demand = scenario || purchasePath || (inquiry && [text]) || (priceOnly && [text]) || /多少钱|花多少|花了多少|求报价|报价多少|什么价|多少价|问价|价格多少|预算|费用多少|怎么收费|想买|想做|想订|想了解|准备买|准备装修|求推荐|想找|求购|需要一个|需要一套|哪里有卖|还没买|(?:看|选|去|找)(?:哪家|哪个|哪里|哪儿)|(?:有|求).{0,6}(?:推荐|靠谱)|\d+(?:\.\d+)?\s*(?:w|万|元|块).{0,8}(?:吗|么|[?？])/i.exec(text);
  const urgent = /今天|明天|这周|本周|近期|最近|下周|急需|着急|马上|急急/.exec(text);
  return { text, conditional, resolved, seller, reported, purchasePath, demand, urgent, scenario, priceOnly, inquiry };
}

export function demandTime(createdAt, now = Date.now()) {
  const time = Date.parse(createdAt);
  const valid = Number.isFinite(time) && time <= now;
  return { ageDays: valid ? Math.floor((now - time) / 86400000) : null, recent: valid && time >= now - 7 * 86400000 };
}

export function demandKeywords(business = {}) {
  const city = String(business.city || '').trim();
  const topic = String(business.hunt || business.pitch || '').trim();
  const phrases = /(?:宠物|动物)(?:医院|诊所|医疗)|兽医/.test(topic)
    ? ['宠物医院 求推荐', '猫咪绝育 多少钱', '宠物体检 怎么预约']
    : [`${topic} 求推荐`, `${topic} 怎么收费`, `${topic} 怎么预约`];
  return [...new Set(phrases.map(p => `${city} ${p}`.trim()).filter(Boolean))].map(p => p.slice(0, 100));
}

export function topicRelevant(text, keyword = '') {
  // Already-neutered adoption posts are a different need from booking neutering.
  return !(/绝育|体检|宠物医院/.test(keyword) && !/领养|收养/.test(keyword) && /领养|收养|找领养/.test(text) && !/多少钱|怎么预约|求推荐|医院推荐/.test(text));
}

// Only rank within the eligible pool. A search term is a relevance clue,
// never a reason to override a refusal, an unknown date or a business filter.
export function demandPriority(text,criteria={}){
  const plain=String(text||'').normalize('NFKC').toLowerCase();
  const terms=new Set([criteria.keyword||'',criteria.needTerms||''].flatMap(s=>s.normalize('NFKC').toLowerCase().split(/[,、\s]+/))
    .filter(s=>s.length>=2 && !/^(?:指定作品|求推荐|求链接|链接|推荐|怎么买|哪里买|怎么预约|怎么收费|多少钱|价格|想买|想要|求购|同款|咨询)$/.test(s)));
  const matched=[...terms].some(t=>plain.includes(t));
  const scenario=Boolean(demandLanguage(plain).scenario) ||
    /(?:预算.{0,8}\d|(?:宽|深|高|尺寸|口径).{0,5}\d|\d+\s*(?:厘米|毫米|cm|mm)|(?:周[一二三四五六日末]|明天|后天|月底).{0,8}(?:前|能到|能来|有空))/iu.test(plain);
  const vague=/^(?:请问|这个|这款|同款|有|可以|能不能|给我|求|蹲|发|一个|个|链接|怎么|买|哪里|吗|呀|呢|谢谢|[\s\p{P}])+$/u.test(plain);
  return {matched,scenario,vague,priority:(matched?4:0)+(scenario?2:0)+(vague?0:1)};
}

// A short follow-up can be about quantity, cost or time. Preserve the
// original question for review without promoting it to purchase intent.
export const ambiguousFollowUp = value => /多少(?:呀|啊|呢|啦|哇|哦|嘛)?\s*[?？]/u.test(value);
