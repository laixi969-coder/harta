import {activeReceipts,receiptChannels} from './channel-receipts.js';
import { salesAdvice } from './sales-advice.js';
import { acknowledgement, requestHold, deferredRequest, waitForCustomer } from './sales-timing.js';
import { acquisitionReport,rejectedReasons } from './acquisition-report.js';
import { isRealEvidence } from './evidence-kind.js';
import { contactIdentity, conversationHold, routes, reachableAt } from './contact-boundaries.js';
import { unansweredMessages,messageTime,replyBeforeInquiry } from './conversation-state.js';
import { COMMITMENT, qualificationDirectory } from './lead-qualification.js';
import { careRequest } from './service-intent.js';
import { demandLanguage } from './demand-rules.js';

const commitments={
  appointment:'核对已约时间、地点和接待人，安排到场或试听。',
  quote:'按已确认的范围列明报价、包含项和有效期。',
  order:'核对规格、数量和交付时间，再确认打样或订购安排。',
  brief:'核对提案范围、交付时间和对接人。'
};

// The note is an internal next step, never a message or a change in stage.
export function followupGuide(lead,scope,policy,question,matchScope){
  if(lead.doNotContact || scope?.code==='blocked')return null;
  const quote=question?.text||scope?.sources?.[0]?.text||'';
  if(careRequest(quote))return {step:'交由专业人员核实求助需求，暂停营销跟进。'};
  const hold=conversationHold(quote);
  if(hold==='service'||scope?.code==='service')return {step:'先由人工核对售后事项和处理进度，暂停推荐。'};
  if(hold==='paused'||['paused','closed','won','unfit'].includes(scope?.code))return null;
  if(lead.route==='无法联系')return {step:'核对原渠道是否已恢复，先不要联系。',target:'route'};
  const booked=activeReceipts(scope?.opportunity||lead,'booked').find(r=>Date.parse(r.scheduledAt)>=Date.now());
  if(booked && !question)return {step:'按已确认的预约接待，核对时间和地点。',at:booked.scheduledAt};
  const match=quote&&matchScope?.(quote);
  if(match?.review)return {step:match.reason+'。确认前不承诺服务。',target:scope?'grade':''};
  if(scope?.review)return {step:scope.next,target:'grade'};
  const facts=scope?.assessment;
  const target=scope?'grade':'';
  if(scope?.code==='A' && commitments[facts?.commitment]){
    const plan=scope.opportunity||lead;
    if(!reachableAt(lead))return {step:'先核实可用的回复渠道，再按约定推进。',target:'route'};
    return {step:plan.nextStep||commitments[facts.commitment],at:plan.nextAt,target:'schedule'};
  }
  if(!quote && !facts)return null;
  const language=demandLanguage(quote);
  if(language.resolved)return {step:'先确认原问题是否已经解决，暂停推进。'};
  if(question?.intake?.preferred)return {step:'核对客户希望的时段是否可用，双方确认后再登记预约。',target};
  if(acknowledgement(quote))return {step:'简短致意即可，等客户有新问题再继续。'};
  if(requestHold(quote))return {step:requestHold(quote)};
  if(deferredRequest(quote))return {step:'核对客户指定的回访时间，按约联系。',target:scope?'schedule':''};
  if(waitForCustomer(quote)||/先看看|考虑一下|考虑考虑/.test(quote))return {step:'尊重客户节奏，等对方主动回复或按双方约定时间再联系。'};
  if(/太贵|预算不够|超出预算|预算最多|预算上限/.test(quote))
    return {step:'把必要费用和可选项分开，按已知预算核对，不承诺未确认的折扣。'};
  const advice=salesAdvice(quote);
  if(advice&&!language.inquiry&&!language.priceOnly)return {step:advice.step,target};
  if(language.inquiry)return {step:language.inquiry.step,target};
  if(language.priceOnly || /多少钱|报价|收费|价格/.test(quote))
    return {step:'先说明已核实的计价方式和包含项，缺少影响报价的规格时再询问。',target};
  if(/上门|送到|到货|赶上|能来|工期|几天/.test(quote))
    return {step:'先核对服务范围与可用时间，再答复能否按期安排。',target};
  if(/尺寸|适配|兼容|装下|能放|厘米|毫米/.test(quote))
    return {step:'对照已有尺寸与安装条件，只补问决定能否适配的缺失参数。',target};
  if(language.purchasePath)return {step:'核对可用的购买或预约入口，只提供与本次问题相关的步骤。',target};
  if(!facts || facts.need!=='specific')return {step:'从原话确认客户想解决的具体问题，避免重复询问已有信息。',target};
  if(facts.fit!=='yes')return {step:'按本业务标准核对是否能承接。'+policy.fitCriteria,target};
  return {step:'核对客户是否同意'+policy.actions.map(k=>COMMITMENT[k]).join('或')+'，只记录已确认的事项。',target};
}

