// Replay an anonymous synthetic batch through the same blinded review as the UI.
// The fixed labels are a test oracle, never claimed as human judgements or leads.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { batchReview } from '../lib/acquisition-efficiency.mjs';

const examples=[
  ['花瓶哪里买？','irrelevant'],['橱柜拉篮怎么买？','fit'],['地毯哪里买？','irrelevant'],
  ['铰链配件怎么买？','fit'],['床头灯哪里买？','irrelevant'],['壁挂画哪里买？','irrelevant'],
  ['调味架哪里买？','fit'],['椅子哪里买？','irrelevant'],['厨房分隔板怎么买？','fit'],
  ['桌布哪里买？','irrelevant'],['收纳盒哪里买？','fit'],
  ['旧柜拉篮遇到合页就卡住，单独拆换行不行？','fit','dateUnknown'],['请问一下多少钱？','incomplete'],
  ['已经买好了，谢谢','closed'],['好看，收藏了','irrelevant'],
];
const labels=new Map(examples);
const db=new DatabaseSync(':memory:');
try {
  db.exec('CREATE TABLE entities(kind TEXT,id TEXT,value TEXT,PRIMARY KEY(kind,id))');
  const put=(kind,row)=>db.prepare('INSERT INTO entities VALUES(?,?,?)').run(kind,row.id,JSON.stringify(row));
  const note={id:'dy:n',title:'厨房收纳',source:'live',platform:'douyin',authorId:'seller'};
  put('notes',note);
  const at=n=>new Date(Date.UTC(2026,10,1,10,0,n)).toISOString();
  const commentIds=examples.map(([body,,date],i)=>{
    const id='dy:'+i;
    put('comments',{id,body,noteId:note.id,source:'live',platform:'douyin',authorId:'person'+i,createdAt:date==='dateUnknown'?'':at(-i)});
    return id;
  });
  put('workflows',{id:'batch',status:'completed',input:{keyword:'收纳',platform:'douyin',mode:'live'},
    createdAt:at(1),finishedAt:at(10),selectedNoteIds:[note.id],commentIds});
  const act=(action,fields={})=>batchReview(db,{},'sample',{action,flowId:'batch',...fields});
  let {review}=act('start');
  while(review.next) {
    assert.equal(review.results,null);
    const {id,quote}=review.next;
    assert.deepEqual(Object.keys(review.next).sort(),['id','quote','title']);
    review=act('judge',{sampleId:id,revision:review.revision,verdict:labels.get(quote)}).review;
  }
  const {current,trial,sampled,sampleHits,sampleJudged,decisions}=review.results;
  assert.deepEqual([current.total,current.hits,current.firstRank,trial.total,trial.hits,trial.firstRank],[10,4,2,10,5,1]);
  assert.deepEqual([sampled,sampleJudged,sampleHits],[4,3,1]);
  assert.deepEqual([current.firstSeconds,trial.firstSeconds,act('open').batches[0].firstMinutes],[null,null,null]);
  console.log(`合成样本 ${examples.length} 条，预设核实结果，未接触真实客户。`);
  for(const [name,row] of [['原排序',current],['业务词优先',trial]])
    console.log(`${name}前 ${row.total} 条，已判定 ${row.judged} 条，命中 ${row.hits} 条，首次命中第 ${row.firstRank} 条，人工用时未知。`);
  console.log(`共同排除中抽查 ${sampled} 条，已判定 ${sampleJudged} 条，遗漏 ${sampleHits} 条。首位有效联系人用时未知。`);
  for(const d of decisions.filter(row=>row.missed))console.log('抽查遗漏原话　'+d.quote+'　'+d.reason);
} finally {
  db.close();
}
