// Explicit opt-in only. Use the installed Harta writer and reviewer with fresh,
// synthetic workspace IDs. The normal request and spend limits still apply.
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {ADMIN_EMAIL,workspaceId} from '../lib/auth.mjs';
import {withModelAccount} from '../lib/model-spend.mjs';
import {businessStoreDirectory} from '../lib/model-budget.mjs';
import {llmReady} from '../lib/llm.mjs';
import {writeWorkspace,readWorkspace} from '../lib/workspace.mjs';
import {generateProductionReviewed,saveProductionDraft} from '../lib/growth-workspace.mjs';
import {productionIssues,productionDocument} from '../js/production-workflow.js';

const samples=[
  {id:'store',name:'陶艺工作室',goal:'sales',platform:'小红书',format:'image',title:'朋友搬家，送一只手作杯',pitch:'陶艺杯，可在杯底刻不超过六个汉字。',material:'蓝釉、白釉两款，刻字在杯底。未提供工期、价格、包装、配送信息。',reader:'想给好友留一份搬家纪念的人'},
  {id:'service',name:'厨房收纳工作室',goal:'leads',platform:'抖音',format:'video',title:'盒子放进去了，柜门怎么关不上？',pitch:'为杭州家庭提供厨房收纳布局建议。',material:'先看是盒盖顶住门板，还是盒身碰到铰链。可用收纳盒、卷尺和现场橱柜演示。可站内私信咨询布局，不提供施工安装，未提供价格。',reader:'正想换收纳盒的杭州家庭'},
  {id:'teaching',name:'表达练习室',goal:'spread',platform:'小红书',format:'image',title:'孩子说今天挺好，怎么接下去？',pitch:'亲子沟通练习，提供开放式提问示例。',material:'从放学路上一件小事开始。可以先分享大人自己看到的一件事，再听孩子愿不愿意接。孩子不想聊就停，不承诺效果。',reader:'接孩子放学时容易连着问问题的家长'}
];
const [file,...ids]=process.argv.slice(2);
if(!file || ids.some(id=>!samples.some(s=>s.id===id)))throw Error('请指定新报告路径，可选 store service teaching。运行会调用已配置的文本模型。');
if(!llmReady())throw Error('未配置文本模型');
const report={synthetic:true,createdAt:new Date().toISOString(),cases:[]};
fs.writeFileSync(file,JSON.stringify(report),{flag:'wx',mode:0o600});
for(const sample of samples.filter(s=>!ids.length||ids.includes(s.id))){
  const {id,name,goal,platform,format,title,pitch,material,reader}=sample;
  const email='delivery-test-'+randomUUID()+'@example.invalid';
  const workspace=path.join('data','workspaces',workspaceId(email)+'.json');
  const budget=path.dirname(businessStoreDirectory(email,id));
  if(fs.existsSync(workspace)||fs.existsSync(budget))throw Error('验收空间已存在');
  const customer={id,name,pitch,hunt:'其他行业',salesMaterial:material,growthGoal:goal,
    creatorProfile:{version:1,fields:{audience:reader,voice:'清楚、具体、克制'}},
    drops:[{id:'draft',tier:'今日',origin:{mode:'legacy',goal,format},shells:{[platform]:[{title,body:pitch,cover:title}]}}]};
  try {
    writeWorkspace(email,{seedVersion:999,customers:[customer],acquisition:{works:[]}});
    const input={customerId:id,packId:'draft',index:0,platform,format,workingFields:{title}};
    const result=await withModelAccount(ADMIN_EMAIL,()=>generateProductionReviewed(email,input));
    saveProductionDraft(email,{...input,version:0,fields:{...result.fields,title}});
    const fields=readWorkspace(email).customers[0].drops[0].productionDrafts[platform+'|0'].fields;
    if(fields.script!==result.fields.script)throw Error('回读与生成不一致');
    const issues=productionIssues(fields,false,platform,null,format);
    report.cases.push({sample,fields,issues,review:result.factReview,warnings:result.warnings,document:productionDocument(fields,format,platform)});
    fs.writeFileSync(file,JSON.stringify(report,null,2));
    console.log(id,result.factReview.status,'核对提示',result.warnings.length,'制作提示',issues.length);
  }finally{
    fs.rmSync(workspace,{force:true});
    fs.rmSync(budget,{recursive:true,force:true});
  }
}
