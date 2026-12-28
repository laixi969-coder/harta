import {createCipheriv,createHash,randomBytes} from 'node:crypto';
import {afterEach,expect,it,vi} from 'vitest';
import {createXhsCredentials,verifyXhsRequest} from './xhs-service.mjs';

afterEach(()=>vi.useRealTimers());
const auth={appId:'mini-a',...createXhsCredentials()};
const now=()=>Math.floor(Date.now()/1000);
const sign=(...parts)=>createHash('sha1').update(parts.sort().join('')).digest('hex');
const message=()=>({MsgType:'text',ToAppId:auth.appId,FromOpenId:'openid-1',MsgId:'9876543210123456789',
  Content:'已付款，可以预约吗？',CreateTime:now()-10});
function request(payload=message(),credentials=auth,changeFrame=()=>{}){
  const {token,appId,encodingAESKey}=credentials;
  const key=Buffer.from(encodingAESKey,'base64');
  const json=Buffer.from(JSON.stringify(payload));
  const prefix=randomBytes(20);
  prefix.writeUInt32BE(json.length,16);
  const frame=Buffer.concat([prefix,json,Buffer.from(appId)]);
  const pad=32-frame.length%32;
  const data=Buffer.concat([frame,Buffer.alloc(pad,pad)]);
  changeFrame(data);
  const cipher=createCipheriv('aes-256-cbc',key,key.subarray(0,16)).setAutoPadding(false);
  const Encrypt=Buffer.concat([cipher.update(data),cipher.final()]).toString('base64');
  const Timestamp=now(),Nonce='nonce';
  return {...credentials,method:'POST',body:{Timestamp,Nonce,Encrypt,MsgSignature:sign(token,Timestamp,Nonce,Encrypt)}};
}
function denied(input){
  expect(()=>verifyXhsRequest(input)).toThrow(expect.objectContaining({statusCode:403,message:'小红书推送校验失败'}));
}

it('只为已签名且新鲜的验证请求回显一次原值，拒绝重复参数、错误凭据和过期签名',()=>{
  const get=(timestamp=now())=>({...auth,method:'GET',query:new URLSearchParams({
    nonce:'n1',timestamp,signature:sign(auth.token,timestamp,'n1'),echostr:'007890'
  })});
  expect(verifyXhsRequest(get())).toEqual({response:'007890'});
  denied({...get(),token:'another'});
  denied({...get(),encodingAESKey:''});
  denied(get(now()-310));
  denied(get(now()+310));
  const duplicate=get();
  duplicate.query.append('echostr','other');
  denied(duplicate);
});

it('独立 OpenSSL 构造的官方格式报文按原始 ID 和平台时间入账，保留多字节汉字',()=>{
  vi.useFakeTimers().setSystemTime(1760000001000);
  const input={appId:'mini123',token:'00000000000000000000000000000001',
    encodingAESKey:'YWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4MTIzNDU2Nzg',method:'POST',
    body:{Nonce:'r1',Timestamp:1760000001,MsgSignature:'ebaaf0ae26c79746c75d7d376092c74c2d506885',
      Encrypt:'zrdQZeq3yT/B9awEp29tyEstAFbFzibupmY1W9UFM+do3JZ2sZT84zRY+ZZNIEovO966HuvcWgT4+ICKm8i+5M/iRqmNhbyg0izBtIG3ZiHSU1keylcbkEmCOMRIlICuDWD6Y3G7E6vIzsuhOBy1rak10DK0MhKLZtkHWbDkh+JZEdsVGn+TORdfvJMZZDLOrqxZJ7A2WzLedHD+8Lcu9BZX44v1i4J7l9ul5YNJKHfzqfRXlHYmMguHldcFJHHo'}};
  expect(verifyXhsRequest(input)).toEqual({response:'success',event:expect.objectContaining({
    type:'received',eventId:'012345678911234567890',accountId:'mini123',externalId:'client_01',
    occurredAt:new Date(1760000000000).toISOString(),text:'周三能来吗？',consent:true
  })});
});

it('重复推送可去重，不同小程序和客户会话隔离，客户声称付款仅算来信',()=>{
  const original=message(),other={...auth,appId:'mini-b'};
  const receive=(v,config)=>verifyXhsRequest(request(v,config)).event;
  const first=receive(original);
  expect(first.type).toBe('received');
  expect(receive(original)).toEqual(first);
  expect(receive({...original,MsgId:'second'}).threadId).toBe(first.threadId);
  expect(receive({...original,FromOpenId:'other'}).threadId).not.toBe(first.threadId);
  expect(receive({...original,ToAppId:other.appId},other).threadId).not.toBe(first.threadId);
});

it.each(['order','image','video','event'])('已验签的 %s 消息不生成触达、预约或成交',MsgType=>{
  expect(verifyXhsRequest(request({...message(),MsgType}))).toEqual({response:'success'});
});

it('拒绝裸 JSON、同签名换正文、过期、未授权或应用身份冲突，不泄露私信',()=>{
  const input=request();
  denied({...input,body:message()});
  denied({...input,body:'not-json'});
  denied({...input,body:{...input.body,Nonce:'tampered'}});
  denied({...input,body:{...input.body,Encrypt:request().body.Encrypt}});
  denied({...input,body:{...input.body,TimeStamp:now()}});
  denied({...input,token:''});
  denied({...input,encodingAESKey:createXhsCredentials().encodingAESKey});
  denied({...input,appId:'another-app'});
  denied(request({...message(),ToAppId:'wrong'}));
  vi.useFakeTimers().setSystemTime(Date.now()+320_000);
  denied(input);
});

it('拒绝签名正确但长度、填充、原始编号、文本或发生时间无效的消息',()=>{
  denied(request(message(),auth,data=>data.writeUInt32BE(0xffffffff,16)));
  denied(request(message(),auth,data=>{data[data.length-1]=0;}));
  for(const invalid of [{MsgId:123},{MsgId:'a b'},{FromOpenId:''},{Content:'  '},{CreateTime:now()+60}]){
    denied(request({...message(),...invalid}));
  }
});
