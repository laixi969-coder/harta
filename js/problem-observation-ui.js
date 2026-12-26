import {serviceChoiceDraft} from './creator-profile.js';
import {problemLearning} from './growth-metrics.js';
import {reviewContextText} from './outcome-context.js';
import {decisionClues} from './reader-decision.js';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const labels={customer:'客户咨询（匿名）',own:'自己作品评论',external:'公开评论',service:'服务现场',search:'搜索线索',market:'市场与对标',hypothesis:'待验证假设',answer:'答案资料'};
const choices={won:'同一需求已登记成交',paused:'明确暂缓',unknown:'后续未知'};
function evidenceRow(e){
 const choice=choices[e.choice],clues=decisionClues(e);
 const source=e.origin==='人工匿名提炼'?labels[e.kind].replace('（匿名）','')+'（匿名提炼）':[labels[e.kind],e.origin].filter(Boolean).join(' · ');
 return `<blockquote>${esc(e.quote)}</blockquote>${clues.length?`<p class="meta">${clues.map(c=>esc(c.label+'「'+c.quote+'」')).join(' · ')}<br>可追问「${esc(clues[0].question)}」</p>`:''}<p class="meta">${choice?`<strong>${e.condition?'提出条件 · ':''}${choice}</strong> ${esc(e.choiceAt?.slice(0,10))} · `:''}${esc(source)} · ${esc(e.at?.replace(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}):[\d.]+Z$/, '$1 $2 UTC')||'时间未知')} ${link(e.url)}</p>`;
}
const statuses={ready:'有答案依据，核对后可写',needs_answer:'补充答案依据',explore:'探索方向，需求待验证'};
const area=(name,label,value='',max=1500,required=false)=>`<label>${label}<textarea name="${name}" rows="2" maxlength="${max}" ${required?'required':''}>${esc(value)}</textarea></label>`;
const hidden=(n,v)=>`<input type="hidden" name="${n}" value="${esc(v)}">`;
const form=(c,operation,body,id='',version=0)=>`<form class="cm-form" data-cm-form="problem-observation" data-business="${esc(c.id)}" data-key="${esc(c.id)}:observation:${operation}:${esc(id)}:${version}${operation==='review'?':'+(c.creatorProfile?.version||0):''}" data-id="${esc(id)}">${hidden('operation',operation)}${hidden('version',version)}${body}<p class="cm-error" role="alert"></p></form>`;
const submit=label=>`<button class="btn" type="submit">${label}</button>`;
const link=url=>/^https?:\/\//i.test(url||'')?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">查看原来源</a>`:'';
function noteForm(c,problemId=''){
 return form(c,'note',`${hidden('problemId',problemId)}<label>记录类型<select name="kind">${Object.entries(labels).filter(([k])=>!['own','external'].includes(k)).map(([k,v])=>`<option value="${k}" ${problemId&&k==='answer'?'selected':''}>${v}</option>`).join('')}</select></label>${area('text','原话、观察记录或答案资料','',6000,true)}${area('source','来源说明（如咨询日期、服务环节、条款名称）','',500,true)}<label>发生日期（选填）<input name="observedAt" type="date"></label><label>原文链接（选填）<input name="url" type="url" maxlength="2000"></label><label class="cm-check"><input type="checkbox" name="confirmed" required>已去除身份与隐私，并如实区分原话、经验和假设</label>${submit('保存观察记录')}`,problemId);
}
function answerOption(s,p){
 const saved=p.answerEvidence?.find(e=>e.id===s.id);
 const scope=s.scopeLabel?' · '+s.scopeLabel:'';
 const excerpt=saved?.quote||(s.text.length<=1500?s.text:'');
 const short=excerpt||s.text;
 const label='<label class="cm-check"><input type="checkbox" name="answerIds" value="'+esc(s.id)+'" '+(saved?'checked':'')+'>'+esc(short.slice(0,250))+' · '+esc(s.origin+scope)+'</label>';
 if(s.text.length<=250)return label;
 return label+'<details><summary>查看原文与引文</summary><p class="asis">'+esc(s.text)+'</p>'+area('quote-'+s.id,'用于本题的连续原文',excerpt,1500)+'</details>';
}
function permissionFields(c,p,answers){
 if(!p.evidence.some(e=>['customer','own','external'].includes(e.kind))||!answers.length)return '';
 const profile=c.creatorProfile,choice=p.permission?.choice,valid=choice&&choice.profileVersion===profile?.version;
 const candidate=valid?choice:serviceChoiceDraft(profile?.fields);
 const selected=p.permission?.displayId;
 return `<details data-public-choice><summary>可公开的样张与服务取舍（选填）</summary>
 <label>允许在本题展示的脱敏引文<select name="displayId"><option value="">不展示原件</option>${answers.map(s=>`<option value="${esc(s.id)}" ${s.id===selected?'selected':''}>${esc(s.origin)} · ${esc(s.text.slice(0,36))}</option>`).join('')}</select></label>
 ${hidden('profileVersion',profile?.version||0)}
 ${profile?.fields?.evidence?`<label>允许在本题讲述的行动<select name="permission"><option value="">不引用经历</option><option value="personal" ${valid&&choice.subject==='personal'?'selected':''}>本人确认的亲历</option><option value="team" ${valid&&choice.subject==='team'?'selected':''}>团队或机构行动</option></select></label>
 <details><summary>对照已采用经历 · v${esc(profile.version)}</summary><p class="asis">${esc(profile.fields.evidence)}</p></details>
 ${area('actionQuote','实际做了什么（连续原文）',candidate.action,400)}
 ${area('stance','为什么这样选（主张）',candidate.stance,400)}
 ${area('limit','只适用于哪些情况',candidate.limit,400)}
 <p class="meta">候选取自已采用资料。选定主体并保存后，只授权这段取舍。</p>`:'<p class="meta">在「创作者资料」采用经历后，可以单独授权本人或团队的行动。</p>'}
 </details>`;
}
function feedbackView(c,p){
 const f=p.feedback;
 const version=r=>[r.platform,r.accountName||r.accountId||'账号待核对',r.revision?'版本 '+r.revision.slice(0,8):'版本未知'].join(' · ');
 const rows=f.outcomes.map(r=>{
   const metrics=r.metrics||{},count=k=>esc(metrics[k]??'—');
   const suggestion=r.current&&problemLearning(r);
   const adopted=c.creatorMemories?.some(m=>m.active&&m.packId===r.packId&&m.outcomeId===r.id);
   return `<section data-growth-customer="${esc(c.id)}" data-growth-pack="${esc(r.packId)}" data-growth-platform="${esc(r.platform)}" data-growth-index="${esc(r.index)}">
   <h4>${esc(r.angle||r.content?.title)}</h4>
   <p class="meta">${esc(version(r))} · ${esc(reviewContextText(r))}<br>统计窗口 ${esc(r.start)} 至 ${esc(r.end)} · ${esc(r.source)}<br>${esc(r.criteria||'未填口径')}</p>
   <p>阅读 / 播放 ${count('views')} · 赞 ${count('likes')} · 评论 ${count('comments')} · 收藏 ${count('collects')} · 分享 ${count('shares')}</p>
   <p>信任信号 · 主动索看依据 ${count('proofRequests')} 人</p>
   <p>咨询 ${count('inquiries')} 次 · 有效客资 ${count('qualifiedLeads')} 人 · 预约 ${count('appointments')} 人 · 到店 ${count('visits')} 人 · 归因订单 ${count('orders')} 笔</p>
   <details><summary>播放与金额明细</summary><p>完整播放 ${count('completedViews')} · 完播率 ${count('completionRate')}% · 销售额 ${count('revenue')} 元 · 退款 ${count('refunds')} 元 · 制作成本 ${count('cost')} 元</p></details>
   ${!r.current?'<p class="meta">依据已变，暂停复用</p>':suggestion?`<p>${esc(suggestion)}</p>${adopted?'<p>已采用为待验证假设</p>':`<button type="button" class="btn ghost" data-growth-action="adopt-memory" data-outcome="${esc(r.id)}">采用到下次选题</button>`}`:''}
   </section>`;
 }).join('');
 return `<details data-cm-detail="${esc(c.id)}:feedback:${esc(p.id)}"><summary>查看作品与真实反馈</summary>
 ${f.drafts.map(d=>`<p>${esc(d.title)} ${d.current?'':' · 历史依据已变'} <button class="btn ghost" data-cm="open-pack" data-id="${esc(d.id)}">打开制作稿</button></p>`).join('')||'<p>尚未生成关联作品。</p>'}
 ${f.publications.map(r=>`<p>${esc(version(r))} · ${esc(r.publishedAt?.replace(/^(\d{4}-\d{2}-\d{2})T(\d\d:\d\d):[\d.]+Z$/,'$1 $2 UTC'))} ${link(r.url)}</p>`).join('')}
 ${rows}
 ${(f.orders||[]).map(r=>`<details><summary>订单台账 · ${esc(version(r))} · ${esc(r.start)} 至 ${esc(r.end)}</summary>
 <p>${esc(r.source)} · ${esc(reviewContextText(r))}</p><p>支付 ${esc(r.metrics.orders)} 笔 · 实收 ${esc(r.metrics.revenue)} 元 · 退款 ${esc(r.metrics.refunds)} 元</p>
 <p class="meta">${esc(r.criteria)}。与手工登记分开核对。${r.pendingAttribution?'该窗口还有待归因记录。':''}</p></details>`).join('')}
 <p>已关联评论 ${f.comments.length} 条 · 人工咨询记录 ${f.inquiries.length} 条 · 去重咨询联系人 ${f.contacts} 人（与主动找客重叠 ${f.overlap} 人）</p>
 ${f.comments.map(r=>`<blockquote>${esc(r.text)}</blockquote>`).join('')}
 <p class="meta">${esc(f.note)} 索看依据只代表观察到的行为。— 表示未登记。</p></details>`;
}
export function problemObservationView(c){
 const view=c.problemObservation||{},plan=view.plan||{},catalog=view.catalog||[],all=view.problems||[],active=all.filter(p=>!p.archived&&!p.mergedInto).sort((a,b)=>Number(b.priority)-Number(a.priority)),settings=plan.settings||{},run=view.runs?.[0];
 const uncovered=new Set(view.uncoveredIds||[]);
 const answers=catalog.filter(s=>s.kind==='answer');
 const card=p=>`<article class="cm-panel" data-observed-problem="${esc(p.id)}"><p class="meta">${esc(!p.current?'待重新核对':p.review?'已核对，可创作':statuses[p.status])} · ${p.stats?.records||0} 条引用${p.stats?.works?' · 来自 '+p.stats.works+' 篇参考作品':''}${p.priority?' · 有暂缓':''}</p><h3>${esc(p.question)}</h3>${p.reader?`<p>给谁看：${esc(p.reader)}</p>`:''}${p.current&&p.coreAnswer?`<p>核心答案：${esc(p.coreAnswer)}</p>`:''}<p>${esc(p.whyNow||'尚需明确为什么值得看')}</p>${p.review&&p.current?`<div class="acts">${(p.options||p.angles).map(a=>`<button class="btn ghost" type="button" data-cm="observe-collect" data-id="${esc(p.id+'|'+a.id)}">采用：${esc(a.label||a.title)}</button>`).join('')}</div>`:`<p class="meta">${esc(p.task||'核对答案后可加入选题库。')}</p>`}
 ${p.canGuide?form(c,'guide',`${area('guideQuestion','公开问法（去掉身份，保留具体条件）',p.guideQuestion,60,true)}<label class="cm-check"><input type="checkbox" name="confirmed" required>已核对，可公开这句问法</label>${submit('只做核对指南')}`,p.id,p.version):''}
 ${p.permission?.choice&&!p.options?.some(a=>a.id==='choice')?'<p class="cm-notice">创作者资料已更新，请重新核对经历。</p>':''}
 <details><summary>查看问题来源与后续选择</summary>${p.situation?`<p>${esc(p.situation)}</p>`:''}${(p.evidence||[]).map(evidenceRow).join('')||'<p>尚无需求证据；仅作探索，不声称用户高频提问。</p>'}<p class="meta">${p.stats?.expressions||0} 种表达 · ${p.stats?.knownAccounts||0} 个可识别账号；未知身份不猜测，单一来源不代表市场。</p>${p.inference?`<p>待验证推断：${esc(p.inference)}</p>`:''}${(p.uncertainties||[]).map(t=>`<p>${esc(t)}</p>`).join('')}${p.angles.map(a=>`<p>候选：${esc(a.title)} · ${esc(a.reason)}</p>`).join('')}</details>
 <details><summary>查看支撑答案的资料</summary>${(p.answerEvidence||[]).map(e=>`<blockquote>${esc(e.quote)}</blockquote><p class="meta">${esc([e.origin,e.scopeLabel].filter(Boolean).join(' · '))} ${link(e.url)}</p>`).join('')||'<p>还没有答案依据；需求原话不能代替答案资料。</p>'}</details>
 <details data-cm-detail="${esc(c.id)}:problem-note:${esc(p.id)}"><summary>补充这个问题的资料</summary>${noteForm(c,p.id)}</details>
 <details data-cm-detail="${esc(c.id)}:problem-review:${esc(p.id)}"><summary>核对核心答案与收获</summary>${form(c,'review',`${area('question','具体问题',p.question,200,true)}${p.angles.map(a=>area('angle-'+a.id,'候选标题',a.title,120,true)).join('')}${area('reader','目标读者',p.reader,500,true)}${area('whyNow','为什么值得现在看',p.whyNow,600,true)}${area('coreAnswer','一个核心答案',p.coreAnswer,2000,true)}<fieldset><legend>选择支撑答案的资料</legend>${answers.map(s=>answerOption(s,p)).join('')||'<p>先补充答案资料，或在业务档案确认事实卡。</p>'}</fieldset>${permissionFields(c,p,answers)}${area('takeaway','看完能带走什么',p.takeaway,800,true)}${area('boundaries','适用范围与未确定事项',(p.uncertainties||[]).join('\n'),2000)}${area('learning','根据实际反馈，下次要验证什么（选填）',p.review?.learning||'',1000)}<label class="cm-check"><input name="confirmed" type="checkbox" required>已核对标题、答案依据、适用范围、实际收获与公开许可</label>${submit('保存核对，准备创作')}`,p.id,p.version)}</details>
 ${feedbackView(c,p)}
 <details><summary>整理问题</summary>${form(c,'archive',submit('归档问题'),p.id,p.version)}${active.length>1?form(c,'merge',`<label>合并到同一问题<select name="target">${active.filter(t=>t.id!==p.id).map(t=>`<option value="${esc(t.id+'|'+t.version)}">${esc(t.question)}</option>`).join('')}</select></label><p class="meta">合并来源，保留原作品历史；目标问题需要重新核对答案。</p>${submit('合并问题')}`,p.id,p.version):''}</details></article>`;
 return `<section class="cm-panel" id="problem-observation"><div class="topic-board-heading"><div><h2>从真实问题开始</h2></div><button class="btn" type="button" data-cm="observe-problems">帮我找值得讲的问题</button></div><p id="problem-observation-status" role="status"></p>
 <details data-cm-detail="${esc(c.id)}:observation-note"><summary>记录一个问题或服务现场</summary>${noteForm(c)}</details>
 <details data-cm-detail="${esc(c.id)}:observation-settings"><summary>去哪里观察与补材料</summary><p>${esc(plan.next)}</p><p class="meta">私有来信 ${plan.privateMessages||0} 条；不会自动送入创作，先到客户跟进匿名提炼。</p><p>${Object.entries(plan.counts||{}).map(([k,n])=>`${esc(labels[k])} ${n}`).join(' · ')}</p><p class="meta">以下是查找原文的建议词，不代表已发现需求或搜索量。</p><div class="acts">${(plan.queries||[]).slice(0,10).map(q=>`<button type="button" class="btn ghost" data-cm="observe-search" data-id="${esc(q)}">查找：${esc(q)}</button>`).join('')}</div><p>${esc(plan.sampling)}</p>${form(c,'settings',`${area('seeds','观察词（最多5个，每行一个）',(settings.seeds||plan.seeds||[]).join('\n'),500)}${area('scope','目标人群、服务范围与想观察的场景',settings.scope||plan.scope||'',1000)}${area('exclude','暂不观察的词（每行一个）',settings.exclude||'',500)}<label>下次检查日期（工作台提示，不自动采集）<input type="date" name="nextReview" value="${esc(settings.nextReview||'')}"></label>${submit('保存观察范围')}`,'',settings.version||0)}</details>
 ${settings.nextReview?`<p>下次检查：${esc(settings.nextReview)}；可继续整理已有材料或补采相关来源。</p>`:''}
 ${run?`<details><summary>本次整理范围：${run.analyzed} / ${run.available} 条材料</summary><p>${esc(run.method)} · ${esc(run.at)}</p><p>${esc(run.boundary)}</p><p>${esc(run.result)}</p><p>排除词过滤后 ${run.eligible} 条，实际送入分析 ${run.analyzed} 条。未取得的数据不作为零需求。</p></details>`:''}
 ${uncovered.size?`<details><summary>已抽样但未引用的原话 · ${uncovered.size}</summary>${catalog.filter(s=>uncovered.has(s.id)).map(s=>`<blockquote>${esc(s.text)}</blockquote>`).join('')}</details>`:''}
 ${active.slice(0,8).map(card).join('')||'<p>暂无问题。先记录原话或服务经历，再整理问题。</p>'}${active.length>8?`<details><summary>更多问题（${active.length-8}）</summary>${active.slice(8).map(card).join('')}</details>`:''}
 <details><summary>管理观察记录与归档问题</summary>${(c.observationNotes||[]).map(n=>`<p>${esc(labels[n.kind])} · ${esc(n.text.slice(0,150))} · ${esc(n.source)}</p>${form(c,'archive-note',submit(n.archived?'恢复记录':'停用记录'),n.id,n.version)}`).join('')}${all.filter(p=>p.archived&&!p.mergedInto).map(p=>`<p>${esc(p.question)}</p>${form(c,'archive',submit('恢复问题'),p.id,p.version)}`).join('')}${all.filter(p=>p.mergedInto).map(p=>`<p>已合并：${esc(p.question)}；历史制作稿保留。</p>`).join('')}</details></section>`;
}
