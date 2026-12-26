import {beforePublication} from './outcome-context.js';
export const GROWTH_GOALS = {
  reach: { label: '目标流量', metric: 'views', strategy: '选择目标人群正在关心的具体问题；标题和开头给出继续看的理由，正文兑现信息价值。不强塞咨询。' },
  reach_leads: { label: '流量与有效线索', metric: 'qualifiedLeads', metrics:['views','qualifiedLeads'], strategy: '同时考虑目标人群愿意观看和能够产生真实咨询：围绕具体问题提供有用内容，标题和开头兑现正文价值；用有依据的服务范围与自然的咨询承接帮助适合的人继续沟通。两项结果分别观察，不承诺爆款或线索数量。' },
  spread: { label: '爆款传播', metric: 'shares', strategy: '寻找读者愿意转给特定人的实用信息或共鸣角度，写清分享理由；不得制造虚假冲突或保证爆款。' },
  leads: { label: '有效客资', metric: 'qualifiedLeads', strategy: '明确适合谁、需求与服务边界，用真实证据消除疑虑，并给可兑现的联系动作。不能用泛流量替代客资。' },
  sales: { label: '卖货成交', metric: 'orders', strategy: '围绕使用场景、选择标准、真实产品价值和购买疑虑写作；仅使用已确认的价格、优惠、购买渠道与交付承诺。' },
};
// Use only recorded outcomes. A missing denominator or a refund is not a diagnosis.
export function conversionCheck(goal, metrics={}) {
  const {views,inquiries,qualifiedLeads,orders,refunds}=metrics;
  if (goal==='sales' && refunds>0) return '已记录退款金额，先核对归因订单、统计窗口和退款原因，再决定是否复用卖点。';
  if (!['leads','reach_leads','sales'].includes(goal)) return '';
  if (goal==='sales' && orders>0) return '';
  if (goal==='sales' && orders===0 && qualifiedLeads>0) return '有有效咨询，归因订单为零。核对成交记录是否完整，再从原话找一项未解决的购买条件。';
  if(metrics.appointments>0 && metrics.visits===0)return '已有预约，记录到店为零。先核对到店登记和时间差，再核对预约前是否说清服务条件。';
  if(metrics.proofRequests>0 && qualifiedLeads===0)return '有人主动索看依据，有效咨询为零。核对索看的是哪一项，再测试能否在内容中直接示范。不能据此推断信任程度。';
  if (qualifiedLeads>0) return '';
  if (inquiries>0 && qualifiedLeads===0) return '有咨询，有效咨询为零。先核对去重口径与不适配原因，下次只测试一项服务条件是否写清。';
  if (views>0 && inquiries===0) return '有阅读或播放，记录的咨询为零。先核对咨询归因和入口是否可用，再单独测试承接方式。';
  if (views===0 && !(inquiries>0)) return '阅读或播放记录为零，先核对发布和统计窗口，暂不判断购买动机。';
  return '';
}
// Only the next experiment is adopted. A count never establishes motivation.
export function problemLearning(row) {
  if(!row?.publicationId||!row.accountId||!row.platform||!row.revision||!row.start||!row.end||!row.source||
      !['paid','natural'].includes(row.trafficSource)||beforePublication(row))return '';
  const m=row.metrics||{};
  const check=conversionCheck(row.goal,m);
  if(check)return check;
  if(m.orders>0)return '回查归因订单和退款，再用相同条件复测这一服务取舍。';
  if(m.visits>0)return '核对到店者实际确认的条件，下一篇示范其中一项。';
  if(m.appointments>0)return '回查预约时仍需确认的事项，分开记录后续到店。';
  if(m.qualifiedLeads>0)return '保留问题，换一个能亲自核对的步骤，按同口径复测有效咨询。';
  if(m.proofRequests>0)return '回看读者主动索看的具体依据，下一篇把这一步提前演示，另查有效咨询。';
  return '';
}

export const METRICS = { views: '阅读 / 播放', completedViews: '完整播放次数', completionRate: '平台完播率（%）', likes: '点赞', comments: '评论', collects: '收藏', shares: '分享', proofRequests: '信任信号 · 主动索看依据人数（去重）', inquiries: '咨询次数', qualifiedLeads: '有效客资（已去重）', appointments: '已确认预约人数（去重）', visits: '实际到店人数（去重）', orders: '归因订单数', revenue: '归因销售额（元）', refunds: '退款金额（元）', cost: '制作成本（元）' };
