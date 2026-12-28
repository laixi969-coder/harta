import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync, backup as sqliteBackup } from 'node:sqlite';
import { acquireDataLock } from './data-lock.mjs';
import {decryptSecretValue,encryptSecretValue} from './secret-config.mjs';
const excluded=new Set(['sessions.json','share-index','services','logs','browser-profiles','hosted-browser','platform-auth','.runtime-owner','.maintenance']);
const hash=buffer=>crypto.createHash('sha256').update(buffer).digest('hex');
const safe=name=>typeof name==='string'&&name.length<2000&&!name.includes('\\')&&!path.isAbsolute(name)&&name.split('/').every(p=>p&&p!=='.'&&p!=='..');
function files(root,relative='') {
 const result=[];
 for(const item of fs.readdirSync(path.join(root,relative),{withFileTypes:true})){
  if(excluded.has(item.name)||item.name.endsWith('-wal')||item.name.endsWith('-shm')||item.name.endsWith('.log'))continue;
  const next=path.posix.join(relative,item.name),stat=fs.lstatSync(path.join(root,next));
  if(stat.isSymbolicLink())throw new Error('备份不接受符号链接：'+next);
  if(stat.isDirectory())result.push(...files(root,next));else if(stat.isFile())result.push(next);
 }
 return result;
}
function validateWechatKey(root) {
 const directory=path.join(root,'wechat');if(!fs.existsSync(directory))return;
 for(const name of fs.readdirSync(directory).filter(name=>/^[a-f0-9]{64}\.json$/.test(name))){
  try{const row=JSON.parse(fs.readFileSync(path.join(directory,name),'utf8')),key=fs.readFileSync(path.join(directory,'key')),d=crypto.createDecipheriv('aes-256-gcm',key,Buffer.from(row.iv,'base64'));d.setAuthTag(Buffer.from(row.tag,'base64'));JSON.parse(Buffer.concat([d.update(Buffer.from(row.value,'base64')),d.final()]).toString('utf8'));}
  catch{throw new Error('公众号凭证缺少匹配的密钥，备份或恢复已停止');}
 }
}
// Secret helpers enforce file permissions. Only use them on the new copy,
// after every file (including the connection key) has been copied.
function verifyCustomerSyncCopy(root,{restore=false}={}){
 const dir=path.join(root,'customer-sync');
 if(!fs.existsSync(dir))return;
 for(const name of fs.readdirSync(dir).filter(n=>/^[a-f0-9]{64}\.json$/.test(n))){
  const file=path.join(dir,name);
  try{
   const {payload}=JSON.parse(fs.readFileSync(file,'utf8'));
   const row=JSON.parse(decryptSecretValue(file,payload));
   if(row.scope+'.json'!==name||!['wecom-kf','xhs-service'].includes(row.connector))throw new Error();
   if(restore&&row.connector==='wecom-kf'){
    Object.assign(row,{paused:true,nextAt:0,revision:crypto.randomUUID(),error:'已从备份恢复，请确认后继续同步'});
    fs.writeFileSync(file,JSON.stringify({nextAt:0,payload:encryptSecretValue(file,JSON.stringify(row))}),{mode:0o600});
   }
  }catch{throw new Error('跟进同步连接无效或缺少匹配的密钥，备份或恢复已停止');}
 }
}
function validateModelKey(root) {
 for (const name of ['llm.json','image-model.json']) {
 const file=path.join(root,name);if(!fs.existsSync(file))continue;
 const data=JSON.parse(fs.readFileSync(file,'utf8'));
 for (const p of Object.values(data.providers||{}))if(p.apiKey?.startsWith('harta-secret-v1:')){
  try{const key=fs.readFileSync(path.join(root,'.model-key')),b=Buffer.from(p.apiKey.slice('harta-secret-v1:'.length),'base64'),d=crypto.createDecipheriv('aes-256-gcm',key,b.subarray(0,12));d.setAuthTag(b.subarray(-16));d.update(b.subarray(12,-16));d.final();}catch{throw new Error('模型凭证缺少匹配的密钥，恢复已停止');}
 }
 }
 const research=path.join(root,'research.json');if(fs.existsSync(research)){
  const data=JSON.parse(fs.readFileSync(research,'utf8'));
  for (const field of ['keywordKey','searchKey'])if(typeof data[field]==='string'&&data[field].startsWith('harta-secret-v1:')){
   try{const key=fs.readFileSync(path.join(root,'.model-key')),b=Buffer.from(data[field].slice('harta-secret-v1:'.length),'base64'),d=crypto.createDecipheriv('aes-256-gcm',key,b.subarray(0,12));d.setAuthTag(b.subarray(-16));d.update(b.subarray(12,-16));d.final();}catch{throw new Error('研究数据源凭证缺少匹配的密钥，恢复已停止');}
  }
 }
}
function validateDatabase(file){
 const db=new DatabaseSync(file,{readOnly:true});
 try{
  if(Object.values(db.prepare('PRAGMA quick_check').get())[0]!=='ok')throw new Error('数据库完整性检查失败');
  if(path.basename(file)==='openfind.sqlite'){
   const keyFile=path.join(path.dirname(file),'.credential-key');
   if(!fs.existsSync(keyFile)||fs.readFileSync(keyFile).length!==32)throw new Error('业务数据库缺少有效凭证密钥');
   const key=fs.readFileSync(keyFile);
   for(const r of db.prepare("SELECT value FROM config WHERE value <> '' AND (key LIKE 'xhs.key.%' OR key LIKE 'douyin.key.%' OR key='llm:key' OR key='token' OR key LIKE 'cookie:%')").all()){
    try{const b=Buffer.from(r.value,'base64'),d=crypto.createDecipheriv('aes-256-gcm',key,b.subarray(0,12));d.setAuthTag(b.subarray(-16));d.update(b.subarray(12,-16));d.final();}catch{throw new Error('业务凭证与密钥不匹配，恢复已停止');}
   }
  }
 }finally{db.close();}
}
export async function createBackup(dataDir,destination,{offline=false}={}) {
 if(!offline)throw new Error('请先停止 Harta，并显式声明 offline');
 dataDir=path.resolve(dataDir);destination=path.resolve(destination);
 if(!fs.existsSync(dataDir)||!fs.lstatSync(dataDir).isDirectory())throw new Error('业务数据目录不存在或不是实际目录');
 dataDir=fs.realpathSync(dataDir);
 destination=path.join(fs.realpathSync(path.dirname(destination)),path.basename(destination));
 if(destination===dataDir||destination.startsWith(dataDir+path.sep))throw new Error('备份目录必须在业务数据目录之外');
 const release=acquireDataLock(dataDir,'maintenance');let created=false;
 try{
  fs.mkdirSync(destination,{mode:0o700});created=true;fs.mkdirSync(path.join(destination,'data'),{mode:0o700});
  const names=files(dataDir);
  for(const name of names){const from=path.join(dataDir,name),to=path.join(destination,'data',name);fs.mkdirSync(path.dirname(to),{recursive:true,mode:0o700});
   if(name.endsWith('.sqlite')){const db=new DatabaseSync(from,{readOnly:true});try{await sqliteBackup(db,to);}finally{db.close();}}else fs.copyFileSync(from,to);
   fs.chmodSync(to,0o600);
  }
  validateModelKey(path.join(destination,'data'));validateWechatKey(path.join(destination,'data'));
  verifyCustomerSyncCopy(path.join(destination,'data'));
  for(const name of names.filter(n=>n.endsWith('.sqlite')))validateDatabase(path.join(destination,'data',name));
  const manifest={version:1,createdAt:new Date().toISOString(),excluded:[...excluded],files:names.map(name=>{const b=fs.readFileSync(path.join(destination,'data',name));return {name,size:b.length,sha256:hash(b)};})};
  fs.writeFileSync(path.join(destination,'manifest.json'),JSON.stringify(manifest,null,2),{mode:0o600});return {files:names.length,destination};
 }catch(e){if(created)fs.rmSync(destination,{recursive:true,force:true});throw e;}finally{release();}
}
export function restoreBackup(source,destination){
 source=path.resolve(source);destination=path.resolve(destination);
 if(fs.existsSync(destination))throw new Error('恢复仅允许新的空目标路径，不能覆盖现有业务');
 if(fs.lstatSync(source).isSymbolicLink()||fs.lstatSync(path.join(source,'manifest.json')).isSymbolicLink()||fs.lstatSync(path.join(source,'data')).isSymbolicLink())throw new Error('恢复不接受符号链接');
 const manifest=JSON.parse(fs.readFileSync(path.join(source,'manifest.json'),'utf8'));
 if(manifest.version!==1||!Array.isArray(manifest.files)||manifest.files.length>100000)throw new Error('备份清单格式无效');
 const names=new Set();
 for(const row of manifest.files){
  if(!safe(row.name)||names.has(row.name)||row.name.split('/').some(p=>excluded.has(p)))throw new Error('备份清单路径不安全或重复');names.add(row.name);
  let current=path.join(source,'data');for(const part of row.name.split('/')){current=path.join(current,part);if(fs.lstatSync(current).isSymbolicLink())throw new Error('恢复不接受符号链接');}
  if(!fs.statSync(current).isFile())throw new Error('备份条目不是文件');
  const b=fs.readFileSync(current);if(b.length!==row.size||hash(b)!==row.sha256)throw new Error('备份文件校验失败');
 }
 for(const name of files(path.join(source,'data')))if(!names.has(name))throw new Error('备份存在清单以外的文件');
 validateModelKey(path.join(source,'data'));validateWechatKey(path.join(source,'data'));
 for(const name of names)if(name.endsWith('.sqlite'))validateDatabase(path.join(source,'data',name));
 fs.mkdirSync(destination,{mode:0o700});
 try{
  for(const name of names){const to=path.join(destination,name);fs.mkdirSync(path.dirname(to),{recursive:true,mode:0o700});fs.copyFileSync(path.join(source,'data',name),to);fs.chmodSync(to,0o600);
   if (name === 'auth.json') {
    const auth = JSON.parse(fs.readFileSync(to, 'utf8'));
    delete auth.activations;
    fs.writeFileSync(to, JSON.stringify(auth), {mode:0o600});
   }
   if (/^browser-connections\/[a-f0-9-]{36}\.json$/.test(name)) {
    const connection = JSON.parse(fs.readFileSync(to, 'utf8'));
    connection.status = 'revoked';
    delete connection.pairHash;
    delete connection.tokenHash;
    delete connection.accountBinding;
    fs.writeFileSync(to, JSON.stringify(connection), {mode:0o600});
   }
   if(name.endsWith('openfind.sqlite')){const db=new DatabaseSync(to);try{db.exec("UPDATE config SET value='' WHERE key LIKE 'cookie:%' OR key='cookie'");}finally{db.close();}}
   if(/^workspaces\/[^/]+\.json$/.test(name)){const s=JSON.parse(fs.readFileSync(to,'utf8'));for(const c of s.customers||[])for(const p of c.packs||[]){p.shareToken='';p.sharePath='';p.shareExpiresAt=0;}fs.writeFileSync(to,JSON.stringify(s),{mode:0o600});}
   if(name.endsWith('/harta.json')){const r=JSON.parse(fs.readFileSync(to,'utf8'));r.enabled=false;r.schedule={...r.schedule,enabled:false};r.connections=[];fs.writeFileSync(to,JSON.stringify(r),{mode:0o600});}
  }
  verifyCustomerSyncCopy(destination,{restore:true});
  fs.writeFileSync(path.join(destination,'sessions.json'),'{}',{mode:0o600});
  return {files:names.size,destination,schedulesEnabled:false};
 }catch(e){fs.rmSync(destination,{recursive:true,force:true});throw e;}
}
