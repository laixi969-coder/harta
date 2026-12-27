import { isRealEvidence } from './evidence-kind.js';

const normalize = value => String(value || '').normalize('NFKC').trim().toLowerCase();
const items = rows => [...new Set(rows.map(s=>s.trim()).filter(s=>s && s.length<=80))].slice(0,30);
const split = value => String(value || '').split(/[、，,；;。/\n]+/).map(s=>s.trim()).filter(Boolean);
const excludedPrefix = /^(?:我们|本店|公司)?(?:暂时|目前|暂)?(?:不接|不做|不承接|不提供|不支持)[：: ]*/u;
const servicePrefix = /^(?:我们|本店|公司)?(?:只|仅|主要)?(?:主营|专做|做|提供|接单|承接|专注于?|可做|支持|开设)[：: ]*/u;
const locationPrefix = /^(?:我们|本店|本公司|公司)?(?:目前)?(?:只|仅|主要)?在([\p{Script=Han}、/]{2,20}?)(?=提供|承接|主营|专做|做|开设)/u;
const serviceList = value => split(value).flatMap(t=>t.split(/(?<=.{2})(?:和|以及|与)(?=.{2})/u));
const generic = /^(?:未分类|其他行业|其他|服务|产品|业务|不限|待确认|待补充|全国|线上|本地)$/u;

// Suggestions are local to this business. They are not confirmed terms and
// cannot authorize outreach, reject a person or count as a qualification.
export function inferBusinessScope(customer={}, acquisition={}) {
  const areas=split(customer.city).flatMap(s=>s.split(/\s+/));
  const limitedAreas=[];
  const services=(acquisition.products||[]).filter(p=>p.customerId===customer.id &&
    p.status==='active' && isRealEvidence(p) && p.name).map(p=>p.name);
  const excluded=[];
  for(const [field,material] of [['pitch',customer.pitch],['sales',customer.salesMaterial]]){
    for(let clause of String(material||'').split(/[，,；;。\n]/)){
      clause=clause.trim();
      const local=locationPrefix.exec(clause);
      if(local){
        const targets=/(?:只|仅)在/u.test(local[0])?limitedAreas:areas;
        targets.push(...serviceList(local[1]));
        clause=clause.slice(local[0].length);
      }
      const region=/^(?:只接|仅接|限于|服务地区|服务区域|服务城市)[：: ]*(.+)$/u.exec(clause)?.[1];
      if(region && serviceList(region).every(t=>areas.includes(t)||t.endsWith('市')||t.match(knownPlace)?.[0]===areaKey(t))){
        limitedAreas.push(...serviceList(region));
        continue;
      }
      // Sales notes may include customer quotes, pricing and examples.
      // Only a direct statement about what we do or do not offer is a hint.
      if(field==='sales' && !servicePrefix.test(clause) && !excludedPrefix.test(clause))continue;
      let omit=false;
      for(const term of serviceList(clause)){
        if(excludedPrefix.test(term))omit=true;
        else if(servicePrefix.test(term))omit=false;
        const subject=term.replace(omit?excludedPrefix:servicePrefix,'').replace(/(?:服务|业务)$/u,'');
        if(subject.length>=2 && subject.length<=24 && !/[?？!！]|不接|不做|不承接|不提供|不支持|不含|\d{6}|\d\s*[元折%]/.test(subject))
          (omit?excluded:services).push(subject);
      }
    }
  }
  if(customer.hunt)services.push(customer.hunt);
  return {areas:items(limitedAreas.length?limitedAreas:areas), services:items(services.filter(t=>!generic.test(t)&&!excluded.includes(t))), excluded:items(excluded)};
}

export function businessScopeFor(acquisition, customer) {
  return acquisition.businessScopes?.find(s=>s.customerId===customer.id) || inferBusinessScope(customer,acquisition);
}

