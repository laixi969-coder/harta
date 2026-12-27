import {expect,it} from 'vitest';
import {understandCustomer} from './customer-understanding.mjs';
import {assertSalesDraft} from './sales-strategy.mjs';

const view=(...texts)=>understandCustomer({conversation:texts.map(text=>({text,direction:'inbound'}))});
it.each(['朋友说预算最多500元，我还没定预算','假如预算最多500元，能做吗？','预算不是500元'])('保留原话但不把转述、假设或否定认作预算 %s',text=>{
  const data=view(text);
  expect(data.currentQuestion).toBe(text);
  expect(data.hypotheses.some(h=>h.key==='price'&&h.resolution)).toBe(false);
  expect(()=>assertSalesDraft('你的预算是500元',null,'',[text])).toThrow('报价');
  expect(()=>assertSalesDraft('你的预算是500元',{products:[],skus:[{priceTerms:'500元'}]},'',[text])).toThrow('预算');
});
it('明确的新预算替代旧预算，转述他人的报价不替代本人预算',()=>{
  const statements=['预算最多500元','朋友说预算最多300元','后来预算调整了，预算上限800元'];
  expect(()=>assertSalesDraft('你的预算是800元',null,'',statements)).not.toThrow();
  expect(()=>assertSalesDraft('你的预算是500元',null,'',statements)).toThrow('报价');
  expect(()=>assertSalesDraft('你的预算是500元',null,'',statements.slice(0,2))).not.toThrow();
  expect(()=>assertSalesDraft('你的预算是500元',null,'',['预算最多500元','预算还没定'])).toThrow('报价');
});
it('仅提时间紧张不假定需要打孔安装',()=>{
  expect(view('没时间周末来试听').nextQuestion).not.toMatch(/打孔|安装/);
});
