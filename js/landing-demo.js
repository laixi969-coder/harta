// Public examples are fixed, independent of authentication, data sources and billing.
const examples = [
  [
    {
      "quote": "杭州拱墅，橱柜想换拉篮，能单独改吗？",
      "title": "先问一句，再决定要不要跟进",
      "reason": "区域和项目明确。还需核对柜体条件和下一步意愿，先列为待核实。",
      "reply": "你想更换的是拉篮本身，还是连滑轨一起换？先看旧柜的安装空间，再判断能不能单换。",
      "topic": "旧橱柜不想全拆，能只换拉篮吗？",
      "support": "门铰链的位置、柜内净宽和滑轨安装示意。缺少实测尺寸时，不承诺一定能换。",
      "note": "旧拉篮坏了，先别急着拆柜。打开柜门，把拉篮拉到最外面，看它会不会蹭到铰链。\n\n量一下柜内最窄处，再量柜门打开后的通道宽度。换同样标称尺寸的拉篮，也要核对新滑轨的安装要求。",
      "video": "开头　把拉篮拉到铰链旁边，定格。\n“想只换拉篮？先看看这里会不会卡住。”\n\n第二镜　分别量柜内最窄处和门打开后的通道。\n\n收尾　把两组尺寸写在纸上，对照新滑轨的安装图。"
    },
    {
      "quote": "明明量过了，盒子放进去怎么还关不上门？",
      "title": "先解答问题，暂不建档",
      "reason": "对方描述了使用困扰，还没有提出上门或购买需求。可以把这个常见问题整理成一篇实用笔记。",
      "reply": "先把盒子往远离铰链的方向挪一点，轻轻试关门。要是还会卡，再看看盒盖和把手有没有凸出来。",
      "topic": "盒子放得进，柜门为什么关不上？",
      "support": "用实际柜门和铰链照片说明干涉位置。还没确认原因时，保留其他可能。",
      "note": "盒子明明比柜子窄，关门时却总被顶回来。先把盒子拿出来，看看铰链合上时占了哪块地方。\n\n把盒子往旁边挪，再轻轻试关。要是能关上，重新量一遍避开铰链后的净宽。还关不上？再算上盒盖和把手突出来的深度。",
      "video": "开头　盒子放进去，门还留着一条缝。\n“尺寸明明没错，怎么关不上？”\n\n第二镜　拿走盒子，近拍铰链合拢时的位置。\n\n收尾　用尺量出可用净宽，把盒子挪开铰链，试关柜门。"
    },
    {
      "quote": "我们也做全屋定制，欢迎来店里看样。",
      "title": "同行自荐，建议排除",
      "reason": "评论在介绍对方自己的服务，没有表达采购或改造需要。留在来源记录里，便于日后复核。",
      "reply": "不建立销售跟进，不当作客户提问。"
    }
  ],
  [
    {
      "quote": "这款帆布包能放下 14 寸电脑吗？明天出差用。",
      "title": "先核对尺寸和到货要求",
      "reason": "用途和时间都很明确。屏幕尺寸推不出机身尺寸，配送时效也还没有核实。",
      "reply": "你的电脑长宽各是多少？带保护套的话，量一下套子的外沿。我先对照包口和内袋的实测尺寸，再帮你查配送时间。",
      "topic": "买通勤包，电脑放得进就够了吗？",
      "support": "需要包口和内袋的实测数据，避免承诺未经确认的机型适配或配送时间。",
      "note": "把电脑装进平时用的保护套，量最长边和最宽处。再对照包口拉链完全打开后的长度和内袋的可用宽度。\n\n最后试试装上充电器还能不能轻松拉上拉链。别只看商品页标的外部尺寸。",
      "video": "第一镜　电脑塞进包，却拉不上拉链。\n第二镜　量保护套外沿，镜头移到拉链两端。\n收尾　装入充电器，展示拉链能否合上。"
    },
    {
      "quote": "肩带老往下滑，怎么背舒服点？",
      "title": "先解决使用问题",
      "reason": "有使用困扰，未表达更换或购买意愿。适合做一篇实用教程。",
      "reply": "是空包就会滑，还是装电脑后才滑？可以先试着把重物放在靠身体的一侧，再调短一点肩带，看看有没有变化。",
      "topic": "通勤包肩带总滑？试试这样装",
      "support": "同一个包、同一组物品，用不同摆放方式拍摄，避免把个人感受当作普遍结论。",
      "note": "背同一个包，空着没事，装完东西就滑？先别急着买新肩带。\n\n把较重的物品移到靠身体的一侧，再把肩带调短一档。用同样的步速走一段，看看哪种方式更适合自己。",
      "video": "第一镜　走两步就要扶一下肩带。\n第二镜　俯拍包内，把重物移到靠身体的一侧。\n收尾　调整肩带，走同一段路对比。"
    },
    {
      "quote": "箱包源头工厂，承接批量定制。",
      "title": "同行自荐，建议排除",
      "reason": "对方在提供生产服务，没有表达购买通勤包的意愿。",
      "reply": "不建立销售跟进，不当作客户提问。"
    }
  ]
];