// Only the buyer's words are evidence. Neither IP location nor the creator's
// city or search term is a delivery address. Unknown places stay unclassified.
const provinceCities = {
  河北:'石家庄',山西:'太原',辽宁:'沈阳 大连',吉林:'长春',黑龙江:'哈尔滨',
  江苏:'苏州 南京 无锡 常州 南通',浙江:'杭州 宁波 温州 嘉兴 绍兴 金华 湖州 台州 丽水 衢州 舟山',
  安徽:'合肥',福建:'厦门 福州 泉州',江西:'南昌',山东:'济南 青岛',河南:'郑州',湖北:'武汉',湖南:'长沙',
  广东:'广州 深圳 东莞 佛山 珠海 中山 惠州',海南:'海口 三亚',四川:'成都',贵州:'贵阳',云南:'昆明',
  陕西:'西安',甘肃:'兰州',青海:'西宁',台湾:'台北',内蒙古:'呼和浩特',广西:'南宁',西藏:'拉萨',宁夏:'银川',新疆:'乌鲁木齐'
};
const provinceOf = new Map(Object.entries(provinceCities).flatMap(([province,names])=>names.split(' ').map(city=>[city,province])));
const places=['北京','上海','天津','重庆','香港','澳门',...Object.keys(provinceCities),...provinceOf.keys()];
const street='路|大街|街道|大道|[东西南北]路';
const streetStart=new RegExp('^(?:'+street+')','u');
const knownPlace=new RegExp('(?:'+places.join('|')+')(?!'+street+')','gu');
const explicitCity = /(?:^|[，,。；;、/\s]|地址|地点|位置)(?:我家在|我在|人在|坐标|地址|送到|寄到|位于|来|去|到|是|不在|不是|不去|不来)?[:： ]*([\u4e00-\u9fff]{2,6})(?<![上超夜城集菜])市(?!场)/gu;
const anywhere = /^(?:全国(?:各地|范围)?|不限(?:地区|城市)?|线上|全球|全网)$/u;
const areaKey = area=>normalize(area).replace(/(?:全市|市区|市|全省|省)$/u,'');
function mentioned(text,term,qualifies){
  for(let at=text.indexOf(term);at>=0;at=text.indexOf(term,at+term.length)){
    if(/(?:不(?:在|是|用|要|做|需要|考虑|打算|想|接|提供|承接)?|并非)(?:做|安装|装|更换|换|维修|修|去|来|到)?$/u.test(text.slice(Math.max(0,at-5),at)))continue;
    if(!qualifies||qualifies(at))return true;
  }
  return false;
}
// Both “换滑轨” and “滑轨可以单独换吗” mention a replacement.
// A bare mention of a slide is weaker evidence than the requested operation.
const operations=/^(更换|安装|定制|维修|翻新|改造|清洗|改装|换|修|装(?!修))|(?:安装|定制|维修|翻新|改造|更换|清洗|改装|培训|课程)$/u;
function serviceTerms(terms=[]){
  const full=terms.map(normalize).filter(Boolean);
  const parts=full.map(term=>{
    const name=term.replace(/^上门|服务$/gu,'');
    const operation=name.match(operations)?.[0]||'';
    const noun=name.replace(operations,'');
    // Only the operation from the fixed list above enters these expressions.
    // Don't join an unrelated repair and an appliance from separate clauses.
    const verb=({更换:'更?换',换:'更?换',维修:'(?<!装)维?修',修:'(?<!装)维?修',安装:'安?装(?!修)',装:'安?装(?!修)'})[operation]||operation;
    const before=verb && new RegExp(verb+'(?:一下|一个|个|旧|新)?$','u');
    const after=verb && new RegExp('^(?:能不能|能否|能|可以|想|要|请问|怎么|单独|上门|需要|想要){0,3}'+verb,'u');
    return {noun,before,after};
  }).filter(({noun})=>noun.length>=2&&!generic.test(noun));
  return text=>{
    const term=full.find(t=>mentioned(text,t));
    if(term)return {term,complete:true};
    const references=parts.filter(p=>mentioned(text,p.noun));
    const both=references.find(p=>p.before&&mentioned(text,p.noun,at=>
      p.before.test(text.slice(Math.max(0,at-6),at))||p.after.test(text.slice(at+p.noun.length))));
    return {term:(both||references[0])?.noun,complete:Boolean(both)};
  };
}

export function demandScopeMatcher(acquisition, customer) {
  const scope=businessScopeFor(acquisition, customer);
  const confirmed=acquisition.businessScopes?.includes(scope);
  const regions=scope.areas||[];
  const areas=regions.some(s=>anywhere.test(normalize(s)))?[]:regions.map(areaKey).filter(Boolean);
  // Adding a district to a city must not turn off the city check. A district
  // by itself does not identify a city, so keep unfamiliar locations unknown.
  const named=areas.flatMap(area=>area.match(knownPlace)||[]);
  const checkCity=areas.length>0 && (named.length>0 || regions.every(s=>s.endsWith('市')));
  // 杭州 accepts “浙江杭州” but does not cover all of 浙江 unless explicitly listed.
  const provinces=areas.filter(area=>Object.hasOwn(provinceCities,area));
  const allowed=new Set([...areas,...named,...named.map(city=>provinceOf.get(city)).filter(Boolean)]);
  for(const province of provinces)for(const city of provinceCities[province].split(' '))allowed.add(city);
  const services=scope.services||[];
  const accepted=serviceTerms(services),excluded=serviceTerms(scope.excluded);
  return raw=>{
    const text=normalize(raw);
    const omit=excluded(text);
    if(omit.complete)return {review:true,reason:'原话提到'+(confirmed?'不承接项目':'资料中的限制')+'「'+omit.term+'」，请核对'};
    const local=areas.find(area=>mentioned(text,area,at=>!streetStart.test(text.slice(at+area.length))));
    const {term:service,complete}=accepted(text);
    if(checkCity){
      const cities=text.match(knownPlace)||[];
      // An unfamiliar 市 can be compared to another city but not to a province.
      if(!provinces.length)for(const [,location] of text.matchAll(explicitCity)){
        const name=location.replace(/^.*省/u,'');
        if(name && !name.match(knownPlace))cities.push(name);
      }
      const city=cities.find(s=>!allowed.has(s) && mentioned(text,s));
      if(city)
        return {review:true,reason:'原话提到「'+city+'」，与'+(confirmed?'服务地区':'资料城市')+'「'+areas.join('、')+'」不同，请核实服务地点'};
    }
    if(!service && !local)return {tier:0,reason:services.length&&areas.length?'项目和服务地点待核实':areas.length?'服务地点待核实':services.length?'项目待核实':''};
    const facts=[service&&(complete?'项目':'相关词')+'「'+service+'」',local&&'地区「'+local+'」'].filter(Boolean);
    if(services.length&&!service)facts.push('项目待核实');
    if(areas.length&&!local)facts.push('服务地点待核实');
    if(service&&!complete)facts.push('具体项目待核实');
    // Within each local / unknown area group, a matched action wins ties.
    const tier=service?(local?4:2)+Number(complete):local&&!services.length?1:0;
    // A noun alone can rank a lead for review. Reusing an old query requires
    // the actual service, including its action when the business names one.
    return {tier,matchedProject:complete,
      reason:'原话提到'+facts.join('，')+(confirmed?'':'（按业务资料推测）')};
  };
}