export function customerHub(ui){
  const {esc,form,button,field,select,area,submit,panel,stamp,anchor}=ui;
  const pages=new Map(), secrets=new Map();
  let days=7, selectedMetric;
  const metrics={newPeople:'新增客户',effective:'首次有效',won:'成交'};
  function candidateActions(s,customerId,context='',research=false){
      const snippet=s.sourceType==='search_summary';
      const source=s.url?anchor(s.url,'原文'):'';
      const review=snippet?button('raw-signal','回源核实',s.id):
        panel(context+'verify-'+s.id,'核实原话',form('hub-verify',`
        ${s.publicationId?'<label class="cm-check"><input type="checkbox" name="publicationId" value="'+esc(s.publicationId)+'" required>已核对本账号的发布链接与评论</label>':''}
        ${select('action','核实结果',[['triage','原话真实，条件待核实'],['confirm','已核实适配，值得跟进']])}
        ${area('note','补充依据（选填）','',false,500)}${submit('核实并保存到客户')}${context==='today'?'<button type="submit" class="btn ghost" value="follow">核实并立即跟进</button>':''}`,s.id,'',context));
      return `<div class="hub-choices">${review}${source}
        ${s.existingId?button('open-contact','已有客户',s.existingId):''}
        ${panel(context+'reject-'+s.id,'排除',form('hub-reject',select('reason','排除原因',[['','请选择'],...rejectedReasons])+submit('保留原文并排除'),s.id,'',context))}
        <details class="hub-context" data-cm-detail="${esc(customerId+':'+context+'context:'+s.id)}"><summary>更多</summary>
          <p>${esc([research?s.reason:'',s.route].filter(Boolean).join(' · '))}</p>
          ${s.context?.map(m=>`<p>${esc(m.role)}　${esc(m.text)}</p>`).join('')||''}
          ${s.authorUrl?anchor(s.authorUrl,'主页'):''}
          ${!snippet&&s.sourceType!=='request_post'?button('raw-signal','原文与选题',s.id):''}
        </details></div>`;
  }
  const pageSize=10;
  function selectCandidate(ready,id,customerId){
    const index=ready.findIndex(row=>row.id===id);
    if(index<0)return false;
    pages.set(customerId,{tab:'ready',index:Math.floor(index/pageSize)});
    return true;
  }
  function discover(q,c){
    const {tab=q.ready.length||!q.review.length?'ready':'review',index=0}=pages.get(c.id)||{};
    const list=q[tab],offset=Math.min(index,Math.max(0,Math.ceil(list.length/pageSize)-1))*pageSize;
    const labels={ready:'优先核实',review:'补充判断',research:'选题线索'};
    const card=s=>{
      return `<article class="hub-item" data-candidate="${esc(s.id)}">
        <small>${esc([s.sourceLabel,s.platform,s.authorName||'身份待核实',s.publishedAt?stamp(s.publishedAt):'时间未知'].join(' · '))}</small>
        <blockquote>${esc(s.text.slice(0,800))}</blockquote>
        ${tab!=='research'?`<p class="meta">${esc(s.reason)}</p>`:''}
        ${candidateActions(s,c.id,'',tab==='research')}
      </article>`;
    };
    return `<section class="hub-work">
      <div class="hub-tabs" aria-label="需求分类">${Object.entries(labels).map(([k,v])=>`<button type="button" data-cm="hub-tab" data-id="${k}" aria-pressed="${k===tab}">${v} <b>${q[k].length}</b></button>`).join('')}</div>
      ${list.slice(offset,offset+pageSize).map(card).join('')||`<div class="hub-blank"><h2>${tab==='ready'?'近 7 天暂无优先候选':'暂无'+labels[tab]}</h2><p>${tab==='ready'?'搜索求助原帖，或采集相关作品下的新评论。':'可在全部记录中回看原文。'}</p></div>`}
      <div class="acts">${offset?button('hub-page','上一页',tab+':'+(offset/pageSize-1)):''}${offset+pageSize<list.length?button('hub-page','下一页',tab+':'+(offset/pageSize+1)):''}</div>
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
  function contact(l,contacts,scope,policy,matchScope){
    const others=[...contacts.values()].map(x=>x.lead).filter(x=>x.id!==l.id);
    const same=others.filter(x=>contactIdentity(x)===contactIdentity(l));
    const peers=others.filter(x=>contactIdentity(x)!==contactIdentity(l));
    const rev=`<input type="hidden" name="revision" value="${Number(l.operationRevision||0)}">`;
    const messages=(l.messages||[]).filter(isRealEvidence);
    const pending=new Set(unansweredMessages(messages).map(m=>m.id));
    const {blocked,scopes}=contacts.get(l.id);
    const incoming=new Map(messages.filter(m=>m.direction==='inbound').map(m=>[m.id,m]));
    const corrections=new Map(messages.filter(m=>replyBeforeInquiry(m,incoming.get(m.replyTo))).map(m=>[m.replyTo,m]));
    const guide=question=>{
      if(blocked)return '';
      const current=question?scopes.find(s=>s.scopeId===(question.opportunityId||'')):scope;
      const tip=followupGuide(l,current,policy,question,matchScope);
      if(!tip)return '';
      const quote=!question && current?.sources?.[0]?.text;
      const target=tip.target;
      const action=target==='route'?button('hub-focus-route','核实渠道',l.id):
        !target?'':current!==scope?button('select-op','查看对应需求',current.scopeId):
        target==='grade'?button('hub-focus-grade',scope.review?'复核依据':'核实条件',l.id):
        `<button type="button" class="btn ghost" data-cm="schedule-qualified" data-id="${esc(scope.scopeId||l.id)}" data-step="${esc(tip.step)}">${tip.at?'查看安排':'填入下一步'}</button>`;
      return `<div class="hub-item" aria-label="跟进建议">${quote?'<p>「'+esc(quote.slice(0,90))+(quote.length>90?'…':'')+'」</p>':''}<p>${tip.at?esc(stamp(tip.at))+' · ':''}${esc(tip.step)}</p>${action}</div>`;
    };
    const replyForm=m=>{
      if(blocked)return '';
      const previous=corrections.get(m.id);
      if(!pending.has(m.id) && !previous)return '';
      const hidden=`<input type="hidden" name="messageId" value="${esc(m.id)}">`;
      const body=previous?`<input type="hidden" name="correctReplyId" value="${esc(previous.id)}"><p>原登记时间 ${esc(stamp(previous.sentAt))} 早于来信。核对已发消息后只更正时间。</p><blockquote>${esc(previous.text)}</blockquote>`:
        button('sales-fill','填入回复建议')+area('text','草稿或已发送内容','',true)+button('today-copy','复制草稿');
      const fields=rev+hidden+body+'<label>实际回复时间<input type="datetime-local" name="sentAt" required step="1"></label>'+
        field('note',previous?'更正依据':'回复依据','',true,'text',500)+
        '<label class="cm-check"><input name="confirmed" type="checkbox" required>已由本人发送</label>'+submit(previous?'保存更正':'登记回复');
      return panel('respond-'+m.id,previous?'更正已发时间':'登记实际回复',form('hub-reply',fields,l.id,'',m.id+(previous?.id||'')));
    };
    const source=s=>s?'<small>'+esc([s.title,s.accountName,s.metadataVersion&&'第 '+s.metadataVersion+' 版'].filter(Boolean).join(' · '))+'</small>':'';
    const message=m=>`<article class="hub-message" tabindex="-1" data-message-id="${esc(m.id)}"><small>${esc(m.receipt?.channel||m.intake?.title||m.channel||'消息')} · ${m.direction==='inbound'?'客户来信':'已发送'} · ${m.source==='openfind_inbox'?m.sentAt||m.receivedAt?'平台时间 ':esc(m.timeLabel||'平台时间未知')+' · 同步于 ':''}${stamp(messageTime(m))}</small>
      ${source(m.publicationSnapshot)}
      <p>${esc(m.text)}</p>${m.intake?`<p>授权回复${esc(m.intake.contactType||'方式')}　${esc(m.intake.contact)} ${pending.has(m.id)&&!blocked&&l.route!=='无法联系'?button('hub-copy-contact','复制',m.id):''}${m.intake.preferred?' · 希望预约 '+esc(m.intake.kind==='consultation'?new Date(m.intake.preferred).toLocaleString('zh-CN'):m.intake.preferred):''}</p>`:''}
      ${pending.has(m.id)&&!corrections.has(m.id)?guide(m):''}${replyForm(m)}
      ${m.timeHistory?.length?'<small>已更正发送时间 · '+esc(m.timeHistory.at(-1).note)+'</small>':''}</article>`;
    const history=messages.filter(m=>!pending.has(m.id)&&(m.direction==='inbound'||['sent_manual','sent_platform'].includes(m.status)));
    return `<div class="hub-contact"><p class="hub-owner">${esc([l.owner,l.route||(!reachableAt(l)?'联系条件待核实':''),l.routeNote].filter(Boolean).join(' · '))}</p>
      ${pending.size?messages.filter(m=>pending.has(m.id)).map(message).join(''):guide()}
      ${!blocked&&messages.some(m=>pending.has(m.id)&&!corrections.has(m.id)&&!m.opportunityId&&!m.intake)?button('old-leads','起草咨询回复'):''}
      ${history.length?panel('history-'+l.id,'全部沟通记录 · '+history.length,history.slice().reverse().map(message).join('')):''}
      ${panel('assign-'+l.id,'联系条件与负责人',form('hub-route',rev+field('owner','负责人',l.owner||'',false,'text',60)+select('route','可用渠道',routes,l.route||'待核实')+area('note','核实依据或失败原因',l.routeNote||'',false,500)+submit('保存联系条件'),l.id))}
      ${same.length?'<div class="acts">同一客户 '+same.map(p=>button('open-contact',p.platform+' · '+p.authorName,p.id)).join('')+'</div>':''}
      ${peers.length?panel('link-'+l.id,'关联同一人的其他记录',form('hub-link',rev+select('peerId','已确认同一人',[['','请选择'],...peers.map(p=>[p.id,p.platform+' · '+p.authorName+' · '+(p.authorId||p.id).slice(-6)])])+area('note','同一人依据（仅同名不足以确认）','',true,500)+'<p>关联后统一去重和拒绝联系状态，保留各渠道记录。</p>'+submit('确认关联'),l.id)):''}</div>`;
  }
  function intakes(a,c){
    const scoped=k=>(a[k]||[]).filter(x=>x.customerId===c.id&&isRealEvidence(x));
    const pubs=scoped('publications').filter(p=>p.status==='published');
    const accounts=scoped('accounts');
    const entries=scoped('intakes').filter(e=>!e.disabledAt).reverse();
    const pending=new Map(),people=new Map();
    if(entries.length){
      const {contacts}=qualificationDirectory(a,c.id);
      for(const {lead} of contacts.values())for(const m of lead.messages||[]){
        const id=m.intake?.entryId||m.receipt?.entryId;
        if(!id||m.direction!=='inbound'||!isRealEvidence(m))continue;
        if(!people.has(id))people.set(id,new Set());
        people.get(id).add(contactIdentity(lead));
      }
      for(const {lead,m} of pendingReplies(contacts)){
        const id=m.intake?.entryId||m.receipt?.entryId;
        if(!id)continue;
        if(!pending.has(id))pending.set(id,{lead,m,count:0});
        pending.get(id).count++;
      }
    }
    const sources=pubs.map(p=>[p.id,p.platform+' · '+(p.content?.title||p.content?.cover||p.url)]);
    const create=form('hub-intake',select('publicationId','咨询来源',[['','独立入口'],...sources])+
      select('kind','类型',['预约','报价','资料','选型','意向',...receiptChannels,'广告'])+field('title','对外标题','',true,'text',72)+
      field('question','向客户提一个问题（选填）','',false,'text',120)+field('wecomUrl','企微官方获客链接（企微入口选填）','',false,'url',500)+
      `<p>持链接者可向「${esc(c.name)}」提交咨询。</p>`+submit('创建咨询入口'));
    return `<section class="hub-intakes"><h2>咨询入口</h2>${panel('intake-new','新增表单或渠道',create)}
      ${entries.map(x=>{
        const url=location.origin+'/consult/'+x.id;
        const count=people.get(x.id)?.size||0,waiting=pending.get(x.id);
        const jump=waiting?button('open-contact-history','待回复 '+waiting.count+' 条',waiting.lead.id,false,waiting.m.id):'';
        const pub=pubs.find(p=>p.id===x.publicationId);
        const account=pub && accounts.find(a=>a.id===pub.accountId && a.platform===pub.platform);
        if(x.publicationId && (!account || x.platform!==pub.platform || x.accountId!==pub.accountId)){
          const repair=account && x.platform===pub.platform ? form('hub-repair',
            `<input type="hidden" name="publicationId" value="${esc(pub.id)}"><input type="hidden" name="accountId" value="${esc(account.id)}"><input type="hidden" name="version" value="${esc(pub.metadataVersion||1)}">`+
            anchor(pub.url,pub.content?.title||'核对发布作品')+
            `<label class="cm-check"><input name="confirmed" type="checkbox" required>已核对作品，新咨询归到${esc(account.platform)} · ${esc(account.name)}</label>`+
            submit('恢复原咨询链接'),x.id) : '<p>请先核对已发布作品和账号。</p>';
          return `<div class="hub-item" data-intake-publication="${esc(x.publicationId||'')}"><h3>${esc(x.title)}</h3>${jump}<p role="status">咨询链接失效，发布账号与入口不一致。</p>${repair}${button('hub-disable','停用',x.id)}</div>`;
        }
        const secret=secrets.get(x.id);
        return `<div class="hub-item" data-intake-publication="${esc(x.publicationId||'')}"><small>${esc(x.kind)} · ${count} 位咨询 · ${esc(pub?(pub.content?.title||x.platform)+' · '+account.name:'独立入口')}</small>
          <h3>${esc(x.title)}</h3>${x.lastReceiptAt?`<p>已接收 ${x.receiptCount} 条跟进回执 · 最近 ${stamp(x.lastReceiptAt)}</p>`:''}<div class="acts">${jump}${anchor(url,'打开表单')}${button('hub-copy','复制入口',url)}${button('hub-disable','停用',x.id)}</div>
          ${!x.publicationId&&sources.length?panel('bind-'+x.id,'关联已发布作品',form('hub-bind',
            select('publicationId','作品',[['','请选择'],...sources])+'<p>关联后不可更换。历史咨询保留原来源。</p>'+submit('确认关联'),x.id)):''}
          ${['企微','广告'].includes(x.kind)?panel('import-'+x.id,'导入授权咨询',form('hub-import',
            button('hub-template','下载 CSV 模板')+'<label>UTF-8 CSV，最多 100 条<input name="file" type="file" accept=".csv,text/csv" required></label>'+
            '<p>每条需注明已授权。无时区的时间按北京时间读取。</p>'+submit('预览导入'),x.id)):''}
          ${receiptChannels.includes(x.kind)?panel('receipts-import-'+x.id,'导入跟进回执',form('hub-receipts',
            button('hub-receipt-template','下载回执模板')+'<label>UTF-8 CSV，最多 100 条<input name="file" type="file" accept=".csv,text/csv" required></label>'+
            '<p>使用接待账号、客户和会话的稳定 ID。时间未注明时区时按北京时间读取。仅导入获授权的实际记录。</p><p>类型可填 sent、received、booked、cancelled、paid 或 refunded。填写规则见授权回传地址。</p>'+submit('预览回执'),x.id)):''}
          ${[...receiptChannels,'广告'].includes(x.kind)?(secret?`<p>回传密钥仅本次显示，请保存在服务端。</p><code>${esc(secret)}</code>${button('hub-secret','已保存并隐藏',x.id)}`:'')+
            panel('webhook-'+x.id,'授权回传地址',`<code>${esc(location.origin+'/api/channel/'+x.id)}</code>
              ${receiptChannels.includes(x.kind)?`<p>由授权客服、预约或订单系统 POST JSON，使用 Authorization: Bearer 密钥。每批最多 100 条。</p>
                <code>${esc(JSON.stringify({events:[{type:'received',eventId:'消息编号',accountId:'接待账号ID',externalId:'渠道用户ID',threadId:'会话ID',occurredAt:'2026-10-01T09:00:00+08:00',consent:true,text:'咨询原文'}]}))}</code>
                <p>sent / received 提供消息原文 text。booked 提供预约编号 reference 和预约时间 scheduledAt。paid 提供订单编号 reference 和实付金额 amountFen（人民币分）。cancelled / refunded 提供原编号，仅支持整单取消或全额退款。</p>
                <p>已分购买需求的客户首次关联时须指定 opportunityId。重试沿用原事件编号。</p>`:''}`):''}</div>`;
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
    const amount=(v,unit)=>v==null?'—':cost(v)+unit;
    const inputs=(fee,minutes)=>amount(fee,' 元')+' / '+amount(minutes,' 分钟');
    const pathName={主动:'主动找客',内容:'内容获客',入口:'独立入口',未知:'来源未明'};
    const pathRow=p=>{
      const missing=[p.missingCost&&p.missingCost+' 个来源缺费用',p.missingMinutes&&p.missingMinutes+' 个来源缺用时'].filter(Boolean);
      const noResult=p.effective&&(p.zeroEffectiveCost>0||p.zeroEffectiveMinutes>0);
      return `<li><div><strong>${esc(pathName[p.path]||p.path)}</strong><small>首次有效 ${p.effective} 人 · 登记成交 ${p.won} 人</small></div>
        <div>已记 ${inputs(p.cost,p.minutes)}<small>${missing.join(' · ')}</small></div>
        <div>${p.effective?'每位有效 '+inputs(p.perCost,p.perMinutes):'暂无首次有效客户'}</div>
        ${noResult?`<small>其中未产生首次有效客户的来源已记 ${inputs(p.zeroEffectiveCost,p.zeroEffectiveMinutes)}</small>`:''}</li>`;
    };
    const {oldest,pending,median,timed,untimed}=r.replies;
    const openReply=oldest?button(oldest.opportunityId?'open-need':'open-contact-history','查看待回消息',oldest.opportunityId||oldest.leadId,false,oldest.messageId):'';
    const noSend=r.paths.reduce((n,p)=>n+p.noSend,0),noResponse=r.paths.reduce((n,p)=>n+p.noResponse,0);
    const summary=`<section class="hub-path-summary" aria-label="本期投入与跟进">
      <h3>本期投入与跟进</h3>
      <p>${esc(r.next)} ${openReply}</p>
      <ul>${r.paths.map(pathRow).join('')}</ul>
      ${r.overlapEffective?`<p>首次有效中有 ${r.overlapEffective} 人来自两路，仅计入最早来源。</p>`:''}
      <p>新增客户中，${noSend} 人未登记发送，${noResponse} 人已发未见回应。结束未成交 ${r.endedNeeds} 笔。</p>
      <p>本期来信待回 ${pending} 条 · 首次回复中位数 ${median===null?'—':Math.ceil(median/60000)+' 分钟（'+timed+' 个会话）'}${untimed?' · '+untimed+' 个会话首回时间不详，未计时':''}</p>
    </section>`;
    return `<section class="hub-report" aria-label="来源与转化"><div class="hub-tabs">${[7,30,90].map(d=>`<button type="button" data-cm="hub-days" data-id="${d}" aria-pressed="${days===d}">近 ${d} 天</button>`).join('')}</div>
    ${groups.length?`<div class="hub-metrics" role="group" aria-label="选择比较指标">${Object.entries(metrics).map(([key,label])=>`<button type="button" data-cm="hub-metric" data-id="${key}" aria-pressed="${metric===key}">${label}<strong>${totals[key]}</strong></button>`).join('')}</div>`:'<p>本期暂无来源记录</p>'}
    ${r.paths.length||pending||timed||untimed||r.endedNeeds?summary:''}
    ${groups.length?`<div class="hub-plot"><h3 aria-live="polite">${metrics[metric]} · 按首次来源</h3>
    ${visible.map(row).join('')||'<p>本期暂无客户或投入记录</p>'}
    ${more.length?`<details data-cm-detail="${esc(c.id)}:more-sources"><summary>更多来源 · ${more.length}</summary>${more.map(row).join('')}</details>`:''}</div>
    ${panel('spend','补记投入',form('hub-spend',select('sourceKey','来源',groups.map(g=>[g.key,g.label]))+field('cost','本次费用（元）','',false)+field('minutes','本次人工分钟','',false)+submit('计入今日投入')))}`:''}
    ${r.exclusions.length?`<p>排除原因　${r.exclusions.map(([key,n])=>esc(key)+' '+n).join(' · ')}</p>`:''}
    <details data-cm-detail="${esc(c.id)}:report-help"><summary>建议与统计口径</summary><p>${esc(r.suggestion)}</p><p>每项结果只归到发生时已有的最早来源，按人去重。新增按建档时间，联系和回应仅看这批新增客户，回应只计同一会话发送后的来信。联系率按新增人数计算，回应率按已联系人数计算。首次有效按评定达标与渠道可联系两项都满足的时间，停止联系或撤销后不计，重新达标重新计时。成交按登记时间。每位有效的费用和用时包含同期零有效来源的投入。该路径有来源缺少对应记录或无人首次有效时，人均值显示 —。首回用时按每个会话在本期最早来信到首条关联的已发回复计算，缺确切收发时间不计。待回复按会话最新来信统计，排除停止联系。${r.latency==null?'':'本期最快从建档到有效 '+Math.ceil(r.latency/60000)+' 分钟。'}</p></details></section>`;
  }
  function click(act,id,cId){
    if(act==='hub-metric'&&Object.hasOwn(metrics,id))selectedMetric=id;
    if(act==='hub-days')days=Number(id);
    if(act==='hub-tab')pages.set(cId,{tab:id,index:0});
    if(act==='hub-page'){const [tab,index]=id.split(':');pages.set(cId,{tab,index:Number(index)});}
    if(act==='hub-secret')secrets.delete(id);
  }
  return {discover,candidateActions,selectCandidate,pendingReplies,inbox,contact,intakes,report,click,secrets};
}
