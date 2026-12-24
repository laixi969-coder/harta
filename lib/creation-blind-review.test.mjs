import {describe,expect,it} from 'vitest';
import {prepareBlindReview,blindReviewPage,decodeBlindReview} from '../evals/creation/blind-review.mjs';

const pairs=Array.from({length:4},(_,i)=>({id:'case-'+i,topic:'柜门怎么量？',baseline:'测柜内尺寸。',candidate:'先量铰链旁的净宽。'}));
const blank={editMinutes:null,shootMinutes:null};
describe('离线经营者盲评',()=>{
  it('分组随机换位，只有组织者密钥记录版本，选择及用时可还原，空值保留',()=>{
    let i=0;
    const {reviewer,key}=prepareBlindReview(pairs,{flip:()=>i++%2});
    const html=blindReviewPage(reviewer);
    expect(html).not.toMatch(/baseline|candidate|case-0/);
    expect(reviewer.cases[0].A).toBe(pairs[0].baseline);
    expect(reviewer.cases[1].A).toBe(pairs[1].candidate);
    expect(key.cases[1].copies.candidate).toMatchObject({text:pairs[1].candidate,sha256:expect.stringMatching(/^[0-9a-f]{64}$/)});
    const report={session:reviewer.session,rows:reviewer.cases.map(({id},idx)=>({id,choice:['tie','A','neither',null][idx],A:{editMinutes:idx===1?0:null,shootMinutes:idx===1?3.5:null},B:blank}))};
    expect(JSON.stringify(report)).not.toMatch(/baseline|candidate|case-0/);
    expect(decodeBlindReview(key,report).rows.map(r=>r.choice)).toEqual(['tie','candidate','neither',null]);
    expect(decodeBlindReview(key,report).rows[1].times).toEqual({candidate:{editMinutes:0,shootMinutes:3.5},baseline:blank});
    expect(()=>decodeBlindReview(key,{...report,session:'other'})).toThrow('不匹配');
    expect(()=>decodeBlindReview(key,{...report,rows:[report.rows[0],report.rows[0]]})).toThrow('无效');
  });
  it('稿件作为文字渲染，缺字段和重复编号无法开始',()=>{
    const {reviewer}=prepareBlindReview([{...pairs[0],candidate:'<img onerror=alert(1)>'}]);
    expect(blindReviewPage(reviewer)).toContain('&lt;img onerror=alert(1)&gt;');
    expect(()=>prepareBlindReview([pairs[0],pairs[0]])).toThrow('重复');
    expect(()=>prepareBlindReview([{...pairs[0],candidate:''}])).toThrow('两份成稿');
  });
  const brief={platform:'抖音',format:'video',goal:'有效客资',materials:['内部清单 v3'],conditions:'手机单人拍摄'};
  it('锁定同题条件，试拍、补拍和弃用理由随版本解盲，缺数保持空白',()=>{
    const {reviewer,key}=prepareBlindReview([{...pairs[0],brief}],{flip:()=>1,synthetic:true});
    const {id,lock}=reviewer.cases[0],html=blindReviewPage(reviewer);
    expect(html).toContain('答案镜头试拍可用');
    expect(html).not.toContain('下载包与成稿相符');
    const A={...blank,reshootMinutes:0,opening:'pass',answer:'fail'};
    const B={...blank,reshootMinutes:null,opening:null,answer:null};
    const row={id,lock,choice:'neither',reason:'合成练习，两个开场都需改',A,B};
    const decode=change=>decodeBlindReview(key,{session:key.session,rows:[{...row,...change}]});
    expect(decode({})).toMatchObject({synthetic:true,rows:[{brief,choice:'neither',reason:row.reason,
      times:{candidate:{reshootMinutes:0},baseline:{reshootMinutes:null}},inspection:{candidate:{opening:'pass',answer:'fail'}}}]});
    expect(()=>decode({reason:'  '})).toThrow('弃用');
    expect(()=>decode({lock:'wrong'})).toThrow('不匹配');
    expect(()=>decode({A:{...A,answer:'checked'}})).toThrow('核对');
    expect(()=>decode({A:{...A,reshootMinutes:-1}})).toThrow('分钟');
    key.cases[0].brief.materials[0]='已换素材';
    expect(()=>decode({})).toThrow('不匹配');
    expect(()=>prepareBlindReview([{...pairs[0],brief:{...brief,conditions:''}}])).toThrow('制作条件');
  });
  it('图文核对下载包，陌生读者页面不含题目、参考资料和另一稿，回答按原文解盲',()=>{
    const {reviewer,key}=prepareBlindReview([{...pairs[0],brief:{...brief,format:'image'}}],{flip:()=>0,synthetic:true});
    const {id,lock}=reviewer.cases[0];
    expect(blindReviewPage(reviewer)).toContain('下载包与成稿相符');
    const arm={...blank,reshootMinutes:null,bundle:'pass'};
    const owner={session:key.session,rows:[{id,lock,choice:'B',A:arm,B:arm}]};
    expect(decodeBlindReview(key,owner).rows[0].inspection.baseline.bundle).toBe('pass');
    const html=blindReviewPage(reviewer,'A');
    expect(html).toContain(pairs[0].baseline);
    expect(html).not.toMatch(/内部清单|铰链旁|柜门怎么量|下载包与成稿相符/);
    const judgment='合成练习的读者原话';
    expect(decodeBlindReview(key,{session:key.session,readerArm:'A',rows:[{id,lock,judgment}]}).rows[0]).toMatchObject({version:'baseline',judgment});
  });
});
