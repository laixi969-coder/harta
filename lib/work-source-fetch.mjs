import {Agent,fetch as undiciFetch} from 'undici';
import {assertPublicUrl,publicLookup} from './recon.mjs';
import {parseDataEndpoint,readDataText} from './data-endpoint.mjs';

// User-triggered import only. Reject redirects and resolve public hosts at the
// socket, so credentials cannot be forwarded to a redirected or private host.
export async function fetchWorkSource({url,token=''}={}, {allowLocal=false,fetcher=undiciFetch,validate=assertPublicUrl,dispatcher}={}) {
 const {url:parsed,loopback}=parseDataEndpoint(url,allowLocal);
 if(typeof token!=='string'||token.length>4096||/[\x00-\x1f\x7f]/.test(token))throw new Error('接口密钥格式不正确');
 const target=loopback?parsed:await validate(parsed.href);
 const agent=dispatcher||(!loopback?new Agent({connect:{lookup:publicLookup,timeout:10000}}):null);
 try{
  const headers={accept:'application/json, application/x-ndjson, text/csv, text/plain'};if(token){headers.authorization='Bearer '+token;headers['x-ingest-token']=token;}
  let res;try{res=await fetcher(target.href,{headers,redirect:'manual',signal:AbortSignal.timeout(20000),...(agent?{dispatcher:agent}:{})});}catch{throw new Error('数据接口连接失败，请检查地址和网络');}
  if(res.status>=300&&res.status<400){await res.body?.cancel();throw new Error('数据接口返回跳转，请直接填写最终地址');}
  if(!res.ok){await res.body?.cancel();throw new Error(`数据接口返回 HTTP ${res.status}，请检查权限`);}
  const text=await readDataText(res,500000,'接口数据超过 500 KB，请分批导出');if(!text.trim())throw new Error('数据接口没有返回内容');return text;
 }finally{if(!dispatcher&&agent)await agent.destroy();}
}
