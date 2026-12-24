import { acquisitionReport,rejectedReasons } from './acquisition-report.js';
import { isRealEvidence } from './evidence-kind.js';
import { contactIdentity, routes, reachableAt } from './contact-boundaries.js';
import { unansweredMessages,messageTime } from './conversation-state.js';

export function customerHub(ui){
  const {esc,form,button,field,select,area,submit,panel,stamp,anchor}=ui;
  const pages=new Map(), secrets=new Map();
  let days=7, selectedMetric;
  const metrics={newPeople:'新增客户',effective:'首次有效',won:'成交'};
  function discover(q,c){
    const {tab=q.ready.length||!q.review.length?'ready':'review',index=0}=pages.get(c.id)||{};
    const list=q[tab],offset=Math.min(index,Math.max(0,Math.ceil(list.length/10)-1))*10;
    const labels={ready:'优先核实',review:'补充判断',research:'选题线索'};
    const card=s=>{
      const snippet=s.sourceType==='search_summary';
      const source=s.url?anchor(s.url,'原文'):'';
      const review=snippet?button('raw-signal','回源核实',s.id):
        panel('verify-'+s.id,'核实原话',form('hub-verify',`
        ${s.publicationId?'<label class="cm-check"><input type="checkbox" name="publicationId" value="'+esc(s.publicationId)+'" required>已核对本账号的发布链接与评论</label>':''}
        ${select('action','核实结果',[['triage','原话真实，条件待核实'],['confirm','已核实适配，值得跟进']])}
        ${area('note','核实依据','',true,500)}${submit('保存到客户')}`,s.id));
      return `<article class="hub-item" data-candidate="${esc(s.id)}">
        <small>${esc([s.sourceLabel,s.platform,s.authorName||'身份待核实',s.publishedAt?stamp(s.publishedAt):'时间未知'].join(' · '))}</small>
        <blockquote>${esc(s.text.slice(0,800))}</blockquote>
        ${tab==='review'?`<p>${esc(s.reason)}</p>`:''}
        <div class="hub-choices">${review}${source}
        ${s.existingId?button('open-contact','已有客户',s.existingId):''}
        ${panel('reject-'+s.id,'排除',form('hub-reject',select('reason','排除原因',[['','请选择'],...rejectedReasons])+submit('保留原文并排除'),s.id))}
        <details class="hub-context" data-cm-detail="${esc(c.id+':context:'+s.id)}"><summary>更多</summary>
          <p>${esc([tab==='review'?'':s.reason,s.route].filter(Boolean).join(' · '))}</p>
          ${s.context?.map(m=>`<p>${esc(m.role)}　${esc(m.text)}</p>`).join('')||''}
          ${s.authorUrl?anchor(s.authorUrl,'主页'):''}
          ${!snippet&&s.sourceType!=='request_post'?button('raw-signal','原文与选题',s.id):''}
        </details></div>
      </article>`;
    };
    return `<section class="hub-work">
      <div class="hub-tabs" aria-label="需求分类">${Object.entries(labels).map(([k,v])=>`<button type="button" data-cm="hub-tab" data-id="${k}" aria-pressed="${k===tab}">${v} <b>${q[k].length}</b></button>`).join('')}</div>
      ${list.slice(offset,offset+10).map(card).join('')||`<div class="hub-blank"><h2>${tab==='ready'?'近 7 天暂无优先候选':'暂无'+labels[tab]}</h2><p>${tab==='ready'?'搜索求助原帖，或采集相关作品下的新评论。':'可在全部记录中回看原文。'}</p></div>`}
      <div class="acts">${offset?button('hub-page','上一页',tab+':'+(offset/10-1)):''}${offset+10<list.length?button('hub-page','下一页',tab+':'+(offset/10+1)):''}</div>
    </section>`;
  }
  function pendingReplies(contacts){
    const items=[];
    for(const {lead,blocked} of contacts.values()){
      if(blocked)continue;
      for(const m of unansweredMessages((lead.messages||[]).filter(isRealEvidence)))items.push({lead,m,at:messageTime(m)});
    }
    return items.sort((x,y)=>x.at-y.at);
  }
  function inbox(items,selected){
    if(!items.length)return '';
    const incoming=({lead,m,at})=>{
      const minutes=Math.max(0,Math.floor((Date.now()-at)/60000));
      const age=!at?'时间待核实':minutes<1?'刚刚':minutes<60?minutes+' 分钟前':minutes<1440?Math.floor(minutes/60)+' 小时前':Math.floor(minutes/1440)+' 天前';
      return `<button class="hub-incoming" type="button" data-cm="open-contact" data-id="${esc(lead.id)}" data-message="${esc(m.id)}" aria-current="${selected===lead.id}">
        <strong>${esc(lead.authorName)}</strong><small>${m.source==='openfind_inbox'&&!m.receivedAt?'同步于 ':''}${age}</small>
        <span>${esc(m.text?.slice(0,88))}</span></button>`;
    };
    return `<section class="hub-inbox"><h2>待回复 <b>${items.length}</b></h2>
      ${items.slice(0,3).map(incoming).join('')}
      ${items.length>3?panel('rest-inbox','其余 '+(items.length-3)+' 条',items.slice(3).map(incoming).join('')):''}</section>`;
  }
  function contact(l,contacts){
    const others=[...contacts.values()].map(x=>x.lead).filter(x=>x.id!==l.id);
    const same=others.filter(x=>contactIdentity(x)===contactIdentity(l));
    const peers=others.filter(x=>contactIdentity(x)!==contactIdentity(l));
    const rev=`<input type="hidden" name="revision" value="${Number(l.operationRevision||0)}">`;
    const messages=(l.messages||[]).filter(isRealEvidence);
    const pending=new Set(unansweredMessages(messages).map(m=>m.id));
    const blocked=contacts.get(l.id).blocked;
    const message=m=>`<article class="hub-message" tabindex="-1" data-message-id="${esc(m.id)}"><small>${esc(m.intake?.title||m.channel||'消息')} · ${m.direction==='inbound'?'客户来信':'已发送'} · ${m.source==='openfind_inbox'?esc(m.timeLabel||'平台时间未知')+' · 同步于 ':''}${stamp(messageTime(m))}</small>
      <p>${esc(m.text)}</p>${m.intake?`<p>授权回复${esc(m.intake.contactType||'方式')}　${esc(m.intake.contact)} ${pending.has(m.id)&&!blocked?button('hub-copy-contact','复制',m.id):''}${m.intake.preferred?' · 希望预约 '+esc(m.intake.kind==='consultation'?new Date(m.intake.preferred).toLocaleString('zh-CN'):m.intake.preferred):''}</p>`:''}
      ${pending.has(m.id)&&!blocked?panel('respond-'+m.id,'登记实际回复',form('hub-reply',rev+
        `<input type="hidden" name="messageId" value="${esc(m.id)}">`+
        area('text','已发送内容','',true)+'<label>实际回复时间<input type="datetime-local" name="sentAt" required step="1"></label>'+field('note','回复依据','',true)+
        '<label class="cm-check"><input name="confirmed" type="checkbox" required>已由本人发送</label>'+submit('登记回复'),l.id,'',m.id)):''}</article>`;
    const history=messages.filter(m=>!pending.has(m.id)&&(m.direction==='inbound'||['sent_manual','sent_platform'].includes(m.status)));
    return `<div class="hub-contact"><p class="hub-owner">${esc([l.owner,l.route||(!reachableAt(l)?'联系条件待核实':''),l.routeNote].filter(Boolean).join(' · '))}</p>
      ${messages.filter(m=>pending.has(m.id)).map(message).join('')}
      ${!blocked&&messages.some(m=>pending.has(m.id)&&!m.opportunityId&&!m.intake)?button('old-leads','起草咨询回复'):''}
      ${history.length?panel('history-'+l.id,'全部沟通记录 · '+history.length,history.slice().reverse().map(message).join('')):''}
      ${panel('assign-'+l.id,'联系条件与负责人',form('hub-route',rev+field('owner','负责人',l.owner||'',false,'text',60)+select('route','可用渠道',routes,l.route||'待核实')+area('note','核实依据或失败原因',l.routeNote||'',false,500)+submit('保存联系条件'),l.id))}
      ${same.length?'<div class="acts">同一客户 '+same.map(p=>button('open-contact',p.platform+' · '+p.authorName,p.id)).join('')+'</div>':''}
      ${peers.length?panel('link-'+l.id,'关联同一人的其他记录',form('hub-link',rev+select('peerId','已确认同一人',[['','请选择'],...peers.map(p=>[p.id,p.platform+' · '+p.authorName+' · '+(p.authorId||p.id).slice(-6)])])+area('note','同一人依据（仅同名不足以确认）','',true,500)+'<p>关联后统一去重和拒绝联系状态，保留各渠道记录。</p>'+submit('确认关联'),l.id)):''}</div>`;
  }
  function intakes(a,c){
    const scoped=k=>(a[k]||[]).filter(x=>x.customerId===c.id&&isRealEvidence(x));
    const pubs=scoped('publications').filter(p=>p.status==='published');
    const entries=scoped('intakes').filter(e=>!e.disabledAt).reverse();
    const sources=pubs.map(p=>[p.id,p.platform+' · '+(p.content?.title||p.content?.cover||p.url)]);
    const create=form('hub-intake',select('publicationId','咨询来源',[['','独立入口'],...sources])+
      select('kind','类型',['预约','报价','资料','选型','意向','企微','广告'])+field('title','对外标题','',true,'text',72)+
      field('question','向客户提一个问题（选填）','',false,'text',120)+field('wecomUrl','企微官方获客链接（企微入口选填）','',false,'url',500)+
      `<p>持链接者可向「${esc(c.name)}」提交咨询。</p>`+submit('创建咨询入口'));
    return `<section class="hub-intakes"><h2>咨询入口</h2>${panel('intake-new','新增表单或渠道',create)}
      ${entries.map(x=>{
        const url=location.origin+'/consult/'+x.id;
        const count=new Set(scoped('leads').filter(l=>l.messages?.some(m=>m.intake?.entryId===x.id)).map(contactIdentity)).size;
        const secret=secrets.get(x.id);
        return `<div class="hub-item"><small>${esc(x.kind)} · ${count} 位咨询 · ${esc(x.publicationId?(pubs.find(p=>p.id===x.publicationId)?.content?.title||x.platform):'独立入口')}</small>
          <h3>${esc(x.title)}</h3><div class="acts">${anchor(url,'打开表单')}${button('hub-copy','复制入口',url)}${button('hub-disable','停用',x.id)}</div>
          ${!x.publicationId&&sources.length?panel('bind-'+x.id,'关联已发布作品',form('hub-bind',
            select('publicationId','作品',[['','请选择'],...sources])+'<p>关联后不可更换。历史咨询保留原来源。</p>'+submit('确认关联'),x.id)):''}
          ${['企微','广告'].includes(x.kind)?panel('import-'+x.id,'导入授权咨询',form('hub-import',
            button('hub-template','下载 CSV 模板')+'<label>UTF-8 CSV，最多 100 条<input name="file" type="file" accept=".csv,text/csv" required></label>'+
            '<p>每条需注明已授权。无时区的时间按北京时间读取。</p>'+submit('预览导入'),x.id))+
            (secret?`<p>回传密钥仅本次显示，请保存在服务端。</p><code>${esc(secret)}</code>${button('hub-secret','已保存并隐藏',x.id)}`:'')+
            panel('webhook-'+x.id,'授权回传地址',`<code>${esc(location.origin+'/api/channel/'+x.id)}</code>`):''}</div>`;
      }).join('')}</section>`;
  }
  function report(a,c){
    const r=acquisitionReport(a,c.id,days);
    const cost=v=>v==null?'—':Number(v.toFixed(2));
    const rate=(n,d)=>d?Math.round(100*n/d)+'%':'—';
    const details=g=>g.works?.length?`<details><summary>来源作品 · ${g.works.length}</summary>${g.works.map(w=>`<p>${w.url?anchor(w.url,w.label):esc(w.label)}<small>新增 ${w.newPeople} · 有效 ${w.effective} · 成交 ${w.won}</small></p>`).join('')}</details>`:'';
    const metric=selectedMetric||(r.total?'effective':r.groups.some(g=>g.newPeople)?'newPeople':r.won?'won':'effective');
    const groups=r.groups.slice().sort((a,b)=>b[metric]-a[metric]);
    const peak=groups[0]?.[metric]||0;
    const totals={newPeople:groups.reduce((n,g)=>n+g.newPeople,0),effective:r.total,won:r.won};
    const row=g=>{
      const values=[['新增客户',g.newPeople],['联系 / 回应',g.sent+' / '+g.responded],['联系率 / 回应率',rate(g.sent,g.newPeople)+' / '+rate(g.responded,g.sent)],
        ['首次有效',g.effective],['成交',g.won],['投入（元）',cost(g.cost)],['人工（分钟）',cost(g.minutes)],['每位有效（元）',cost(g.perCost)],['每位有效（分钟）',cost(g.perMinutes)]];
      return `<details class="hub-source" data-cm-detail="${esc(c.id+':source:'+g.key)}">
        <summary><span class="hub-source-title"><small>${esc(g.path)}</small>${esc(g.label)}</span>
        <span class="hub-bar" aria-hidden="true"><i style="width:${peak?100*g[metric]/peak:0}%"></i></span>
        <strong>${g[metric]}<span class="hub-sr"> 位${metrics[metric]}</span></strong></summary>
        <dl>${values.map(([label,value])=>`<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>
        ${g.excluded?`<small>已排除 ${g.excluded} 条</small>`:''}${details(g)}</details>`;
    };
    const active=groups.filter(g=>g.newPeople||g.effective||g.won||g.excluded||g.cost!=null||g.minutes!=null);
    const visible=active.slice(0,5);
    const more=groups.filter(g=>!visible.includes(g));
    return `<section class="hub-report" aria-label="来源与转化"><div class="hub-tabs">${[7,30,90].map(d=>`<button type="button" data-cm="hub-days" data-id="${d}" aria-pressed="${days===d}">近 ${d} 天</button>`).join('')}</div>
    ${groups.length?`<div class="hub-metrics" role="group" aria-label="选择比较指标">${Object.entries(metrics).map(([key,label])=>`<button type="button" data-cm="hub-metric" data-id="${key}" aria-pressed="${metric===key}">${label}<strong>${totals[key]}</strong></button>`).join('')}</div>`:'<p>本期暂无来源记录</p>'}
    ${groups.length?`<div class="hub-plot"><h3 aria-live="polite">${metrics[metric]} · 按首次来源</h3>
    ${visible.map(row).join('')||'<p>本期暂无客户或投入记录</p>'}
    ${more.length?`<details data-cm-detail="${esc(c.id)}:more-sources"><summary>更多来源 · ${more.length}</summary>${more.map(row).join('')}</details>`:''}</div>
    ${panel('spend','补记投入',form('hub-spend',select('sourceKey','来源',groups.map(g=>[g.key,g.label]))+field('cost','本次费用（元）','',false)+field('minutes','本次人工分钟','',false)+submit('计入今日投入')))}`:''}
    ${r.exclusions.length?`<p>排除原因　${r.exclusions.map(([key,n])=>esc(key)+' '+n).join(' · ')}</p>`:''}
    <details data-cm-detail="${esc(c.id)}:report-help"><summary>建议与统计口径</summary><p>${esc(r.suggestion)}</p><p>每项结果只归到发生时已有的最早来源，按人去重。新增按建档时间，联系和回应仅看这批新增客户，回应只计同一会话发送后的来信。联系率按新增人数计算，回应率按已联系人数计算。首次有效按评定达标与渠道可联系两项都满足的时间，停止联系或撤销后不计，重新达标重新计时。成交按登记时间。每位有效的费用和用时按本期登记投入除以首次有效人数，缺失显示 —。${r.latency==null?'':'本期最快从建档到有效 '+Math.ceil(r.latency/60000)+' 分钟。'}</p></details></section>`;
  }
  function click(act,id,cId){
    if(act==='hub-metric'&&Object.hasOwn(metrics,id))selectedMetric=id;
    if(act==='hub-days')days=Number(id);
    if(act==='hub-tab')pages.set(cId,{tab:id,index:0});
    if(act==='hub-page'){const [tab,index]=id.split(':');pages.set(cId,{tab,index:Number(index)});}
    if(act==='hub-secret')secrets.delete(id);
  }
  return {discover,pendingReplies,inbox,contact,intakes,report,click,secrets};
}
