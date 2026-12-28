// Keep credential fields outside the draft-saving sales forms. Discard them
// when the dialog closes, even when an async request is still pending.
export function openCustomerSync({business,current,esc,stamp,refresh,douyin}){
  const dialog=document.createElement('dialog');
  dialog.className='cm-root sync-dialog';
  dialog.setAttribute('aria-labelledby','sync-heading');
  document.body.append(dialog);
  let state,active='',busy=false,credentials,choice,link,changed=false;
  const button=(action,text,primary=false)=>`<button type="button" data-sync="${action}" class="btn ${primary?'':'ghost'}">${text}</button>`;
  const submit=text=>`<button class="btn" type="submit">${text}</button>`;
  const row=(title,detail,actions)=>`<section><div><h3>${title}</h3><p>${detail}</p></div><div class="acts">${actions}</div></section>`;
  const consent=text=>`<label class="sync-confirm"><input type="checkbox" name="consent" required> ${text}</label>`;
  const copy=(label,value)=>`<div class="sync-copy"><label>${label}<input readonly value="${esc(value)}"></label>${button('copy','复制')}</div>`;
  const matches=()=>dialog.open && current()===business.id;
  function render(){
    const kf=state?.connections.find(r=>r.connector==='wecom-kf');
    const xhs=state?.connections.find(r=>r.connector==='xhs-service');
    const info=r=>`${esc(r.title)} · ${r.count} 条入库${r.lastReceiptAt?' · 最近入库 '+stamp(r.lastReceiptAt):''}
      ${r.lastSync?`<br>最近检查 ${stamp(r.lastSync.at)} · 新增 ${r.lastSync.added} 条${r.lastSync.ignored?' · 未计入 '+r.lastSync.ignored+' 条':''}${r.lastSync.recalled?' · 撤回 '+r.lastSync.recalled+' 条':''}${r.lastSync.hasMore?' · 继续补齐中':''}`:''}
      ${r.gap?'<br>上次完整同步已超过 3 天，早期消息可能缺失':''}
      ${r.error?`<br><strong role="alert">${esc(r.error)}</strong>`:''}`;
    let content='';
    if(!state)content='<p role="status">正在读取连接…</p>';
    else if(active==='kf')content=choice?`
      <form class="cm-form" data-sync-form="connect"><label>选择微信客服<select name="accountId" required>
      ${choice.accounts.map(a=>`<option value="${esc(a.id)}">${esc(a.name)} · ${esc(a.id)}</option>`).join('')}</select></label>
      ${consent('已获授权，将此客服最近 3 天及后续的客户和人工客服文本同步到「'+esc(business.name)+'」。关闭页面后仍会同步。')}
      ${submit('连接并开始同步')}</form>`:`
      <form class="cm-form" data-sync-form="accounts" autocomplete="off">
      <label>企业 ID<input name="corpId" required maxlength="128"></label>
      <label>自建应用 Secret<input type="password" name="secret" autocomplete="new-password" required maxlength="512"></label>
      <p>请管理员在「微信客服 → 可调用接口的应用」授权自建应用，开启客服账号的 API 管理。仅同步微信客服，不含员工个人聊天。</p>
      <div class="acts">${submit('获取客服账号')}<a href="https://work.weixin.qq.com/" target="_blank" rel="noopener noreferrer">企业微信管理后台 ↗</a></div></form>`;
    else if(active==='xhs')content=credentials?`
      <h3>在专业号平台配置小程序推送</h3><p>以下密钥只显示一次。配置完成后检查连接状态。</p>
      ${copy('URL',credentials.url)}${copy('Token',credentials.token)}${copy('EncodingAESKey',credentials.encodingAESKey)}
      <div class="acts"><a class="btn ghost" href="https://pro.xiaohongshu.com/" target="_blank" rel="noopener noreferrer">打开专业号平台 ↗</a>${button('status','检查连接',true)}</div>
      <p role="status">${xhs?.receivedAt?'已收到客户文本':xhs?.verifiedAt?'地址验证通过，等待首条客户文本':'等待平台验证地址'}</p>`:`
      <form class="cm-form" data-sync-form="setup">
      <label>商家小程序 AppID<input name="appId" required maxlength="128"></label>
      <p>仅接收加密推送的客户文本，不提供回复或转发。覆盖现有推送地址会中断原客服或订单通知。</p>
      ${consent('已获授权，确认使用独立的小程序推送地址，不替换现有服务。')}
      ${submit('生成推送配置')}</form>`;
    else if(active==='link')content=link?`
      <h3>${link.channel}咨询</h3>${copy('咨询链接',link.url)}
      ${link.qr?`<img width="180" height="180" src="${link.qr}" alt="咨询表单二维码"><a download="咨询二维码.png" href="${link.qr}">下载二维码</a>`:'<p>仅供本机预览。需配置公网 HTTPS 地址才能分享。</p>'}
      <div class="acts"><a class="btn ghost" href="${esc(link.url)}" target="_blank" rel="noopener noreferrer">预览表单 ↗</a></div>
      <p>可在「内容获客 → 咨询入口」停用。</p>`:`
      <form class="cm-form" data-sync-form="form">
      <label>投放渠道<select name="channel"><option>小红书</option><option>抖音</option><option>企微</option></select></label>
      <p>持链接者可向「${esc(business.name)}」提交需求和联系方式。仅记录表单咨询，渠道由你指定。</p>
      ${submit('获取咨询链接')}</form>`;
    else content=
      row('抖音私信','登录后可开启前台同步。打开会话可能标为已读。',button('douyin','连接抖音'))+
      row('企业微信 · 微信客服'+(kf?(kf.paused?' · 已暂停':kf.busy?' · 同步中':kf.error?' · 等待重试':kf.verifiedAt?' · 自动同步':' · 待验证'):''),
        kf?info(kf)+(kf.nextAt&&!kf.paused?'<br>下次检查 '+stamp(kf.nextAt):''):'一次配置，自动读取客户与人工客服的文本消息。',
        kf?((kf.paused?button('resume','继续同步'):button('sync','立即同步')+button('pause','暂停'))+button('disconnect-kf','断开')):button('kf','连接企微'))+
      row('小红书 · 小程序客服'+(xhs?(xhs.receivedAt?' · 已收到消息':xhs.verifiedAt?' · 地址已验证':' · 待验证'):''),
        xhs?info(xhs):state.publicOrigin?'加密推送客户来信，需商家小程序。':'接收加密推送需要公网 HTTPS 地址。',
        xhs?button('disconnect-xhs','断开'):state.publicOrigin?button('xhs','配置推送'):'')+
      row('小红书 · 普通私信','账号扫码未开通私信读取。可在私信通查看，或用咨询链接收集新需求。','<a href="https://sxt.xiaohongshu.com/" target="_blank" rel="noopener noreferrer">打开私信通 ↗</a>')+
      row('自助咨询','无需开发者账号。客户提交后自动进入待回复。',button('link','获取咨询链接'))+
      (kf||xhs?button('status','刷新状态'):'');
    dialog.innerHTML=`<header><div>${active?button('back','返回'):''}<h2 id="sync-heading">${({kf:'连接微信客服',xhs:'小程序客服推送',link:'自助咨询'})[active]||'连接跟进渠道'}</h2>
      <p>${esc(business.name)}</p></div>${button('close','关闭')}</header>${content}<p class="cm-error" role="alert"></p>`;
  }
  function error(message){dialog.querySelector('.cm-error').textContent=message;}
  async function run(input){
    if(busy||!matches())return;
    busy=true;
    error('');
    const controls=[...dialog.querySelectorAll('button:not([data-sync=close]),input,select')];
    controls.forEach(b=>b.disabled=true);
    dialog.setAttribute('aria-busy','true');
    const progress=document.createElement('p');
    progress.setAttribute('role','status');
    progress.textContent=input?.action==='connect'?'正在连接并读取最近消息…':'正在读取…';
    if(input)dialog.append(progress);
    try{
      const res=await fetch('/api/customer-sync'+(input?'':'?customerId='+encodeURIComponent(business.id)),input?
        {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...input,customerId:business.id})}:{cache:'no-store'});
      const data=await res.json();
      if(!res.ok)throw Error(data.error||'连接未完成');
      if(!matches())return;
      if(data.accounts)choice=data;
      else if(data.path){link={channel:input.channel,qr:data.qr,url:(state.publicOrigin||location.origin)+data.path};changed=true;}
      else{
        if(credentials && !data.connections.some(c=>c.connector==='xhs-service' && state.connections.some(old=>old.revision===c.revision))){
          credentials=null;active='';
        }
        if(data.setup){credentials=data.setup;delete data.setup;}
        state=data;
        if(input&&!credentials){active='';choice=null;}
        changed ||= !!input || state.connections.some(s=>s.count);
      }
      render();
    }catch(e){
      if(matches()){
        if(!state)dialog.querySelector('[role=status]').innerHTML=button('status','重试');
        error(e.message);
      }
    }finally{
      busy=false;dialog.removeAttribute('aria-busy');
      controls.forEach(b=>b.disabled=false);
      progress.remove();
    }
  }
  dialog.addEventListener('submit',e=>{
    e.preventDefault();
    const f=e.target,action=f.dataset.syncForm;
    const input=Object.fromEntries(new FormData(f));
    if(f.elements.consent)input.consent=f.elements.consent.checked;
    if(action==='connect')input.ticket=choice.ticket;
    if(f.elements.secret)f.elements.secret.value='';
    void run({action,...input});
  });
  dialog.addEventListener('click',async e=>{
    const b=e.target.closest('[data-sync]');
    if(!b)return;
    const action=b.dataset.sync;
    if(action==='close'||!matches())return dialog.close();
    if(action==='douyin'){dialog.close();douyin();return;}
    if(action==='copy'){
      const input=b.closest('.sync-copy').querySelector('input');
      try{await navigator.clipboard.writeText(input.value);b.textContent='已复制';}
      catch{input.select();error('请复制已选中的内容');}
      return;
    }
    if(action==='status')return run();
    if(['kf','xhs','link','back'].includes(action)){
      active=action==='back'?'':action;
      credentials=choice=link=null;
      render();
      dialog.querySelector('form input,form select')?.focus();
      return;
    }
    const connector=action==='disconnect-xhs'?'xhs-service':'wecom-kf';
    const row=state.connections.find(c=>c.connector===connector);
    const disconnect=action.startsWith('disconnect-');
    if(disconnect&&!window.confirm('断开「'+row.title+'」并清除本机连接凭证？停止接收新消息，保留历史记录。'))return;
    await run({connector,action:disconnect?'disconnect':action,revision:row.revision});
  });
  dialog.addEventListener('close',()=>{
    dialog.remove();dialog.replaceChildren();
    credentials=choice=link=null;
    if((changed||busy)&&current()===business.id)void refresh();
  },{once:true});
  render();dialog.showModal();void run();
}
