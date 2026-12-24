// Each cue belongs to exactly one source. Never build an imaginary buyer
// by joining one person's wish to another person's budget or ordering history.
const cues=[
  ['选择条件',/(如果|要是|只要|除非|否则|不然|宁愿|宁可|才会|前提是|就不买|那就算了)/,'哪一项条件改变时，选择也会变？'],
  ['顾虑',/(怕|担心|介意|不想|不希望|麻烦|不方便|来不及|放不下|关不上|卡住|超预算)/,'什么情况会让你放弃这项选择？'],
  ['期待',/(?<![不没])(?:想让|想要|想给|希望|喜欢|纪念|留个|为了|想省|图个|愿意)/,'在什么场景下，你会觉得选对了？'],
  ['比较',/(还是|相比|区别|选哪|纠结|换成|替代|平替|更适合)/,'两个选择中，哪一点让你犹豫？'],
  ['实际限制',/(预算|以内|不超过|最迟|之前|赶得上|能不能|能否|来得及|装得下|可以.{0,10}吗)/,'哪一步需要在决定前先核实？'],
];

export function decisionClues(e){
  if(!['customer','external','own','service'].includes(e?.kind) || typeof e.quote!=='string')return [];
  const clauses=e.quote.split(/[，,。！？!?；;\n]/).map(s=>s.trim()).filter(Boolean);
  return cues.flatMap(([label,pattern,question])=>{
    const quote=clauses.find(s=>pattern.test(s));
    return quote?[{label,quote,question}]:[];
  });
}

export function decisionBrief(problem){
  if(!problem || problem.status==='explore' || !Array.isArray(problem.evidence))return '';
  const examples=problem.evidence.flatMap((e,i)=>{
    const clues=decisionClues(e);
    if(!clues.length)return [];
    return [{record:i+1,observed:clues.map(({label,quote})=>({label,quote})),verify:clues[0].question}];
  }).sort((a,b)=>b.observed.length-a.observed.length).slice(0,3);
  return examples.length?'选择一条记录，用具体动作回应其中的期待或顾虑。保留条件和否定，不拼接不同人的经历。verify 是待验证问题，不是事实、答案或必须写出的结尾。答案仅用已核对依据。\n'+JSON.stringify(examples):'';
}
