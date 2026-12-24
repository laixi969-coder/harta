// A shared editorial method, not a prediction model or a mandatory template.
export const CONTENT_METHOD_VERSION = 'harta-editorial-v4';
export const CONTENT_METHOD = `# Harta 内容方法：处境 → 切口 → 兑现 → 承接 → 验证
处境：谁在什么时刻想得到什么？辨清购买者和使用者。想表达心意、审美认同、好玩或避开麻烦都可能驱动选择。原话只证明表达，行为另核；推断留作假设。
切口：用一个看得见的物件、动作或取舍表现愿望或难处。删掉换个商家也能说的自夸。标题、封面和开头兑现同一理由，不编冲突或证言。
兑现：尽快给读者能使用的判断、步骤或观察；关键结论给出真实依据和适用边界。短视频让画面与口播互相补充，图文逐页推进，长文分层回答，信息流首屏兑现广告承诺。
承接：只给一个读者可做的下一步。核对同款、条件和结果。事后凭据不能证明事前必要，改进建议不能写成现有服务。资料没提及不等于商家没有或未公布。
验证：按平台、内容形式和目标分别记录可观察指标及统计窗口，提出一次只改变一个关键因素的测试假设；没有可比数据时保持待验证，不声称因果或承诺流量成交。
采用用户实际会说的句子和称呼习惯，遵守已确认的表达边界。把店名拿掉后，读者仍应能指出一处具体做法、可见细节或取舍。业务资料有例外时保留条件，不为制造差异虚构经历。相同问题、相同答案、相同操作只交付一次。不要把这套方法当作固定格式或硬凑互动和咨询。`;

// Entry, distribution, platform, format and job are independent decisions.
// These are editorial hypotheses, not platform rules or proof of performance.
export function contentApproach({entry='',distribution='',platform='',format='',goal='',job=''}={}) {
  const lines=[];
  if(entry==='feed')lines.push(distribution==='paid'?'信息流·付费：首屏让适合的人识别问题与可兑现价值；素材、落地承接与下一步保持一致。不要凭空编造优惠、投放数据或落地页。':distribution==='mixed'?'信息流·兼用：先给独立价值，同时写清可兑现的承接；付费与自然场景的实际素材及表现分别验证。':distribution==='natural'?'信息流·自然：陌生读者无需背景也能理解首屏，并迅速得到独立价值；不要假设已发生付费投放。':'信息流：传播用途未记录，先保证陌生读者能理解内容，不推断是否投放。');
  if(platform==='小红书')lines.push(format==='image'?'小红书·图文：标题补足具体场景，封面抓住单一问题；每页推进一个判断或动作，正文补全条件和依据，避免页页重复。':format==='video'?'小红书·视频：标题与封面互补，开头让目标读者认出问题；用可拍的过程或对照兑现内容，正文补充必要条件。':'小红书：突出具体场景和有用的判断，标题与封面互补；按实际形式交付。');
  if(platform==='抖音')lines.push(format==='image'?'抖音·图文：封面先让读者理解问题；连续页面形成清晰的前后关系，单页文字可读，结尾给一个符合目标的动作。':format==='video'?'抖音·视频：首个镜头和第一句话呈现具体问题或动作，中段用可拍的演示回答，口播、字幕和镜头一致；收口只给一个可兑现动作。':'抖音：先呈现具体问题或动作，依据实际图文或视频形式组织内容。');
  const task=job||goal;
  if(['traffic','reach','spread'].includes(task))lines.push('本篇偏流量／传播：从熟悉的小场景多给一个有用发现，读者自行核对即可，不强求私信或留资，不保证播放。'+(task==='spread'?'说明谁愿意转给谁、对方为何需要。给一处能被转述、照做或引发共鸣的具体细节，用同账号、同窗口的分享表现验证。':''));
  else if(task==='sales'||(task==='convert'&&goal==='sales'))lines.push('本篇偏成交：用一处确有的差异，演示相对普通做法或沿用旧方案，谁能得到什么、谁反而不方便。让读者在决定前试选一次。价格、优惠、库存、交付与购买入口须有依据。');
  else if(['lead','leads','divert','convert'].includes(task))lines.push('本篇偏线索／咨询：先回答决定前最关键的问题，让适合的人知道在同意前找谁看什么、怎么判断。证据缺失就教读者核对，不代商家承诺，不用恐惧催单。');
  else if(task==='reach_leads')lines.push('本篇兼顾流量与线索：先提供可独立使用的信息，再自然连接真实服务边界；播放与有效线索分开记录，不以一项推断另一项。');
  if(!lines.length)return '平台、形式或本篇任务未标明时，不自行推断；以用户明确选择与资料为准。';
  return '# 本篇编辑侧重（用于假设与制作，非平台算法或效果保证）\n'+lines.join('\n');
}
