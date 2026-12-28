import {it,expect} from 'vitest';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import crypto from 'node:crypto';import {DatabaseSync} from 'node:sqlite';
import {createBackup,restoreBackup} from './backup.mjs';import {acquireDataLock} from './data-lock.mjs';
import {writeSecretConfig,encryptSecretValue,decryptSecretValue} from './secret-config.mjs';
it('跟进连接恢复后保留游标、暂停自动拉取，不修改原业务或备份，密钥不匹配时两端拒绝',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'harta-sync-backup-'));
 const data=path.join(root,'data'),backup=path.join(root,'backup'),restored=path.join(root,'restored');
 const file=(dir,scope)=>path.join(dir,'customer-sync',scope+'.json');
 const read=(dir,scope)=>fs.readFileSync(file(dir,scope),'utf8');
 const kf={scope:'a'.repeat(64),connector:'wecom-kf',revision:crypto.randomUUID(),paused:false,nextAt:123,
   secret:'fixture-secret',cursor:'saved-cursor'};
 const xhs={scope:'b'.repeat(64),connector:'xhs-service',token:'test-token',verifiedAt:'2026-01-01T00:00:00Z'};
 try{
  for(const row of [kf,xhs]){
   const target=file(data,row.scope),payload=encryptSecretValue(target,JSON.stringify(row));
   fs.writeFileSync(target,JSON.stringify({nextAt:row.nextAt,payload}));
  }
  const original=read(data,kf.scope);
  await createBackup(data,backup,{offline:true});
  restoreBackup(backup,restored);
  const saved=JSON.parse(read(restored,kf.scope));
  expect(saved.nextAt).toBe(0);
  const resumed=JSON.parse(decryptSecretValue(file(restored,kf.scope),saved.payload));
  expect(resumed).toMatchObject({secret:kf.secret,cursor:kf.cursor,paused:true,nextAt:0,error:expect.stringContaining('备份恢复')});
  expect(resumed.revision).not.toBe(kf.revision);
  expect(read(restored,kf.scope)).not.toContain(kf.secret);
  expect(read(data,kf.scope)).toBe(original);
  expect(read(path.join(backup,'data'),kf.scope)).toBe(original);
  expect(read(restored,xhs.scope)).toBe(read(data,xhs.scope));

  fs.writeFileSync(path.join(data,'customer-sync/.model-key'),crypto.randomBytes(32));
  const failed=path.join(root,'failed');
  await expect(createBackup(data,failed,{offline:true})).rejects.toThrow(/跟进同步.*密钥/);
  expect(fs.existsSync(failed)).toBe(false);
  // A historical archive could have an internally valid manifest but lack its key.
  const broken=path.join(root,'incomplete');
  fs.cpSync(backup,broken,{recursive:true});
  const manifest=path.join(broken,'manifest.json'),index=JSON.parse(fs.readFileSync(manifest,'utf8'));
  index.files=index.files.filter(f=>f.name!=='customer-sync/.model-key');
  fs.unlinkSync(path.join(broken,'data/customer-sync/.model-key'));
  fs.writeFileSync(manifest,JSON.stringify(index));
  expect(()=>restoreBackup(broken,failed)).toThrow(/跟进同步.*密钥/);
  expect(fs.existsSync(failed)).toBe(false);
  expect(fs.existsSync(path.join(broken,'data/customer-sync/.model-key'))).toBe(false);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
it('restores account and device history without redeemable invitations or connector credentials', async () => {
 const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harta-restore-credentials-'));
 const data = path.join(root, 'data'), backup = path.join(root, 'backup'), restored = path.join(root, 'restored');
 const email = 'owner@example.test', paired = crypto.randomUUID(), pending = crypto.randomUUID();
 const read = (base, name) => JSON.parse(fs.readFileSync(path.join(base, name), 'utf8'));
 const device = id => 'browser-connections/' + id + '.json';
 try {
  fs.mkdirSync(path.join(data, 'browser-connections'), {recursive:true});
  const auth = {whitelist:[email], users:[{email, role:'sales'}], activations:{[email]:{hash:'fixture'}}};
  fs.writeFileSync(path.join(data, 'auth.json'), JSON.stringify(auth));
  for (const row of [{id:paired, status:'paired', tokenHash:'fixture-token', accountBinding:'fixture-binding'},
                     {id:pending, status:'pending', pairHash:'fixture-pair'}]) {
   fs.writeFileSync(path.join(data, device(row.id)), JSON.stringify({...row,email}));
  }
  await createBackup(data, backup, {offline:true});
  restoreBackup(backup, restored);
  expect(read(restored, 'auth.json')).toEqual({whitelist:auth.whitelist, users:auth.users});
  for (const id of [paired, pending]) expect(read(restored, device(id))).toEqual({id,email,status:'revoked'});
  expect(read(data, device(paired)).status).toBe('paired');
 } finally { fs.rmSync(root, {recursive:true, force:true}); }
});
it('validates the encryption key for image-model credentials in backups',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'harta-image-backup-')),data=path.join(root,'data');fs.mkdirSync(data);
 try{writeSecretConfig(path.join(data,'image-model.json'),{providers:{image:{apiKey:'image-secret'}}});await createBackup(data,path.join(root,'backup'),{offline:true});restoreBackup(path.join(root,'backup'),path.join(root,'restored'));expect(fs.existsSync(path.join(root,'restored/image-model.json'))).toBe(true);fs.writeFileSync(path.join(data,'.model-key'),crypto.randomBytes(32));await expect(createBackup(data,path.join(root,'bad'),{offline:true})).rejects.toThrow(/密钥/);}finally{fs.rmSync(root,{recursive:true,force:true});}
});
it('restores WAL data, encrypted credentials and media; clears sessions and disables schedules',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'harta-backup-')),data=path.join(root,'data'),engine=path.join(data,'openfind/scope/engine');fs.mkdirSync(engine,{recursive:true});
 const key=crypto.randomBytes(32),iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',key,iv),encrypted=Buffer.concat([iv,c.update('dummy-secret'),c.final(),c.getAuthTag()]).toString('base64');
 fs.writeFileSync(path.join(engine,'.credential-key'),key);fs.writeFileSync(path.join(data,'sessions.json'),'sensitive-session');fs.writeFileSync(path.join(data,'openfind/scope/harta.json'),JSON.stringify({enabled:true,schedule:{enabled:true}}));fs.writeFileSync(path.join(data,'asset.txt'),'fixture media');
 const db=new DatabaseSync(path.join(engine,'openfind.sqlite'));db.exec('PRAGMA journal_mode=WAL; CREATE TABLE config(key TEXT PRIMARY KEY,value TEXT);');db.prepare('INSERT INTO config VALUES(?,?)').run('xhs.key.tikhub',encrypted);db.prepare('INSERT INTO config VALUES(?,?)').run('cookie:xiaohongshu',encrypted);
 try{
  const dest=path.join(root,'backup'),restored=path.join(root,'restored');await createBackup(data,dest,{offline:true});restoreBackup(dest,restored);
  expect(fs.readFileSync(path.join(restored,'asset.txt'),'utf8')).toBe('fixture media');expect(JSON.parse(fs.readFileSync(path.join(restored,'sessions.json')))).toEqual({});expect(JSON.parse(fs.readFileSync(path.join(restored,'openfind/scope/harta.json'))).schedule.enabled).toBe(false);
  const restoredDb=new DatabaseSync(path.join(restored,'openfind/scope/engine/openfind.sqlite'));expect(restoredDb.prepare("SELECT value FROM config WHERE key='xhs.key.tikhub'").get().value).toBe(encrypted);expect(restoredDb.prepare("SELECT value FROM config WHERE key='cookie:xiaohongshu'").get().value).toBe('');restoredDb.close();
  expect(()=>restoreBackup(dest,restored)).toThrow(/覆盖/);
  fs.appendFileSync(path.join(dest,'data/asset.txt'),'tampered');expect(()=>restoreBackup(dest,path.join(root,'bad'))).toThrow(/校验/);expect(fs.existsSync(path.join(root,'bad'))).toBe(false);
 }finally{db.close();fs.rmSync(root,{recursive:true,force:true});}
});
it('rejects active data, missing key, traversal and symlinks without partial restore',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'harta-backup-negative-')),data=path.join(root,'data');fs.mkdirSync(data);
 try{
  const release=acquireDataLock(data,'runtime');await expect(createBackup(data,path.join(root,'b'),{offline:true})).rejects.toThrow(/正在运行/);release();
  fs.symlinkSync('/etc/hosts',path.join(data,'link'));await expect(createBackup(data,path.join(root,'b'),{offline:true})).rejects.toThrow(/符号链接/);fs.unlinkSync(path.join(data,'link'));
  await createBackup(data,path.join(root,'b'),{offline:true});fs.writeFileSync(path.join(root,'b/manifest.json'),JSON.stringify({version:1,files:[{name:'../../escape'}]}));expect(()=>restoreBackup(path.join(root,'b'),path.join(root,'out'))).toThrow(/路径/);
  const engine=path.join(data,'engine');fs.mkdirSync(engine);const db=new DatabaseSync(path.join(engine,'openfind.sqlite'));db.exec('CREATE TABLE config(key TEXT,value TEXT)');db.close();await expect(createBackup(data,path.join(root,'missing-key'),{offline:true})).rejects.toThrow(/密钥/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
