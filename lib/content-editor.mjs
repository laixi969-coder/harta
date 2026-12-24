import {unsupportedMeasurements,unsupportedVariants} from './reader-edit.mjs';
import {businessMaterialContext} from './content-context.mjs';
import {contentIdentity} from './content-history.mjs';
import {alike} from './quality.mjs';
import {normalizeImageDraft} from '../js/image-pages.js';

// Use text checks for unambiguous failures. The independent read compares the
// meaning of the answer, the business evidence and the creator's own examples.
const generic = /^(?:学会选择|知道怎么选|做出(?:更好|正确|合适)的选择|适合自己的才(?:是最)?好|根据(?:自身|实际)需求选择|多(?:做)?比较|有价值|值得分享|吸引人|吸引流量|增加曝光|提升转化率|引发共鸣|干货分享|有用|很实用|传播效果好|值得推荐|推荐发布|待验证|看看会不会火)$/;
export const vagueBenefit = value => generic.test(contentIdentity(value));

const same = (a,b) => Boolean(a && b && contentIdentity(a) && contentIdentity(a)===contentIdentity(b));
export function samePromise(a,b) {
  return (same(a.question,b.question) || same(a.hook,b.hook)) && alike(a.payoff,b.payoff);
}

// Never merge on the topic alone. Two useful answers to one question can coexist.
export function duplicateDraft(a,b) {
  if (alike(a.body,b.body)) return true;
  const sameOpening = same(a.title,b.title) && (same(a.cover,b.cover) || same(a.hook,b.hook));
  return sameOpening && (same(a.shots,b.shots) || same(a.brief?.takeaway,b.brief?.takeaway));
}

export function editorialIssues(item,customer) {
  const issues=[];
  const body=String(item.body || '');
  const growth=item.growth || {};
  const takeaway=item.brief?.takeaway;
  if (vagueBenefit(takeaway) || same(takeaway,item.brief?.question) || same(body,item.title))
    issues.push('读者收益只是重复问题或泛泛建议。正文要给出一个能自己核对的差别、操作或具体例子，并同步写入 takeaway。');
  // A short post is fine. It fails when every bit of advice is interchangeable
  // and no comparison, detail or check remains after removing those phrases.
  const padding=/(?:适合自己(?:的)?(?:才是?|最)?(?:重要|好)|(?:结合|考虑|根据)(?:自身|个人|实际|自己的)(?:情况|需求)|先看需求|多(?:做)?比较|多了解|理性选择|别急着定|再决定|记得转发|欢迎分享|觉得有用就转发)/g;
  if (vagueBenefit(body) || ((body.match(padding)||[]).length>=2 && contentIdentity(body.replace(padding,'')).length<14))
    issues.push('正文只有通用选购提醒。用本业务的具体对象展示怎么比较、什么情况会改变选择。');
  if ([item.reason,growth.hookReason,growth.actionReason,growth.hypothesis].some(vagueBenefit))
    issues.push('请写明本篇独有的观看理由、下一步和可以观察的结果，不能只写有价值、值得分享或吸引流量。');
  if (customer.growthGoal==='spread') {
    const reason=contentIdentity(growth.actionReason);
    if (!reason || vagueBenefit(reason) || /^(?:用户|读者|观众)?(?:愿意|想要|可以)?(?:分享|转发|转给|发给)(?:给)?(?:朋友|家人|大家|他人|更多人|有需要的人)?$/.test(reason))
      issues.push('传播理由要交代谁转给谁，以及对方拿到后能做什么。写进 growth.actionReason，正文无需索要转发。');
    if (!/分享|转发|转给|转传|转帖|转贴|shares?/i.test(growth.hypothesis || ''))
      issues.push('growth.hypothesis 请写本篇要验证的变化和可观察的分享或转发结果，不能只看播放。');
  }
  const profile=customer.creatorProfile?.fields || {};
  const pageCopy=item.hook || item.cta
    ? String(item.shots || '').split('\n').map(line=>line.split(/[|｜]/).slice(2).join(' ')).join('\n')
    : normalizeImageDraft({shots:item.shots}).shots;
  const visible=[item.title,item.cover,item.hook,body,item.cta,item.caption,pageCopy].join('\n');
  if(/厘米|毫米|公分|\d\s*(?:cm|mm)|色|釉|款/i.test(visible)){
    const material=[customer.pitch,businessMaterialContext(customer,{retrieve:false}).text].join('\n');
    for(const term of unsupportedVariants(visible,material))issues.push('「'+term+'」缺少款式差异依据，请保留可核对的条件。');
    for(const term of unsupportedMeasurements(visible,material))issues.push('尺寸「'+term+'」缺少依据，请改成可现场核对的动作。');
  }
  const prohibited=/(?:不使用|禁用|禁止使用|不要(?:使用|称呼读者|说|写|叫|用)?|不称呼读者|不用|避免使用|不说)[\s：:]*[“「『"]([^”」』"\n]+)[”」』"]/gu;
  for (const match of [profile.voice,profile.boundary].join('\n').matchAll(prohibited))
    if (visible.includes(match[1])) issues.push(`创作者已明确不用「${match[1]}」，请按其习惯换一种表达。`);
  return issues;
}
