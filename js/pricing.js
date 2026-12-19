import { PLANS, taskBudget, monthlyEstimate, openingChecklist, formatCny } from './pricing-model.js';

const form = document.querySelector('#pricing-estimate-form');
const select = form.elements.plan;
const error = document.querySelector('#pricing-error');
const status = document.querySelector('#pricing-status');
const actions = [...document.querySelectorAll('.pricing-summary-actions button')];
let estimate;
performance.mark('harta:pricing');
function update() {
  try {
    estimate = monthlyEstimate(select.value, Object.fromEntries(new FormData(form)));
    error.textContent = '';
    document.querySelector('#pricing-total').textContent = formatCny(estimate.totalCents);
    document.querySelector('#pricing-service').textContent = formatCny(estimate.serviceCents);
    document.querySelector('#pricing-resource').textContent = formatCny(estimate.resourceCents);
    actions.forEach(button => button.disabled = false);
  } catch (err) {
    estimate = null;
    error.textContent = err.message;
    for (const id of ['pricing-total', 'pricing-service', 'pricing-resource']) document.getElementById(id).textContent = '—';
    actions.forEach(button => button.disabled = true);
  }
  document.getElementById('opening-summary').textContent = estimate
    ? `${estimate.plan.name} · 月预算 ${formatCny(estimate.totalCents)}\n软件 ${formatCny(estimate.serviceCents)} ＋ 资源预算 ${formatCny(estimate.resourceCents)}`
    : '请先修正月预算';
  application.querySelector('button').disabled = !estimate || application.hasAttribute('aria-busy');
  status.textContent = '将清单交给账号管理员确认；生成清单不会扣款或开通。';
}
const application=document.getElementById('opening'),reply=document.getElementById('opening-status');
application.addEventListener('submit',async event=>{
  event.preventDefault();
  if(!estimate){reply.textContent='请先核对套餐和预算';return;}
  if (application.hasAttribute('aria-busy')) return;
  application.setAttribute('aria-busy','true');
  application.querySelector('button').disabled = true;
  const selected=estimate.plan.name;
  try{
    const r=await fetch('/api/opening-requests',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:document.getElementById('opening-email').value,plan:estimate.plan.id,budgets:Object.fromEntries(new FormData(form))})});
    const result=await r.json();if(!r.ok)throw new Error(result.error||'未能提交申请');
    performance.mark('harta:application-accepted');
    reply.textContent=selected+'的申请已交给 Harta 管理员，请留意所填邮箱。';application.reset();
  }catch(e){reply.textContent=e.message||'未能提交，请重试';}
  finally{application.removeAttribute('aria-busy');application.querySelector('button').disabled=!estimate;}
});
const volume = document.getElementById('pricing-volume');
function previewVolume() {
  const preview = document.getElementById('volume-preview');
  try {
    const amounts = {};
    for (const key of ['model', 'data', 'image']) {
      amounts[key] = taskBudget(volume.elements[key + '-count'].value, volume.elements[key + '-price'].value);
    }
    preview.textContent = '每月资源预算 ' + formatCny(monthlyEstimate(select.value, amounts).resourceCents);
    volume.querySelector('button').disabled = false;
    return amounts;
  } catch (err) {
    preview.textContent = err.message;
    volume.querySelector('button').disabled = true;
  }
}
volume.addEventListener('input', previewVolume);
volume.addEventListener('submit', event => {
  event.preventDefault();
  const amounts = previewVolume();
  if (!amounts) return;
  for (const [key, value] of Object.entries(amounts)) form.elements[key].value = value;
  update();
  volume.closest('details').open = false;
  form.elements.model.focus();
});
previewVolume();
const initial = new URLSearchParams(location.search).get('plan');
if (PLANS.some(plan => plan.id === initial)) select.value = initial;
form.addEventListener('submit', event => event.preventDefault());
form.addEventListener('input', update);
form.addEventListener('change', update);
document.querySelectorAll('[data-plan]').forEach(link => link.addEventListener('click', () => {
  select.value = link.dataset.plan;
  update();
  select.focus({ preventScroll: true });
}));
document.querySelector('#copy-pricing').addEventListener('click', async () => {
  if (!estimate) return;
  try { await navigator.clipboard.writeText(openingChecklist(estimate)); status.textContent = '已复制开通清单；请交给账号管理员确认。'; }
  catch { status.textContent = '无法复制，请使用“下载清单”。'; }
});
document.querySelector('#download-pricing').addEventListener('click', () => {
  if (!estimate) return;
  const url = URL.createObjectURL(new Blob([openingChecklist(estimate)], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a'); link.href = url; link.download = `Harta-${estimate.plan.id}-开通清单.txt`; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  status.textContent = '已生成开通清单；尚未提交订单或开通。';
});
update();
