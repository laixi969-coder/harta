import { beforeEach, describe, expect, it, vi } from 'vitest';
const { chatMock, researchMock } = vi.hoisted(() => ({ chatMock: vi.fn(), researchMock: vi.fn() }));
vi.mock('./llm.mjs', () => ({ chat: chatMock, llmReady: () => true }));
vi.mock('./content-review.mjs', () => ({ reviewContentFacts: async () => [] }));
vi.mock('./content-planning.mjs', () => ({ buildCreativePlan: async () => ({ platform: ['小红书','抖音','视频号'].includes(raw.platform) ? raw.platform : '小红书', candidates: [0,1,2].map(i => ({ id: `C${i+1}` })), selected: [0,1,2].map(i => ({ candidateId: `C${i+1}`, reason: '具体问题值得先发' })), assets: [] }) }));
vi.mock('./research.mjs', () => ({ buildResearch: researchMock, researchBrief: (c) => JSON.stringify({ direction: c.growthDirection, research: c.research }) }));
vi.mock('./check.mjs', () => ({ checkPack: () => ({ redline: [], sensitive: [], length: [], quality: [] }), checkRedline: () => [], checkSensitiveFields: () => [], checkLength: () => [] }));
const { generateTodayDrop, rewriteOrganicPost } = await import('./generate.mjs');
const customer = { id: 'c1', name: '客户', hunt: '家装', pitch: '旧屋改造', growthDirection: '吸引重视品质的客户' };
let raw;
beforeEach(() => {
  const topics=[
    ['旧柜换拉篮怎么量','铰链占了多少宽度','拉篮先量铰链内侧净宽，再看柜门开到头时是否碰到把手。'],
    ['合同约定工期怎么数','周末算在工期里吗','约定工期前，让施工方标出停工日，核对自然日和工作日的差别。'],
    ['翻新报价别漏看清运','旧柜拆完谁运走','问清拆旧费是否含搬下楼和运走，分开报价时把两笔都记下。'],
  ];
  raw = { title: '改造前的三个问题', gate: '按需求假设生成', platform: '小红书', rationale: '按需求研究选择', items: topics.map(([title,cover,body],i) => ({ candidateId: `C${i+1}`, purpose: `问题${i}`, cover, coverLayout:'大字靠左，现场细节在右，边缘留白', title, body, growth: { role: '回答咨询前疑虑', hookReason: title, actionReason: '转给装修搭档共同核对现场条件', hypothesis: '具体问题能否带来分享或咨询有待发布验证' }, visual: '拍摄现场细节', reason: '从需求开始' })) };
  raw.items.forEach((item, i) => { item.brief = { audience: '准备改造旧屋的业主', question: `改造问题${i}`, takeaway: '知道应先核对哪些条件', evidence: '客户提供旧屋改造业务信息，具体现场尚未知', nextStep: '先核对自家现场条件', sourceIds: [] }; });
  chatMock.mockReset().mockImplementation(async () => JSON.stringify(raw));
  researchMock.mockReset().mockResolvedValue({ checkedAt: '2026-09-21', status: 'knowledge', warnings: ['未配置外部查询'], strategy: { platform: '小红书' } });
});
describe('零投流主生成流程', () => {
  it('研究进入生成，三篇完整小红书内容按序交付，旧反馈不决定方向', async () => {
    const pack = await generateTodayDrop(customer, { anything: 'dead' }, { material: '真实业务附件' });
    expect(researchMock.mock.calls[0][0].sourceMaterial).toBe('真实业务附件');
    const prompt = chatMock.mock.calls[0][0].user;
    expect(prompt).toContain('处境 → 切口 → 兑现 → 承接 → 验证');
    expect(prompt).toContain(customer.growthDirection);
    expect(chatMock.mock.calls[0][0].system).toContain('不是机构准入、资质或法律审核机构');
    expect(prompt).toContain('真实业务附件');
    expect(prompt).not.toContain('anything');
    expect(pack.origin.mode).toBe('organic');
    expect(pack.contentMethod.version).toBe('harta-editorial-v5');
    expect(Object.values(pack.copies).flat()).toHaveLength(3);
    expect(pack.shells.小红书).toHaveLength(3);
    expect(pack.shells.小红书[0].body).toBe(raw.items[0].body);
    expect(pack.execution.map((i) => i.order)).toEqual([1, 2, 3]);
    expect(pack.research.status).toBe('knowledge');
  });
  it.each(['抖音','视频号'])('%s独立交付发布文案、口播与拍摄信息', async (platform) => {
    raw.platform = platform;
    raw.items.forEach(i=>Object.assign(i,{hook:i.cover,shots:`0-3秒｜近景｜${i.title}\n3-20秒｜纸面核对｜${i.body}\n20-30秒｜人物｜说明下一步`,cta:'可以先确认现场情况'}));
    const pack = await generateTodayDrop(customer);
    expect(pack.shells[platform][0].title).toBe(raw.items[0].title);
    expect(pack.shells[platform][0].body).toBe(raw.items[0].body);
    expect(pack.shells[platform][0].shots).toContain('3-20秒');
    expect(pack.shells[platform][0].hook).toBeTruthy();
    expect(pack.origin.deliveryVersion).toBe(4);
  });
  it('超20字标题退回模型修正，不截断交付',async()=>{
    const bad=structuredClone(raw);bad.items[0].title='字'.repeat(21);
    chatMock.mockResolvedValueOnce(JSON.stringify(bad));
    const pack=await generateTodayDrop(customer);
    expect(chatMock.mock.calls[1][0].user).toContain('21字，最多20字');
    expect(pack.shells.小红书[0].title).toBe(raw.items[0].title);
  });
  it.each(['title','cover','coverLayout'])('拒绝持续缺少%s的稿件',async field=>{
    delete raw.items[0][field];
    await expect(generateTodayDrop(customer)).rejects.toThrow('没出成');
  });
  it('标题按保守字符计数，英文和标点不能绕过20字',async()=>{
    raw.items[0].title='HPV'+ '字'.repeat(17)+'？';
    await expect(generateTodayDrop(customer)).rejects.toThrow('21字');
  });
  it('视频只有一段正文，没有分镜不能交付',async()=>{
    raw.platform='视频号';
    await expect(generateTodayDrop(customer)).rejects.toThrow('分镜');
  });
  it('拒收将投放产品当发布平台和重复旧内容', async () => {
    raw.platform = '巨量信息流';
    await expect(generateTodayDrop(customer)).rejects.toThrow('内容主平台');
    raw.platform = '小红书';
    await expect(generateTodayDrop({ ...customer, drops: [{ copies: { 旧: [raw.items[0].body] } }] })).rejects.toThrow('重复');
  });
  it('主入口把需求原话和核对后的答案送入写作，业务快照保留原始资料',async()=>{
    const source={title:'核对净宽',question:'盒子放进去为什么关不上门？',evidence:[{quote:'盒子放进去为什么关不上门？'}],answerEvidence:[{id:'a',origin:'自家测量表',quote:'测量铰链内侧的可用净宽。'}]};
    const pack=await generateTodayDrop({...customer,reviewedProblem:source});
    expect(chatMock.mock.calls[0][0].user).toContain(source.evidence[0].quote);
    expect(researchMock.mock.calls[0][0].factCards).toContainEqual(expect.objectContaining({status:'confirmed',text:source.answerEvidence[0].quote}));
    expect(pack.businessSnapshot.factCards).toEqual([]);
  });
  it('不传material时保留客户已有sourceMaterial，并保存每篇创作依据', async () => {
    const pack = await generateTodayDrop({ ...customer, sourceMaterial: '已读附件明确只做厨房改造' });
    expect(researchMock.mock.calls[0][0].sourceMaterial).toContain('只做厨房改造');
    expect(chatMock.mock.calls[0][0].user).toContain('只做厨房改造');
    expect(pack.execution[0].brief).toEqual(raw.items[0].brief);
  });
  it('历史去重采用平台正文的用户改稿，并自动重试而不让用户再点一次', async () => {
    const bad = structuredClone(raw);
    bad.items[0].body = '用户改过的厨房布局建议。';
    chatMock.mockResolvedValueOnce(JSON.stringify(bad));
    const pack = await generateTodayDrop({ ...customer, drops: [{ origin: { mode: 'organic' }, copies: { 旧: ['旧原稿'] }, shells: { 小红书: [{ body: '旧原稿' }] }, edits: { '小红书|0|body': { now: '用户改过的厨房布局建议！' } } }] });
    expect(chatMock).toHaveBeenCalledTimes(2);
    expect(chatMock.mock.calls[1][0].user).toContain('与历史内容重复');
    expect(pack.shells.小红书[0].body).toBe(raw.items[0].body);
    expect(pack.origin.repairs).toContainEqual(expect.objectContaining({ was: bad.items[0].body, now: raw.items[0].body }));
  });
  it('缺少读者收益或引用虚构来源时必须修正', async () => {
    const bad = structuredClone(raw);
    bad.items[0].brief.takeaway = '';
    bad.items[0].brief.sourceIds = ['S999'];
    chatMock.mockResolvedValueOnce(JSON.stringify(bad));
    const pack = await generateTodayDrop(customer);
    expect(chatMock.mock.calls[1][0].user).toContain('读者得到什么');
    expect(chatMock.mock.calls[1][0].user).toContain('不存在的来源');
    expect(pack.execution[0].brief.sourceIds).toEqual([]);
  });
  it('缺省引用列表按无引用处理，不浪费一次完整改写，也不补造证据', async () => {
    delete raw.items[0].brief.sourceIds;
    const pack = await generateTodayDrop(customer);
    expect(chatMock).toHaveBeenCalledTimes(1);
    expect(pack.execution[0].brief.sourceIds).toEqual([]);
  });
});

