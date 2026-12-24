import fs from 'node:fs';import path from 'node:path';
const original=globalThis.fetch;
globalThis.fetch=async(url,options)=>{
 const u=new URL(typeof url==='string'?url:url.href||url.url);if(u.hostname!=='topic-model.invalid')return original(url,options);
 const request=JSON.parse(options.body),user=request.messages.find(m=>m.role==='user')?.content||'',system=request.messages.find(m=>m.role==='system')?.content||'';
 fs.appendFileSync(path.join(process.cwd(),'data','topic-model-requests.jsonl'),JSON.stringify({user})+'\n');
 if(fs.existsSync(path.join(process.cwd(),'data','topic-model-fail')))return Response.json({choices:[{message:{content:'invalid fixture JSON'}}]});
 if(user.includes('\n输出 {"problems":[')){
  const input=JSON.parse(user.slice(0,user.indexOf('\n输出 '))),demand=input.sources.find(s=>s.kind==='customer'),answer=input.sources.find(s=>s.kind==='answer');
  if(demand?.text.includes('一直加钱')){
   const problems=[{question:demand.text,reader:'准备签约的业主',whyNow:'两份总价不同，先看哪些费用另算',takeaway:'核对计价单位和另收费条件',
    evidence:[{id:demand.id,quote:demand.text}],coreAnswer:'把项目、计价单位和另收费条件对齐再比较',
    answerEvidence:answer?[{id:answer.id,quote:answer.text}]:[],angles:[{type:'contrast',title:'两张报价差在哪一行'}]}];
   return Response.json({choices:[{message:{content:JSON.stringify({problems})}}]});
  }
  const problems=demand?[{question:'报价是否包含安装',reader:'准备核对报价的客户',situation:'购买前核对费用',whyNow:'准备签约',coreAnswer:answer?'签约前逐项核对报价中的安装项目':'',takeaway:'知道要检查哪些项目',evidence:[{id:demand.id,quote:demand.text}],answerEvidence:answer?[{id:answer.id,quote:answer.text}]:[],angles:[{type:'judgment',title:'签约前核对安装报价',reason:'有真实提问与条款依据'}]}]:[];
  return Response.json({choices:[{message:{content:JSON.stringify({problems})}}]});
 }
 if(system.includes('内容事实核对编辑')&&/一直加钱|只教|还要付哪些钱/.test(user))return Response.json({choices:[{message:{content:'{"approved":true,"issues":[]}'}}]});
 if(user.includes('逐项演示')&&user.includes('逐项报价样张')){
  const lines=['报价低，后面会不会一直加钱？','看这张厨房翻新的样张。','沿着项目这一行看计价单位。','签字前，问清什么变动要另收费。'];
  const visuals=['纸上写出总价','摊开脱敏报价样张','手指划到计价单位','用笔圈出另收费条件'];
  return Response.json({choices:[{message:{content:JSON.stringify({title:'装修报价哪些钱要另算',cover:'先看这行字',coverLayout:'报价单上方放问题',shootMaterials:'脱敏报价样张、笔',scenes:lines.map((voice,i)=>({voice,visual:visuals[i]}))})}}]});
 }
 if(system.includes('内容事实核对编辑')||user.includes('逐篇核对输入内容'))return Response.json({choices:[{message:{content:JSON.stringify({approved:false,issues:[{index:1,quote:'先记录收纳需求',reason:'验收用事实提示',fix:'核对需求依据'}]})}}]});
 return Response.json({choices:[{message:{content:JSON.stringify({title:'厨房收纳先看需求',script:'先记录收纳需求，再核对现场尺寸。',shots:user.includes('模式：图文')?'记录收纳需求\n核对厨房尺寸\n逐项比较方案':'0-3秒｜展示清单｜先记录需求\n3-15秒｜量尺｜核对尺寸\n15-30秒｜对比｜比较方案',cover:'先看使用需求',coverLayout:'清晰标题与尺寸示意',hook:'收纳不够用，先看哪里？',cta:'按实际情况核对清单',imagePlan:'纸笔示意与清单'})}}]});
};
