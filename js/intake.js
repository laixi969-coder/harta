const form=document.querySelector('form'),status=document.querySelector('[role=status]'),button=form.querySelector('button');
const eventId=form.dataset.eventId;
form.addEventListener('input',()=>{if(!button.disabled)status.textContent='';});
form.addEventListener('submit',async e=>{
  e.preventDefault();button.disabled=true;status.textContent='提交中…';
  try{
    const values=Object.fromEntries(new FormData(form));
    if(values.preferred)values.preferred=new Date(values.preferred).toISOString();
    const response=await fetch(form.action,{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({...values,eventId,consent:values.consent==='on'})});
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||'提交失败');
    form.reset();form.hidden=true;status.textContent=values.preferred?'已收到预约申请，时间以双方确认为准。':'已收到你的咨询。';
  }catch(error){status.textContent=error.message;button.disabled=false;}
});
