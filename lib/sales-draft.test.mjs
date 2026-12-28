import {it,expect} from 'vitest';
import {generateSalesDraft} from './sales-draft.mjs';
const base={request:{system:'规则',user:'原始产品资料',maxTokens:1200},scope:{products:[],skus:[]},reviewContext:{},platform:'抖音'};
it('repairs unsupported facts once and subjects the new text to the same reviewer',async()=>{
 const requests=[],reviews=[];
 const text=await generateSalesDraft({...base,chatFn:async r=>{requests.push(r);return requests.length===1?'这个产品支持声控':'我先核对安装方式，你的书桌旁有插座吗？';},review:async r=>{reviews.push(r.items[0].body);return reviews.length===1?['原始产品资料没有声控依据']:[];}});
 expect(requests).toHaveLength(2);expect(requests[1].user).toContain('没有声控依据');expect(reviews).toHaveLength(2);expect(text).not.toContain('产品支持声控');
});
it('pricing failures cannot be waived by a permissive fact reviewer and retry is bounded',async()=>{
 let writes=0,reviews=0;
 await expect(generateSalesDraft({...base,chatFn:async()=>{writes++;return '只要999元';},review:async()=>{reviews++;return [];}})).rejects.toThrow('仍需核对');
 expect(writes).toBe(2);expect(reviews).toBe(0);
});
it('a broken reviewer fails closed rather than silently using the draft',async()=>{
 let writes=0;
 await expect(generateSalesDraft({...base,chatFn:async()=>{writes++;return '请问使用场景？';},review:async()=>{throw Error('invalid reviewer');}})).rejects.toThrow('核对未完成');expect(writes).toBe(1);
});
it('unsolicited purchase pressure cannot pass just because a reviewer accepts facts',async()=>{
 let calls=0;await expect(generateSalesDraft({...base,salesPlan:{permission:{purchase:false}},chatFn:async()=>{calls++;return '现在就下单';},review:async()=>[]})).rejects.toThrow('仍需核对');expect(calls).toBe(2);
});
it('passes conditional preference wording through the same review without another model round trip',async()=>{
 let reviewed,calls=0;
 const result=await generateSalesDraft({...base,salesPlan:{understanding:{statements:[],hypotheses:[{key:'preference'}]}},chatFn:async()=>{calls++;return '朋友喜欢暖色，可以对比两款的光色。';},review:async r=>{reviewed=r.items[0].body;return [];}});
 expect(result).toBe('如果朋友喜欢暖色，可以对比两款的光色。');
 expect(reviewed).toBe(result);expect(calls).toBe(1);
});

it('偏好未明确时问能改变推荐的参数，避免反复追问谁喜欢',async()=>{
 const requests=[];
 const result=await generateSalesDraft({...base,scope:{products:[{facts:'陶土色外壳配暖白光，白色外壳配自然白光'}],skus:[]},salesPlan:{understanding:{statements:[],hypotheses:[{key:'preference'}]}},question:'送朋友，喜欢暖色，哪款更好？',
  chatFn:async request=>{requests.push(request);return requests.length===1?'暖色是谁的偏好？':'如果想要暖白光，可以看陶土色款。你说的暖色指开灯后的光，还是灯身颜色？';},review:async()=>[]});
 expect(requests[1].user).toContain('会改变推荐');
 expect(result).toContain('开灯后的光');
});

it.each(['在吗？考虑得怎么样了？','我加个微信发给你','还要吗？最后机会','你预算多少？何时到店？'])('即使模型事实检查放行也不接受催促、导流或连续盘问 %s',async text=>{
 const options={...base,salesPlan:{skillId:'followup',permission:{}},chatFn:async()=>text,review:async()=>[]};
 await expect(generateSalesDraft(options)).rejects.toThrow('人工处理');
});