// Local User Timing events carry no comment text, account identifier or visitor ID.
const demo = document.querySelector('#try-harta');
function markOnce(stage) {
  const name='harta:'+stage;
  if (!performance.getEntriesByName(name,'mark').length) performance.mark(name);
}
if (!demo.closest('[hidden]:not(#try-harta)') && !['#login','#form'].includes(location.hash)) markOnce('landing');
demo.addEventListener('click', event => {
  if(event.target.closest('button'))markOnce('demo');
});
demo.addEventListener('change', () => markOnce('demo'));
const industry = demo.querySelector('select');
const choices = [...demo.querySelectorAll('[data-comment]')];
const modes = [...demo.querySelectorAll('[data-example]')];
const result = demo.querySelector('[data-result]');
const leadStory = document.querySelector('[data-sample=lead]');
const videoStory = document.querySelector('[data-sample=video]');
let index = 0;
let mode = 'lead';

function render() {
  const group = examples[industry.selectedIndex];
  const item = group[index];
  choices.forEach((button, i) => {
    button.setAttribute('aria-pressed', String(i === index));
    button.querySelector('span').textContent = group[i].quote;
  });
  for (const button of modes) button.setAttribute('aria-pressed', String(button.dataset.example === mode));
  leadStory.querySelector('blockquote').textContent = item.quote;
  leadStory.querySelector('h3').textContent = item.title;
  leadStory.querySelector('p').textContent = item.reply;
  videoStory.querySelector('small').textContent = item.topic ? '短视频脚本示例' : '选题判断';
  videoStory.querySelector('h3').textContent = item.topic || '这条评论不适合做选题';
  videoStory.querySelector('p').textContent = item.video || item.reason;
  videoStory.querySelector('a').textContent = item.topic ? '查看图文选题 ↑' : '换一条评论 ↑';
  const lead = mode === 'lead';
  result.querySelector('h3').textContent = lead ? item.title : item.topic || '这条评论不适合做选题';
  result.querySelector('[data-reason]').textContent = lead ? item.reason : item.support || '没有客户提问，不能把广告当成需求证据。';
  result.querySelector('small').textContent = lead && item.topic ? '回复草稿' : !item.topic ? '处理建议' : mode === 'note' ? '小红书笔记示例' : '拍摄脚本示例';
  result.querySelector('[data-copy]').textContent = (lead ? item.reply : item[mode]) || item.reply;
  demo.querySelector('[data-next]').textContent = !item.topic ? '换条评论' : lead ? '看怎么写成笔记' : mode === 'note' ? '看短视频脚本' : '返回跟进判断';
}
industry.addEventListener('change', () => {
  index = 0;
  render();
});
choices.forEach((button, i) => button.addEventListener('click', () => {
  index = i;
  render();
}));
modes.forEach(button => button.addEventListener('click', () => {
  mode = button.dataset.example;
  render();
}));
demo.querySelector('[data-next]').addEventListener('click', () => {
  if (examples[industry.selectedIndex][index].topic) mode = {lead:'note', note:'video', video:'lead'}[mode];
  else { index = 0; mode = 'lead'; }
  render();
  if (result.getBoundingClientRect().top < 0) result.scrollIntoView({block:'center'});
});
for (const story of [leadStory, videoStory]) {
  story.querySelector('a').addEventListener('click', () => {
    mode = story === videoStory && examples[industry.selectedIndex][index].topic ? 'note' : 'lead';
    render();
    (mode === 'note' ? modes[1] : choices[index]).focus({preventScroll:true});
  });
}
render();
demo.hidden = leadStory.hidden = videoStory.hidden = false;
document.querySelector('.demo-link').hidden = false;
if (location.hash === '#try-harta') demo.scrollIntoView({behavior:'instant'});
