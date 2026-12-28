import {followupGuide} from './customer-hub.js';
import {demandScopeMatcher} from './demand-scope.js';
import {isRealEvidence,isResearchComment} from './evidence-kind.js';
import {replyBeforeInquiry} from './conversation-state.js';

// The queue is a projection of live evidence. Only the selection and deferral
// belong to this tab. A new message must never inherit an old deferral or draft.
export function todayInbox({esc,button,form,field,submit,stamp,hub,anonymousTopicForm}){
  const views=new Map();
  const filters={all:'待办',reply:'待回复',verify:'待核实',later:'稍后'};
  function view(id){
    if(!views.has(id))views.set(id,{filter:'all',selected:'',detail:false,later:new Set()});
    return views.get(id);
  }
  function replyEditor(lead,m){
    if(lead.route==='无法联系'||lead.messages.some(r=>isRealEvidence(r)&&replyBeforeInquiry(r,m)))return '';
    const key=JSON.stringify([lead.id,m.id]);
    return form('hub-reply',`
      <input type="hidden" name="messageId" value="${esc(m.id)}">
      <input type="hidden" name="revision" value="${Number(lead.operationRevision||0)}">
      <label>回复草稿<textarea name="text" rows="3" maxlength="3000" required placeholder="写下准备回复的内容"></textarea></label>
      <div class="today-controls">
        ${button('sales-fill','填入回复建议')}${button('today-copy','复制草稿','',true)}
        <span>需本人发送</span>
      </div>
      <details data-cm-detail="${esc(lead.customerId+':today-reply:'+key)}">
        <summary>登记已回复</summary>
        <label>实际回复时间<input type="datetime-local" name="sentAt" required step="1"></label>
        ${field('note','回复依据','',true,'text',500)}
        <label class="cm-check"><input name="confirmed" type="checkbox" required>已由本人发送，草稿与实际回复一致</label>
        ${submit('登记回复')}
      </details>`,lead.id,'','today-'+key);
  }
  function render(c,data,ready,incoming,{contacts,policy}){
    const state=view(c.id);
    const accounts=new Map((data.accounts||[]).filter(a=>a.customerId===c.id&&isRealEvidence(a)).map(a=>[a.id,a.name]));
    const items=[
      ...incoming.map(({lead,m,at})=>({
        kind:'reply',key:JSON.stringify([lead.id,m.id]),name:lead.authorName||'客户',text:m.text,lead,m,
        source:[lead.platform,accounts.get(m.accountId)||m.publicationSnapshot?.accountName||m.accountId,m.intake?.title||m.channel],
        time:m.source==='openfind_inbox'&&!m.receivedAt?'同步于 '+stamp(at):stamp(at)
      })),
      ...ready.map(s=>({
        kind:'verify',key:JSON.stringify([s.id]),name:s.authorName||'未署名',text:s.text,s,
        source:[s.platform,s.sourceLabel],time:stamp(s.publishedAt)
      }))
    ];
    const live=new Set(items.map(item=>item.key));
    for(const key of state.later)if(!live.has(key))state.later.delete(key);
    if(!items.length){views.delete(c.id);return '';}
    const groups={all:[],reply:[],verify:[],later:[]};
    for(const item of items){
      if(state.later.has(item.key))groups.later.push(item);
      else {groups.all.push(item);groups[item.kind].push(item);}
    }
    if(!groups[state.filter].length)state.filter=groups.all.length?'all':'later';
    const list=groups[state.filter];
    const current=list.find(item=>item.key===state.selected)||list[0];
    if(current.key!==state.selected){state.selected=current.key;state.detail=false;}
    function row(item){
      const {key,name,text,source,kind,s}=item;
      return `<button type="button" class="today-row" data-kind="${kind}" data-cm="today-pick" data-id="${esc(key)}" aria-current="${key===current.key}">
        <span class="today-initial" aria-hidden="true">${s && !s.authorName ? '<svg class="icon"><use href="#i-users"></use></svg>':esc([...name][0])}</span>
        <span class="today-from"><strong>${esc(name)}</strong> ${esc(source.filter(Boolean).join(' · '))}</span>
        <span class="today-kind">${filters[kind]}</span>
        <span class="today-excerpt">${esc(text?.slice(0,100))}</span>
      </button>`;
    }
    const {key,name,text,source,time,lead,m,s}=current;
    let body,link;
    if(lead){
      const scope=contacts.get(lead.id).scopes.find(scope=>scope.scopeId===(m.opportunityId||''));
      const tip=followupGuide(lead,scope,policy,m,demandScopeMatcher(data,c));
      const snapshot=m.publicationSnapshot;
      const origin=[scope?.opportunity?.title,snapshot?.title,snapshot?.metadataVersion&&'第 '+snapshot.metadataVersion+' 版'].filter(Boolean);
      body=`${origin.length?`<p>${esc(origin.join(' · '))}</p>`:''}
        ${tip?`<p class="today-tip">${esc(tip.step)}</p>`:''}${replyEditor(lead,m)}`;
      link=button(scope?.opportunity?'open-need':'open-contact-history','查看来信',scope?.opportunity?.id||lead.id,false,m.id);
    }else{
      body=`<p class="today-tip">${esc(s.reason)}</p>${hub.candidateActions(s,c.id,'today')}`;
      link=button('pending-needs','打开找客详情',s.id);
    }
    const later=state.filter==='later';
    const topic=lead?anonymousTopicForm(lead.id,'message',m.id,'today'):
      isResearchComment(s,data.works||[])?anonymousTopicForm('','comment',s.id,'today'):'';

    return `<section class="today-inbox" aria-label="今日收件箱" data-detail="${state.detail}">
      <div class="today-list">
        <div class="hub-tabs" aria-label="筛选待办">${Object.entries(filters).map(([id,label])=>
          `<button type="button" data-cm="today-filter" data-id="${id}" aria-pressed="${state.filter===id}" ${groups[id].length?'':'disabled'}>${label} <b>${groups[id].length}</b></button>`).join('')}</div>
        <div class="today-rows">${list.map(row).join('')}</div>
      </div>
      <article class="today-detail" tabindex="-1" aria-label="${esc(name)}">
        <button type="button" class="today-back" data-cm="today-back">‹ 返回列表</button>
        <header><h2>${esc(name)}</h2><span>${esc(time)}</span></header>
        <small>${esc(source.filter(Boolean).join(' · '))}</small>
        <blockquote>${esc(text)}</blockquote>
        ${body}
        <footer class="studio-action-strip">${link}
          ${topic?`<details class="today-topic" data-cm-detail="${esc(c.id+':anonymous:'+key)}">
            <summary>提炼匿名选题</summary>${topic}</details>`:''}
          <button type="button" data-cm="today-defer" data-id="${esc(key)}" title="仅本次打开工作台期间有效">${later?'移回待办':'稍后处理'}</button>
        </footer>
      </article>
    </section>`;
  }
  function change(id,act,key,render){
    const state=view(id);
    state.detail=act==='today-pick';
    if(act==='today-pick')state.selected=key;
    if(act==='today-filter')state.filter=key;
    if(act==='today-defer'){
      if(state.later.has(key)){state.later.delete(key);state.filter='all';}
      else state.later.add(key);
    }
    render();
    const root=document.querySelector('#cm-workbench .today-inbox');
    if(!root)return;
    const row=root.querySelector('[aria-current=true]');
    if(state.detail&&!row.getClientRects().length){
      const detail=root.querySelector('.today-detail');
      detail.focus({preventScroll:true});detail.scrollIntoView({block:'start'});
    }else{
      const target=act==='today-filter'?root.querySelector('[aria-pressed=true]'):row;
      target.focus({preventScroll:true});target.scrollIntoView({block:'nearest'});
    }
  }
  return {render,change};
}
