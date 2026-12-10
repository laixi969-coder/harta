import { afterEach, beforeEach, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { operationsDashboard } from './operations-dashboard.mjs';
import { workspaceId } from './auth.mjs';
import { businessStoreDirectory } from './model-budget.mjs';

let base;
const email = 'ops-member@example.test';
const users = [{ email, role:'sales', hasPassword:true }, { email:'staff@example.test',role:'admin',hasPassword:true }];
const report = (days = 7) => operationsDashboard(days, { base, now:new Date('2026-11-12T12:00:00Z'), users, whitelist:[...users.map(u => u.email),'invited@example.test'], openings:[{planName:'工作室'}] });
beforeEach(() => { base = fs.mkdtempSync(path.join(os.tmpdir(), 'harta-operations-')); });
afterEach(() => fs.rmSync(base, { recursive:true, force:true }));

it('opens a historical account without creating a workspace or budget database', async () => {
  const r = await report();
  expect(r.costs).toMatchObject({calls:0,estimatedUsd:null});
  expect(r.access).toEqual({enabled:1,invited:1,disabled:0,reset:0});
  expect(r.openings).toEqual([{plan:'工作室',count:1}]);
  expect(r.members).toHaveLength(1);
  expect(r.members[0]).toMatchObject({email,segment:'awaitingSetup',activeDays:0,calls:0,estimatedUsd:null});
  expect(fs.readdirSync(base)).toEqual([]);
});
it('reports partial prices, old reservations and different statement currencies independently', async () => {
  fs.mkdirSync(path.join(base,'data'));
  const db = new DatabaseSync(path.join(base,'data/model-spend.sqlite'));
  db.exec(`CREATE TABLE spend(day,owner,cents,calls);
    CREATE TABLE model_calls(day,owner,model,input_tokens,output_tokens,estimated_usd,elapsed_ms,state);
    CREATE TABLE statements(periodEnd,currency,cents);`);
  const owner = createHash('sha256').update(email).digest('hex');
  const spend = db.prepare('INSERT INTO spend VALUES(?,?,?,?)');
  for (const id of [owner, '*']) {
    spend.run('2026-11-12',id,120,2);
    spend.run('2026-11-07',id,20,1);
    spend.run('2026-11-02',id,9000,100);
  }
  const call = db.prepare('INSERT INTO model_calls VALUES(?,?,?,?,?,?,?,?)');
  call.run('2026-11-12',owner,'model-a',200,100,0.005,2000,'completed');
  call.run('2026-11-12',owner,'model-b',null,null,null,100,'http_error');
  call.run('2026-11-02',owner,'model-a',0,0,0,500,'completed');
  db.exec("INSERT INTO statements VALUES('2026-11-10','CNY',1200),('2026-11-11','USD',200)");
  db.close();
  const r = await report();
  expect(r.costs).toMatchObject({calls:3, detailed:2, priced:1, estimatedUsd:0.005, reservedCents:140});
  expect(r.costs.previous).toEqual({calls:100, reservedCents:9000, detailed:1, priced:1, estimatedUsd:0});
  expect(r.members[0]).toMatchObject({calls:3, priced:1, estimatedUsd:0.005});
  expect(r.costs.bills).toEqual([{currency:'CNY',cents:1200,count:1},{currency:'USD',cents:200,count:1}]);
  expect(r.costs.monthlyBills[0]).toEqual({month:'2026-11',currency:'CNY',cents:1200});
  expect(r.costs.accounts).toEqual([{account:email,cents:140,calls:3}]);
  expect(r.costs.accountCosts).toEqual([{account:email,attempts:2,priced:1,estimatedUsd:0.005}]);
  expect(r.daily.at(-1)).toMatchObject({calls:2,estimatedUsd:0.005,priced:1});
  expect(r.daily.find(d=>d.day==='2026-11-07').estimatedUsd).toBeUndefined();
  expect(r.costs.models.find(m=>m.model==='model-b').inputTokens).toBeNull();
});
it('counts business events, returning members, exclusive contact sources and daily request buckets', async () => {
  const dir = path.join(base,'data','workspaces');
  fs.mkdirSync(dir,{recursive:true});
  const space = {customers:[{id:'real',drops:[{createdAt:'2026-11-02'},{date:'2026-11-12'},{demo:true,date:'2026-11-11'}]},{id:'demo',demo:true}],acquisition:{
    publications:[{customerId:'real',status:'published',recordedAt:'2026-11-12'},{customerId:'demo',status:'published',recordedAt:'2026-11-12'}],
    leads:[{id:'lead1',customerId:'real',platform:'xhs',authorId:'person',sourcePaths:['active']},{id:'lead2',customerId:'real',platform:'xhs',authorId:'person',sourcePaths:['content']}],
  }};
  for (const user of users) fs.writeFileSync(path.join(dir,workspaceId(user.email)+'.json'),JSON.stringify(space));
  const engine = businessStoreDirectory(email,'real',base);
  fs.mkdirSync(engine,{recursive:true});
  const db = new DatabaseSync(path.join(engine,'openfind.sqlite'));
  db.exec('CREATE TABLE entities(kind,id,value)');
  const put = db.prepare("INSERT INTO entities VALUES('requestUsage',?,?)");
  for (const key of ['day:2026-11-12','flow:sample','day:2026-10-01']) put.run(key,JSON.stringify({api:3,model:1,providers:{example:3,review:1}}));
  db.close();
  const r = await report();
  expect(r.issues).toEqual([]);
  expect(r.audience).toEqual({current:1,previous:1,returning:1,businesses:1,withBusiness:1});
  expect(r.sources).toMatchObject({active:0,content:0,both:1,unknown:0});
  expect(r.members[0]).toMatchObject({segment:'active',activeDays:1,lastActive:'2026-11-12',outcomes:{contacts:1}});
  expect(r.daily.at(-1)).toMatchObject({users:1,publications:1,batches:1,apiRequests:3,modelRequests:1});
  expect(r.resources).toEqual([{name:'example',value:3},{name:'review',value:1}]);
  expect(r.daily.at(-2).users).toBe(0);
  expect(JSON.stringify(r)).not.toContain('person');
});
it('keeps unreadable cost data unavailable while returning other sections', async () => {
  fs.mkdirSync(path.join(base,'data'));
  fs.writeFileSync(path.join(base,'data/model-spend.sqlite'),'broken');
  const r = await report();
  expect(r.costs).toBeNull();
  expect(r.members[0].calls).toBeNull();
  expect(r.issues).toHaveLength(1);
  expect(r.daily).toHaveLength(7);
});

it('separates follow-up states and excludes unreadable workspaces from totals', async () => {
  const dir = path.join(base,'data','workspaces');
  fs.mkdirSync(dir,{recursive:true});
  const entries = [
    ['lapsed', [{date:'2026-11-05'}]], ['dormant', [{date:'2026-10-29'}]],
    ['awaitingActivity', [{demo:true,date:'2026-11-10'}, {date:'2026-11-13'}]],
    ['active', [{createdAt:Date.parse('2026-11-06T12:00:00Z')}]],
    ['unreadable', [{date:'2026-11-09'}]], ['disabled', []], ['reset', []],
  ];
  const roster = entries.map(([key]) => ({email:key+'@example.test',role:'member',hasPassword:key !== 'reset'}));
  for (const [key,drops] of entries) {
    const customers = [{id:'c',drops}];
    if (key === 'unreadable') customers.push({id:'broken',drops:{}});
    fs.writeFileSync(path.join(dir,workspaceId(key+'@example.test')+'.json'), JSON.stringify({customers}));
  }
  const r = await operationsDashboard(7,{base,now:new Date('2026-11-12T12:00:00Z'),users:roster,
    whitelist:roster.map(u=>u.email).filter(e=>!e.startsWith('disabled@')),openings:[]});
  expect(r.members.map(m=>m.segment)).toEqual(entries.map(([key])=>key));
  expect(r.members.find(m=>m.segment==='unreadable')).toMatchObject({outcomes:null,lastActive:null,activeDays:null});
  expect(r.batchCosts.saved).toBe(1);
  expect(r.audience).toMatchObject({current:1,previous:1,returning:0});
  expect(r.members[1].lastActive).toBe('2026-10-29');
  expect(r.issues).toHaveLength(1);
});
it('only averages fully priced linked batches including legitimate zero-cost batches', async () => {
  const dir = path.join(base,'data','workspaces');
  fs.mkdirSync(dir,{recursive:true});
  const priced = {attempts:2,pricedCalls:2,estimatedUsd:0.28};
  const drops = [priced,{...priced,estimatedUsd:0},{...priced,pricedCalls:1},null,{attempts:0,pricedCalls:0,estimatedUsd:null}]
    .map(modelUsage => ({date:'2026-11-09',modelUsage}));
  drops.push({date:'2026-11-09',modelUsage:priced,source:'demo'}, {date:'2026-11-05',modelUsage:priced});
  fs.writeFileSync(path.join(dir,workspaceId(email)+'.json'),JSON.stringify({customers:[{id:'c',drops}]}));
  expect((await report()).batchCosts).toEqual({saved:5,linked:3,fullyPriced:2,estimatedUsd:0.28});
});

it('keeps costs for a member outside the top ten and reads the same global limits as request admission', async () => {
  fs.mkdirSync(path.join(base,'data'));
  const db = new DatabaseSync(path.join(base,'data/model-spend.sqlite'));
  db.exec('CREATE TABLE spend(day,owner,cents,calls); CREATE TABLE model_calls(day,owner,model,input_tokens,output_tokens,estimated_usd,elapsed_ms,state)');
  const spend = db.prepare('INSERT INTO spend VALUES(?,?,?,?)');
  const call = db.prepare('INSERT INTO model_calls VALUES(?,?,?,?,?,?,?,?)');
  const day = '2026-11-06';
  for (let i = 0; i < 11; i++) {
    const owner = createHash('sha256').update(i ? 'unmatched-'+i : email).digest('hex');
    spend.run(day,owner,i+1,1);
    call.run(day,owner,'shared',1,0,i,100,'completed');
  }
  spend.run(day,'*',66,11);
  db.close();
  const r = await report();
  expect(r.costs.accounts).toHaveLength(10);
  expect(r.costs.accountCosts.map(a=>a.account)).not.toContain(email);
  expect(r.members[0]).toMatchObject({email,calls:1,priced:1,estimatedUsd:0});
  expect(r.costs.dailyLimits).toMatchObject({cents:Number(process.env.HARTA_MODEL_TOTAL_DAILY_CENTS ?? 10000),calls:Number(process.env.HARTA_MODEL_TOTAL_DAILY_CALLS ?? 1000)});
});
