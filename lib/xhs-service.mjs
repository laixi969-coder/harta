import {createDecipheriv,createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {z} from 'zod';

// 小红书小程序客服 DC897608 / DC469488, signed JSON envelope and
// wire format from the platform's DC519884 MsgDecrypt example.
const identifier=z.string().min(1).max(180).regex(/^[^\s\p{Cc}]+$/u);
const envelope=z.object({
  Nonce:identifier, Timestamp:z.int().positive().optional(), TimeStamp:z.int().positive().optional(),
  Encrypt:z.string().min(1).max(256*1024), MsgSignature:z.string()
});
const incoming=z.object({
  ToAppId:identifier, FromOpenId:identifier, MsgId:identifier, MsgType:z.literal('text'),
  Content:z.string().min(1).max(6000), CreateTime:z.int().positive()
});

export function createXhsCredentials(){
  // 32 bytes, unpadded Base64. Use only alphanumerics for copy/paste in the console.
  let encodingAESKey;
  do {encodingAESKey=randomBytes(32).toString('base64').slice(0,-1);}
  while(!/^[a-zA-Z0-9]+$/.test(encodingAESKey));
  return {token:randomBytes(16).toString('hex'),encodingAESKey};
}

function check(condition){
  if(!condition)throw new Error();
}
function authenticate(token,timestamp,nonce,signature,encrypt){
  check(/^\d{10}$/.test(timestamp)&&Math.abs(Math.floor(Date.now()/1000)-Number(timestamp))<=300);
  check(/^[0-9a-f]{40}$/i.test(signature));
  const parts=[token,String(timestamp),nonce];
  if(encrypt)parts.push(encrypt);
  const expected=createHash('sha1').update(parts.sort().join('')).digest();
  check(timingSafeEqual(expected,Buffer.from(signature,'hex')));
}

function decrypt(encrypt,key,appId){
  const bytes=Buffer.from(encrypt,'base64');
  check(bytes.length>=32&&bytes.length%32===0&&bytes.toString('base64')===encrypt);
  const decoder=createDecipheriv('aes-256-cbc',key,key.subarray(0,16));
  // The protocol pads to 32 bytes, not AES's native 16-byte block.
  decoder.setAutoPadding(false);
  const padded=Buffer.concat([decoder.update(bytes),decoder.final()]);
  const pad=padded.at(-1);
  check(pad>=1&&pad<=32&&padded.subarray(-pad).equals(Buffer.alloc(pad,pad)));
  const frame=padded.subarray(0,-pad);
  // random[16] + big-endian JSON byte count[4] + UTF-8 JSON + recipient app ID
  const end=20+frame.readUInt32BE(16);
  check(end<frame.length&&frame.subarray(end).equals(Buffer.from(appId)));
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(frame.subarray(20,end)));
}

export function verifyXhsRequest({method,query,body,appId,token,encodingAESKey}={}){
  try{
    identifier.parse(appId);
    identifier.parse(token);
    check(typeof encodingAESKey==='string'&&/^[A-Za-z0-9+/]{43}$/.test(encodingAESKey));
    const key=Buffer.from(encodingAESKey,'base64');
    if(method==='GET'){
      const get=name=>{
        const values=query.getAll(name);
        check(values.length===1);
        return identifier.parse(values[0]);
      };
      authenticate(token,get('timestamp'),get('nonce'),get('signature'));
      return {response:get('echostr')};
    }
    check(method==='POST');
    const {Nonce,Timestamp,TimeStamp,Encrypt,MsgSignature}=envelope.parse(body);
    // DC519884 spells the field both ways. Reject ambiguous input.
    check((Timestamp===undefined)!==(TimeStamp===undefined));
    authenticate(token,Timestamp??TimeStamp,Nonce,MsgSignature,Encrypt);
    const payload=decrypt(Encrypt,key,appId);
    check(payload&&typeof payload==='object'&&!Array.isArray(payload));
    check(!Object.hasOwn(payload,'ToAppId')||payload.ToAppId===appId);
    // Signed platform events and media are not evidence of a text reply or payment.
    if(payload.MsgType!=='text')return {response:'success'};
    const {MsgId,FromOpenId,Content,CreateTime}=incoming.parse(payload);
    check(Content.trim()&&CreateTime*1000<=Date.now());
    const threadId=createHash('sha256').update(JSON.stringify([appId,FromOpenId])).digest('hex');
    return {response:'success',event:{
      type:'received',eventId:MsgId,accountId:appId,externalId:FromOpenId,threadId,
      name:'小红书客户 · '+threadId.slice(0,6),text:Content,
      occurredAt:new Date(CreateTime*1000).toISOString(),consent:true
    }};
  }catch{
    // Never return the decrypted body, credentials or details about which check failed.
    throw Object.assign(new Error('小红书推送校验失败'),{statusCode:403});
  }
}