describe('增长目标与单篇生成', () => {
  it.each(['reach','reach_leads','spread','leads','sales'])('目标%s进入提示词和批次快照',async growthGoal=>{
    const pack=await generateTodayDrop({...customer,growthGoal,growthCriteria:'观察本批实际结果'});
    expect(chatMock.mock.calls[0][0].user).toContain(`（${growthGoal}）`);
    expect(pack.origin).toMatchObject({goal:growthGoal,criteria:'观察本批实际结果'});
    expect(pack.execution[0].growth.hypothesis).toBeTruthy();
  });
  it('缺少增长假设也会退回修订',async()=>{
    delete raw.items[0].growth.hypothesis;
    await expect(generateTodayDrop(customer)).rejects.toThrow('待验证假设');
  });
  it('单篇重写只请求一篇，返回候选不修改旧批次，重新保存创作依据',async()=>{
    const pack=await generateTodayDrop({...customer,growthGoal:'reach',creationEntry:'feed',distributionIntent:'paid'}), before=structuredClone(pack);
    chatMock.mockReset().mockResolvedValue(JSON.stringify({item:{...raw.items[0],body:'改写后先观察结构和图纸，再与专业人员确认施工条件。'}}));
    const result=await rewriteOrganicPost(pack,customer,{platform:'小红书',index:0,instruction:'开头具体一点'});
    expect(chatMock).toHaveBeenCalledTimes(1);expect(chatMock.mock.calls[0][0].user).toContain('（reach）');
    expect(chatMock.mock.calls[0][0].user).toContain('传播用途：付费投放');expect(result.content.body).toContain('改写后');expect(result.execution.growth).toEqual(raw.items[0].growth);expect(pack).toEqual(before);
  });
  it('旧六篇批次的第六篇仍可独立改写，不迁移或裁剪历史', async () => {
    const pack = await generateTodayDrop(customer);
    pack.origin.deliveryVersion = 3; delete pack.creationPlan;
    for (let i = 3; i < 6; i++) {
      pack.shells.小红书.push({ ...pack.shells.小红书[0], body: `历史第${i + 1}篇原文` });
      pack.execution.push({ ...pack.execution[0], order: i + 1 });
    }
    const before = structuredClone(pack);
    chatMock.mockReset().mockResolvedValue(JSON.stringify({ item: { ...raw.items[0], body: '先确认施工范围和计费方式，再核对纸上的报价数量。' } }));
    const candidate = await rewriteOrganicPost(pack, customer, { platform: '小红书', index: 5, instruction: '把问题说清楚' });
    expect(candidate.execution.order).toBe(6);
    expect(pack).toEqual(before);
    expect(pack.shells.小红书).toHaveLength(6);
  });
});

it('一键生成的上图文字和逐页制作依据分开交付，无需再生成一次',async()=>{
 for(const [i,item] of raw.items.entries())item.shots='1. 画面：卷尺量柜内，文字：'+item.cover+'\n2. 画面：第'+(i+1)+'个实物，文字：'+item.body;
 const pack=await generateTodayDrop({...customer,requestedFormat:'image'}, {});
 expect(pack.shells.小红书[0].shots).toBe(raw.items[0].cover+'\n'+raw.items[0].body);
 expect(pack.execution[0].imagePlan).toContain('卷尺量柜内');
 expect(chatMock).toHaveBeenCalledTimes(1);
});
