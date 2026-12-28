import { frontendStore, frontendFile, clientPages, isAsset, versionPattern } from './lib/frontend-files.mjs';
import {observationAction} from './lib/problem-observation.mjs';
import {topicBoardAction} from './lib/topic-board.mjs';
import {benchmarkGroupAction} from './lib/benchmark-groups.mjs';
import {recordAccountAudience} from './lib/account-audience.mjs';
import { customerOperations } from './lib/customer-operations.mjs';
import { ReceiptError } from './lib/channel-receipts.mjs';
import { manageIntake, resolveIntake, ingest, intakePage, invalidContact, importChannel } from './lib/customer-intake.mjs';
import {createCustomerSync} from './lib/customer-sync.mjs';
import {wechatWorkspace} from './lib/wechat-workspace.mjs';
import { reviewStudioText } from './lib/studio-standard-review.mjs';
import { hasContentJobs } from './lib/workspace.mjs';
import { hasAcquisitionJobs } from './lib/acquisition-workspace.mjs';
import { hasAgentJobs } from './lib/business-agents.mjs';
import { hasOutreachJobs } from './lib/commerce-workspace.mjs';
import { withModelAccount } from './lib/model-spend.mjs';
import { publicImageConfig, saveImageConfig, generateCover } from './lib/image-generation.mjs';
import { generateRadarHook, saveRadarHook } from './lib/radar-hook.mjs';
import {orderReviewAction} from './lib/order-review.mjs';
import { registerOwnedPublication, correctOwnedPublication, recordOwnedPublicationOutcome, importOwnedPublicationOutcomes, adoptAccountReviewMemory } from './lib/account-review.mjs';
import {previewWorkImport,importWorks} from './lib/work-bulk-import.mjs';
import {fetchWorkSource} from './lib/work-source-fetch.mjs';
import {creativeAction,creativeFile,creativePilot,hasCreativeJobs} from './lib/creative-lab.mjs';
import { saveProductionAssets, readProductionAsset, exportProductionAssets } from './lib/production-assets.mjs';
import { withBusinessModelBudget } from './lib/model-budget.mjs';
import { acquireDataLock } from './lib/data-lock.mjs';
import { recordAudit, auditMonths, readAudit } from './lib/audit.mjs';
import { batchReviewAction } from './lib/acquisition-efficiency.mjs';
import { openFindContacts } from './lib/openfind-contacts.mjs';
import { openFindRoute, proxyOpenFind } from './lib/openfind-proxy.mjs';
import { openFind } from './lib/openfind-live.mjs';
import { serveWorkMedia } from './lib/openfind-work-media.mjs';
import {hostedBrowser} from './lib/hosted-browser.mjs';
import { platformAuthState, startPlatformAuth, pollPlatformAuth, cancelPlatformAuth, removePlatformAuth, completeDouyinAuth, syncDouyinVideos } from './lib/platform-auth.mjs';
import { openingRequests,requestOpening,resolveOpening } from './lib/opening-requests.mjs';
import { ownedProductionPhoto, uploadDeliveryAsset, deliveryAsset, deliveryState, bindDeliveryIdentity, queueDelivery, cancelDelivery, claimDelivery, authorizeDelivery, completeDelivery, saveReplyRule, replyMonitors, receiveBrowserEvents, monitorError } from './lib/browser-delivery.mjs';
import { issuePairing, redeemPairing, authenticateConnector, connections, revokeConnection, queueCollection, cancelCollection, connectorJobs, claimCollection, completeCollection, contactHandoff } from './lib/platform-connector.mjs';
import { commerceWorkspace, commerceAction, startOutreachDraft } from './lib/commerce-workspace.mjs';
import { importOpenFind } from './lib/openfind-import.mjs';
import { parseCookies, createRateLimiter, createConcurrencyGuard, clientIp, validHost, sameOriginMutation, sessionCookie, readJsonBody } from './lib/request-guard.mjs';
import { acquisitionWorkspace, acquisitionCapabilities, importSignals, startSearch, stopSearch, reviewSignal, attributeSignalPublication, saveAccount, preparePublication, confirmPublication, recordPublicationReview, recordInquiry, createManualContact, correctInquiryPublicationSource, correctInquiryLiveSource, saveDemandTopic, reviseDemandTopic, leadAction, generateContactSuggestion } from './lib/acquisition-workspace.mjs';
import { agentWorkspace, createAgent, saveAgent, agentAction, startAgentTrial } from './lib/business-agents.mjs';
import { businessSearchTerms } from './lib/problem-observation-data.mjs';
import { verifyProductionDownload, recordProductionReview, confirmProductionClaim, proposeFactCards, saveGrowthSettings, saveProductionDraft, rescheduleLive, validateStudioSource, stageStudioReturn, applyStudioReturn, createProductionContent, duplicateLiveSession, applyProductionDraft, generateProductionOutline, generateProductionReviewed, reviewProductionFacts, reviewProductionCraft, editProductionCraft, createKeywordComparison, saveCreationStandards, saveCreatorProfile, creatorMemoryAction, saveCreatorPackSettings, saveOutcomes, saveFactCards, preparePostRewrite, applyPostVersion } from './lib/growth-workspace.mjs';
import { expandKeywordsForCustomer, aggregatePains, teardownForCustomer, teardownAccountForCustomer, rebuildPlaybook, topicPoolFor, decideTopic, decideRadarWork, importRadarSamples, refreshPlaybookAfterFeedback, calibrateHuntFor } from './lib/research-tools.mjs';
import { rewriteOrganicPost } from './lib/generate.mjs';
import {searchShortReferences,saveShortReference} from './lib/short-references.mjs';
import {recommendedKeywordIds} from './lib/keyword-extraction.mjs';
import { previewKeywordComparison } from './lib/keyword-comparison.mjs';
import { receiveKeywordBatch, prepareKeywordBatch, selectedKeywordBatch, keywordCsv } from './lib/keyword-library.mjs';
import { saveKeywordLibrary, removeKeywordLibrary } from './lib/workspace.mjs';
import { crawlerInstalled, readPublicSource, queryRsshub } from "./lib/native-sources.mjs";
import { publicResearchConfig, saveResearchConfig, readResearchConfig, queryKeywords, queryWeb, querySearxng } from "./lib/research.mjs";
import { setGrowthDirection, scheduleContent } from "./lib/workspace.mjs";
import { setCustomerStage, updateCustomerBusiness } from "./lib/workspace.mjs";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import {
  addToWhitelist,
  changePassword,
  isAdmin,
  findActiveUser,
  listUsersPublic,
  listWhitelist,
  loginOrBootstrap,
  register,
  removeFromWhitelist,
  resetPassword,
} from "./lib/auth.mjs";
import {
  addCustomProvider,
  addModel,
  publicLlm,
  llmReady,
  readLlm,
  removeProvider,
  reorderProviders,
  saveProvider,
  setActive,
  setModelEnabled,
  syncModels,
  testConnection,
  testVisionConnection,
  useModel,
} from "./lib/llm.mjs";
import { addCustomer, addLedger, clearCustomerMaterials, dropToday, editLine, findShared, setReportShare, fixPack, groupOverview, publicWorkspace, readWorkspace, refillPack, removePack, repack, replaceCustomerMaterials, setContentState, setFeedback, setTrack, sweepStaleJobs, setUsing, upgradeToFull } from "./lib/workspace.mjs";
import { createSession, destroySession, readSession } from "./lib/session.mjs";
import { listHunts } from "./lib/industry.mjs";
import { renderPackPage } from "./lib/pack-page.mjs";
import { exportReport } from "./lib/report-export.mjs";
import { exportContentBatch, exportContentHistory } from "./lib/content-export.mjs";
import { fieldsFor } from "./lib/platform.mjs";
import { checkPack, hasHardBlock } from "./lib/check.mjs";
import { receiveAndAnalyzeMaterials, updateMaterialAnalysis } from "./lib/materials.mjs";
import { createPublicSite } from './lib/public-site.mjs';
import { purgeExpiredContentRuns } from './lib/content-checkpoints.mjs';
import { operationsDashboard, reportWindows } from './lib/operations-dashboard.mjs';
import { readModelSpend, recordProviderStatement } from './lib/model-spend.mjs';

const keywordImports = new Set();
const keywordPreviews=new Map();
const PORT = Number(process.env.PORT || 5173);
const ROOT = process.cwd();

function currentUser(req) {
  const user = readSession(parseCookies(req.headers.cookie).harta_sid, req.sessionAudience);
  const account = user && findActiveUser(user.email);
  return account ? { email: account.email, role: account.role } : null;
}

function requireUser(req, res) {
  const user = currentUser(req);
  if (!user) {
    json(res, 401, { error: "请先登录" });
    return null;
  }
  return user;
}

function requireAdmin(req, res) {
  const user = requireUser(req, res);
  if (!user) return null;
  if (!isAdmin(user)) {
    json(res, 403, { error: "只有管理员能进这一页" });
    return null;
  }
  return user;
}

const MAX_BODY = 64 * 1024;
const requestLimits = createRateLimiter();
const expensiveRequests = createConcurrencyGuard();
const PUBLIC_ORIGIN = process.env.HARTA_PUBLIC_ORIGIN || '';
const customerSync=createCustomerSync({publicOrigin:PUBLIC_ORIGIN});
const publicSite = createPublicSite({ root: ROOT, publicOrigin: PUBLIC_ORIGIN });
const ADMIN_ORIGIN = process.env.HARTA_ADMIN_ORIGIN ? new URL(process.env.HARTA_ADMIN_ORIGIN).origin : '';
const adminHost = ADMIN_ORIGIN && new URL(ADMIN_ORIGIN).host;
if (adminHost && PUBLIC_ORIGIN && new URL(ADMIN_ORIGIN).hostname === new URL(PUBLIC_ORIGIN).hostname) {
  throw new Error('运营后台独立域名必须与客户端域名不同');
}
const releases = process.env.HARTA_FRONTEND_RELEASES;
const frontends = frontendStore(ROOT, releases);
let publicSnapshot;
function publishedDocument(root, pathname) {
  if (!publicSnapshot || publicSnapshot.root !== root) {
    const { pages, publicOrigin } = JSON.parse(fs.readFileSync(path.join(root, 'public-pages.json'), 'utf8'));
    if (publicOrigin !== PUBLIC_ORIGIN) throw new Error('客户端构建域名与服务配置不匹配');
    publicSnapshot = { root, pages };
  }
  return Object.hasOwn(publicSnapshot.pages, pathname) ? publicSnapshot.pages[pathname] : null;
}

// Legacy clients keep using the original paths during a staged rollout or rollback.
const adminRoutes = new Set([
  'users', 'users/reset', 'users/activation', 'whitelist', 'audit', 'overview',
  'research-config', 'research-test', 'image-model', 'llm', 'llm/add', 'llm/remove',
  'llm/active', 'llm/model', 'llm/reorder', 'llm/sync', 'llm/test', 'llm/test-vision',
]);
// Trust only a loopback reverse proxy explicitly configured to overwrite X-Real-IP.
const TRUST_PROXY = process.env.HARTA_TRUST_PROXY === 'loopback';
function rateLimit(req, key, max, windowMs, identity) {
  const result = requestLimits.consume(`${identity || clientIp(req, TRUST_PROXY)}:${key}`, max, windowMs);
  req.rateRetryAfter = result.retryAfter;
  return result.allowed;
}
const EXPENSIVE_ROUTES = new Set(['/api/short-references/search','/api/production-generate', '/api/production-fact-review', '/api/production-craft-review', '/api/materials/analyze', '/api/keywords/import', '/api/keywords/expand', '/api/pain-clusters', '/api/benchmark/teardown', '/api/writing-playbook', '/api/pack/fix', '/api/full', '/api/post-rewrite', '/api/growth-facts/extract', '/api/research-test', '/api/llm/sync', '/api/llm/test', '/api/llm/test-vision', '/api/content/export', '/api/content/export-history']);
EXPENSIVE_ROUTES.add('/api/production-cover');
EXPENSIVE_ROUTES.add('/api/radar-hook-generate');
EXPENSIVE_ROUTES.add('/api/topic-board/generate');
EXPENSIVE_ROUTES.add('/api/problem-observation/discover');
const JOB_ROUTES = new Set(['/api/customers', '/api/repack', '/api/refill', '/api/today']);
EXPENSIVE_ROUTES.add('/api/acquisition/suggestion');
JOB_ROUTES.add('/api/acquisition/search');
JOB_ROUTES.add('/api/acquisition/agent-trial');
JOB_ROUTES.add('/api/acquisition/outreach');

function securityHeaders(extra = {}) {
  const { cache, ...rest } = extra;
  return {
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "same-origin",
    "content-security-policy": "base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'",
    "permissions-policy": "camera=(), microphone=(), geolocation=()",
    "x-robots-tag": "noindex, nofollow, noarchive",
    "cache-control": cache || "no-store",
    ...rest,
  };
}

function json(res, code, body, extra = {}) {
  if (res.destroyed || res.writableEnded) return;
  if (res.headersSent) { res.destroy(); return; }
  if (code >= 400 && !res.req?.complete) extra = { connection: "close", ...extra };
  res.writeHead(code, {
    "content-type": "application/json; charset=utf-8",
    ...securityHeaders(),
    ...extra,
  });
  res.end(JSON.stringify(body));
}

function attachmentName(filename) {
  const fallback = String(filename || "report")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "report";
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

function reportForUser(email, packId) {
  const space = readWorkspace(email);
  for (const customer of space.customers || []) {
    const pack = (customer.packs || []).find((row) => row.id === packId);
    if (pack) return { customer, pack };
  }
  return null;
}

function contentPackForUser(email, packId) {
  const space = readWorkspace(email);
  for (const customer of space.customers || []) {
    const pack = (customer.drops || []).find((row) => row.id === packId);
    if (pack) return { space, customer, pack };
  }
  return null;
}

function customerForUser(email, customerId) {
  const space = readWorkspace(email);
  const customer = (space.customers || []).find((row) => row.id === customerId);
  return customer ? { space, customer } : null;
}

const readBody = readJsonBody;

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".md": "text/markdown; charset=utf-8",
};

async function handleApi(req, res, url, origin) {
  if(url.pathname==='/api/customer-sync' && ['GET','POST'].includes(req.method)){
    const user=requireUser(req,res);
    if(!user)return;
    const input=req.method==='POST'?await readBody(req,4096):null;
    if(input&&!rateLimit(req,'customer-sync',30,60000,user.email))return json(res,429,{error:'操作过于频繁，请稍后重试'});
    try{
      const result=input?await customerSync.action(user.email,input):customerSync.state(user.email,url.searchParams.get('customerId'));
      return json(res,200,result);
    }catch(e){return json(res,400,{error:customerSync.publicError(e)});}
  }
  const intake=url.pathname.match(/^\/api\/(consult|channel)\/([a-f0-9]{16}-[a-f0-9]{48})$/);
  if(intake && req.method==='POST'){
    const channel=intake[1]==='channel';
    if(!rateLimit(req,intake[1],channel?120:15,60000)||!rateLimit(req,'intake',180,60000,intake[2]))return json(res,429,{error:'提交过于频繁，请稍后重试'});
    const body=await readBody(req,channel?256*1024:12288);
    try{
      const result=ingest(resolveIntake(intake[2]),body,channel?req.headers.authorization||'':null);
      return json(res,200,{ok:true,...result});
    }catch(e){return json(res,400,{error:e instanceof ReceiptError||[invalidContact,'渠道密钥无效','请选择将来的预约时间'].includes(e.message)?e.message:'请检查咨询信息、入口是否有效或稍后重试'});}
  }
  const reportAccess = url.pathname.match(/^\/api\/reports\/([^/]+)\/(share|preview)$/);
  if (reportAccess) {
    const user = requireUser(req, res); if (!user) return;
    const packId = decodeURIComponent(reportAccess[1]);
    const found = reportForUser(user.email, packId);
    if (!found) return json(res,404,{error:'找不到这份报告'});
    if (reportAccess[2] === 'share' && req.method === 'POST') {
      const body = await readBody(req);
      if (typeof body.enabled !== 'boolean') return json(res,400,{error:'请选择开启或撤销分享'});
      if (body.enabled && hasHardBlock(checkPack(found.pack,found.customer.hunt))) return json(res,409,{error:'请先修复报告中的硬风险'});
      recordAudit(user.email, body.enabled ? 'report.share-on' : 'report.share-off', packId);
      return json(res,200,setReportShare(user.email,packId,body.enabled));
    }
    if (reportAccess[2] === 'preview' && req.method === 'GET') {
      res.writeHead(200,securityHeaders({'content-type':'text/html; charset=utf-8'}));
      return res.end(renderPackPage(found.pack,found.customer));
    }
    return json(res,405,{error:'不支持这个操作'});
  }

  if(url.pathname==='/api/hosted-browser'||url.pathname.startsWith('/api/hosted-browser/')){
    const user=requireUser(req,res);if(!user)return;
    try{
      if(url.pathname==='/api/hosted-browser'&&req.method==='GET')return json(res,200,hostedBrowser.list(user.email));
      if(req.method==='POST'){
        const action=url.pathname.slice('/api/hosted-browser/'.length);
        const handler={start:hostedBrowser.start,status:hostedBrowser.status,frame:hostedBrowser.frame,click:hostedBrowser.click,retry:hostedBrowser.retry,disconnect:hostedBrowser.disconnect,enable:hostedBrowser.enable}[action];
        if(action==='start'&&!rateLimit(req,'hosted-start',10,600000,user.email))return json(res,429,{error:'连接尝试过于频繁，请稍后重试'});
        if(handler)return json(res,200,await handler(user.email,await readBody(req)));
      }
      return json(res,404,{error:'没有这个浏览器操作'});
    }catch(e){return json(res,e.statusCode||400,{error:e.message});}
  }
  if (url.pathname.startsWith('/api/platform-auth')) {
    const user = requireUser(req, res); if (!user) return;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const session = parseCookies(req.headers.cookie).harta_sid;
    try {
      if (url.pathname === '/api/platform-auth' && req.method === 'GET') return json(res, 200, platformAuthState(user.email));
      if (url.pathname === '/api/platform-auth/callback/douyin' && req.method === 'GET') {
        await completeDouyinAuth(user.email, Object.fromEntries(url.searchParams), session);
        res.writeHead(303, { Location: '/?platform_connection=return' }); res.end(); return;
      }
      if (req.method === 'POST') {
        const action = url.pathname.slice('/api/platform-auth/'.length);
        if (action === 'sync-videos') {const result=await syncDouyinVideos(user.email,await readBody(req));return json(res,200,{...result,workspace:publicWorkspace(result.workspace)});}
        const handler = { start: startPlatformAuth, poll: pollPlatformAuth, cancel: cancelPlatformAuth, disconnect: removePlatformAuth }[action];
        if (action === 'start' && !rateLimit(req, 'platform-auth-start', 10, 600000, user.email)) return json(res, 429, {error:'连接尝试过于频繁，请稍后重试'});
        if (handler) return json(res, 200, await handler(user.email, await readBody(req), session));
      }
      return json(res, 404, { error: '没有这个授权操作' });
    } catch (error) { return json(res, error.statusCode || 400, { error: error.message }); }
  }

  if(url.pathname.startsWith('/api/connector/')) {
    const origin=req.headers.origin;
    if(origin && !/^chrome-extension:\/\/[a-p]{32}$/.test(origin))return json(res,403,{error:'只允许浏览器连接器调用此接口'});
    if(origin){res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization');res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');}
    if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}
    if(req.method!=='POST')return json(res,405,{error:'操作方式无效'});
    try {
      const action=url.pathname.slice('/api/connector/'.length);
      if(action==='pair'){
        if(!rateLimit(req,'connector-pair',10,60_000))return json(res,429,{error:'配对尝试过于频繁，请稍后再试'});
        return json(res,200,redeemPairing(await readBody(req)));
      }
      const body=await readBody(req,768*1024),r=authenticateConnector(req.headers.authorization||'');
      if(action==='delivery-claim')return json(res,200,{job:claimDelivery(r)});
      if(action==='delivery-authorize')return json(res,200,authorizeDelivery(r,body));
      if(action==='delivery-complete')return json(res,200,{job:completeDelivery(r,body)});
      if(action==='delivery-monitors')return json(res,200,{rules:replyMonitors(r)});
      if(action==='delivery-monitor-error')return json(res,200,monitorError(r,body));
      if(action==='delivery-events')return json(res,200,receiveBrowserEvents(r,body));
      if(action==='delivery-asset'){const a=deliveryAsset(r,body);return json(res,200,{id:a.id,name:a.name,mime:a.mime,base64:a.buffer.toString('base64')});}
      if(action==='claim')return json(res,200,{job:claimCollection(r)});
      if(action==='complete')return json(res,200,{job:completeCollection(r,body)});
      return json(res,404,{error:'没有这个连接器操作'});
    }catch(error){return json(res,error.statusCode||400,{error:error.message});}
  }
  if(url.pathname==='/api/browser-extension'&&req.method==='GET') {
    if(!requireUser(req,res))return;
    const {default:JSZip}=await import('jszip');const zip=new JSZip();
    for(const name of ['manifest.json','popup.html','popup.js','worker.js','collector.js','delivery.js','delivery-worker.js','README.md'])zip.file(name,fs.readFileSync(path.join(ROOT,'browser-extension','harta-connector',name)));
    const buffer=await zip.generateAsync({type:'nodebuffer'});res.writeHead(200,securityHeaders({'content-type':'application/zip','content-disposition':'attachment; filename="harta-browser-connector.zip"'}));res.end(buffer);return;
  }
  if(url.pathname==='/api/delivery'&&req.method==='GET'){
    const user=requireUser(req,res);if(!user)return;return json(res,200,deliveryState(user.email));
  }
  if(url.pathname==='/api/production-photo' && req.method==='GET'){
    const user=requireUser(req,res);if(!user)return;
    try{const {mime,bytes}=await ownedProductionPhoto(user.email,url.searchParams.get('customerId'),url.searchParams.get('assetId'));
      res.writeHead(200,securityHeaders({'content-type':mime,'content-length':bytes.length,'cache-control':'private, no-store'}));return res.end(bytes);
    }catch(error){return json(res,404,{error:error.message});}
  }
  if(url.pathname.startsWith('/api/delivery/')&&req.method==='POST'){
    const user=requireUser(req,res);if(!user)return;
    try{const action=url.pathname.slice('/api/delivery/'.length);if(action==='asset')return json(res,200,{asset:await uploadDeliveryAsset(user.email,req)});
      const body=await readBody(req);const handler={identity:bindDeliveryIdentity,queue:queueDelivery,cancel:cancelDelivery,rule:saveReplyRule}[action];if(!handler)return json(res,404,{error:'没有这个执行操作'});return json(res,200,{result:handler(user.email,body)});
    }catch(error){return json(res,error.statusCode||400,{error:error.message});}
  }
  if(url.pathname==='/api/browser-connections'&&req.method==='GET'){
    const user=requireUser(req,res);if(!user)return;return json(res,200,{connections:connections(user.email),jobs:connectorJobs(user.email)});
  }
  if(url.pathname.startsWith('/api/browser-connections/')&&req.method==='POST'){
    const user=requireUser(req,res);if(!user)return;
    try{const body=await readBody(req),action=url.pathname.slice('/api/browser-connections/'.length);
      if(action==='pair'){
        if(!requireUser(req,res))return;
        return json(res,200,issuePairing(user.email,body));
      }
      if(action==='revoke')return json(res,200,{connections:revokeConnection(user.email,body)});
      if(action==='collect')return json(res,202,{job:queueCollection(user.email,body)});
      if(action==='cancel'){cancelCollection(user.email,body);return json(res,200,{jobs:connectorJobs(user.email)});}
      if(action==='contact')return json(res,200,contactHandoff(user.email,body));
      return json(res,404,{error:'没有这个账号操作'});
    }catch(error){return json(res,error.statusCode||400,{error:error.message});}
  }

  if (url.pathname.startsWith('/api/openfind/media/') && req.method === 'GET') {
    const user = requireUser(req, res); if (!user) return;
    const match = url.pathname.match(/^\/api\/openfind\/media\/([^/]+)\/([^/]+)$/);
    if (!match) return json(res,404,{error:'找不到作品素材'});
    const customerId=decodeURIComponent(match[1]), workId=decodeURIComponent(match[2]);
    const space=readWorkspace(user.email);
    if (!space.customers.some(c=>c.id===customerId)) return json(res,404,{error:'找不到当前业务'});
    const work=space.acquisition?.works?.find(w=>w.customerId===customerId && w.id===workId);
    if (!work) return json(res,404,{error:'找不到当前业务的作品'});
    return await serveWorkMedia(req,res,work,url.searchParams);
  }
  if (url.pathname.startsWith('/api/openfind/workbench/')) {
    const user = requireUser(req, res); if (!user) return;
    try {
      const match = url.pathname.match(/^\/api\/openfind\/workbench\/([^/]+)(\/.*)$/);
      if (!match || !openFindRoute(req.method, match[2])) return json(res, 404, { error: '没有这个 Harta 操作' });
      if (req.method === 'PUT' && match[2] === '/request-budget' && !isAdmin(user)) return json(res, 403, { error: '只有管理员可以调整请求预算' });
      const customerId = decodeURIComponent(match[1]);
      const customer = readWorkspace(user.email).customers.find(c => c.id === customerId);
      if (!customer) return json(res, 404, { error: '找不到当前业务' });
      if (match[2] === '/harta/context') {
        const space=readWorkspace(user.email);
        const scope=space.acquisition?.businessScopes?.find(row=>row.customerId===customerId);
        return json(res,200,{customerId,name:customer.name,scopeRevision:scope?.revision||0,profile:{identity:String(customer.name||'').slice(0,2000),offering:String(customer.pitch||'').slice(0,2000),regions:scope ? scope.areas.join('、') : String(customer.city||'').slice(0,2000),priceRange:'',value:'',proof:''},upstream:'8532f51ec89fefedb5a9eee53703097629f931ae',suggestedKeywords:businessSearchTerms(customer,space.acquisition),pitch:customer.pitch||''});
      }
      if (match[2] === '/harta/standards-review') return json(res,200,reviewStudioText(user.email,customerId,await readBody(req)));
      if (match[2] === '/harta/batch-review') return json(res,200,batchReviewAction(user.email,customerId,await readBody(req,8192)));
      if (match[2] === '/harta/contacts') return json(res, 200, openFindContacts(readWorkspace(user.email), customerId));
      if (match[2] === '/harta/handoff') return json(res, 200, await openFind.handoff(user.email, customerId, await readBody(req)));
      if (req.method === 'POST' && (/^\/workflows\/[^/]+\/pause$/.test(match[2]) || /^\/jobs\/[^/]+\/stop$/.test(match[2]))) openFind.suspendSchedule(user.email, customerId);
      const settingsOnly=/^\/(xhs-data|douyin-data)(?:\/test)?$/.test(match[2]);
      const endpoint = await openFind.acquireEndpoint(user.email, customerId, { activate: !settingsOnly && req.method !== 'GET', settingsOnly });
      try { return await proxyOpenFind(req, res, endpoint, match[2] + url.search, securityHeaders()); }
      finally { await openFind.releaseEndpoint(user.email,customerId); }
    } catch (error) { return json(res, 400, { error: error.message || 'Harta 操作失败' }); }
  }
  if (url.pathname === '/api/openfind' && ['GET', 'POST'].includes(req.method)) {
    const user = requireUser(req, res); if (!user) return;
    try {
      const input = req.method === 'POST' ? await readBody(req) : {customerId:url.searchParams.get('customerId')};
      const state = req.method === 'POST' ? await openFind.action(user.email,input) : await openFind.state(user.email,input.customerId);
      return json(res,200,{state,...(['frame','pointer','sources'].includes(input.action)?{}:{workspace:publicWorkspace(readWorkspace(user.email))})});
    } catch(error) { return json(res,400,{error:error.message||'获客引擎未完成操作'}); }
  }
  if (['/api/problem-observation','/api/problem-observation/discover'].includes(url.pathname) && req.method === 'POST') {
    const user=requireUser(req,res);if(!user)return;
    try {const input=await readBody(req,MAX_BODY);if((input.action==='discover')!==(url.pathname==='/api/problem-observation/discover'))throw new Error('观察操作入口不正确');const result=await observationAction(user.email,input);return json(res,200,{...result,workspace:publicWorkspace(result.workspace)});}
    catch(error){return json(res,error.statusCode||400,{error:error.message||'问题观察未完成'});}
  }
  if (['/api/topic-board','/api/topic-board/generate'].includes(url.pathname) && req.method === 'POST') {
    const user=requireUser(req,res);if(!user)return;
    try{const input=await readBody(req,MAX_BODY);if(['generate','generate-week','generate-new'].includes(input.action)!==(url.pathname==='/api/topic-board/generate'))throw new Error('选题操作入口不正确');const result=await topicBoardAction(user.email,input);return json(res,200,{...result,workspace:publicWorkspace(result.workspace)});}
    catch(error){return json(res,error.statusCode||400,{error:error.message||'选题操作未完成'});}
  }
  if (url.pathname === '/api/wechat' && ['GET','POST'].includes(req.method)) {
    const user=requireUser(req,res);if(!user)return;
    try {const connections=req.method==='GET'?wechatWorkspace.state(user.email):await wechatWorkspace.action(user.email,await readBody(req,8192));return json(res,200,{connections,...(req.method==='POST'?{workspace:publicWorkspace(readWorkspace(user.email))}:{})});}
    catch(error){return json(res,400,{error:error.message||'公众号操作未完成'});}
  }
  if (url.pathname === '/api/acquisition' && req.method === 'GET') {
    const user = requireUser(req, res);
    if (!user) return;
    acquisitionWorkspace(user.email);
    commerceWorkspace(user.email);
    return json(res, 200, { workspace: publicWorkspace(agentWorkspace(user.email)), capabilities: acquisitionCapabilities() });
  }
  if (url.pathname.startsWith('/api/acquisition/') && req.method === 'POST') {
    const user = requireUser(req, res);
    if (!user) return;
    const action = url.pathname.slice('/api/acquisition/'.length);
    const handlers = { operations:customerOperations, commerce: commerceAction, import: importSignals, stop: stopSearch, review: reviewSignal, 'signal-publication':attributeSignalPublication, account: saveAccount, 'prepare-publication': preparePublication, publication: confirmPublication, 'publication-review':recordPublicationReview, inquiry: recordInquiry, 'manual-contact':createManualContact, 'publication-source':correctInquiryPublicationSource, 'live-source':correctInquiryLiveSource, 'demand-topic':saveDemandTopic, 'demand-topic-revise':reviseDemandTopic, lead: leadAction, 'agent-create': createAgent, 'agent-save': saveAgent, 'agent-action': agentAction };
    const body = await readBody(req, action === 'openfind-import' ? 2 * 1024 * 1024 : action==='channel-import'?256*1024:MAX_BODY);
    try {
      if(action==='channel-import'){
        const {workspace,...result}=importChannel(user.email,body);
        return json(res,200,workspace?{...result,workspace:publicWorkspace(workspace)}:result);
      }
      if(action==='intake'){
        const {workspace,secret}=manageIntake(user.email,body);
        return json(res,200,{workspace:publicWorkspace(workspace),secret});
      }
      if (action === 'openfind-import') return json(res, 200, { workspace: publicWorkspace(importOpenFind(user.email, body)) });
      if (action === 'suggestion') return json(res, 200, await generateContactSuggestion(user.email, body));
      if (action === 'outreach') { const result=startOutreachDraft(user.email,body); return json(res,202,{workspace:publicWorkspace(result.workspace)}); }
      if (action === 'agent-trial') {
        const result = startAgentTrial(user.email, body);
        return json(res, 202, { workspace: publicWorkspace(result.workspace) });
      }
      if (action === 'search') {
        const result = startSearch(user.email, body);
        return json(res, 202, { workspace: publicWorkspace(result.workspace) });
      }
      if (!Object.hasOwn(handlers, action)) return json(res, 404, { error: '没有这个获客操作' });
      const workspace=handlers[action](user.email, body);
      // Read-only clipboard checks must not overwrite edits with an older snapshot.
      if(action==='lead' && ['check-contact','check-reply','check-copy','check-touch'].includes(body.action))return json(res,200,{ok:true});
      return json(res, 200, { workspace: publicWorkspace(workspace) });
    } catch (error) { return json(res, 400, { error: error.message || '操作未完成，请重试' }); }
  }
  if (req.method === "GET" && url.pathname === "/api/me") {
    const user = currentUser(req);
    if (!user) return json(res, 401, { error: "请先登录" });
    const admin = isAdmin(user);
    return json(res, 200, { ...user, isAdmin: admin, canViewOperations: admin, modelReady:llmReady(), creativePilot:creativePilot(user.email) });
  }
  if (req.method === 'POST' && url.pathname === '/api/costs/statement') {
    const user=requireUser(req,res);
    if(!user)return;
    const input=await readBody(req);
    try {recordProviderStatement(user.email,input);return json(res,200,{saved:true});}
    catch(error){return json(res,400,{error:error.message});}
  }
  if (req.method === 'GET' && url.pathname === '/api/costs') {
    const user = requireUser(req, res);
    if (!user) return;
    try { return json(res, 200, readModelSpend(user.email)); }
    catch { return json(res, 503, { error: '暂时无法读取模型预留记录，请稍后重试。实际费用仍以服务商账单为准。' }); }
  }

  if (req.method === "POST" && url.pathname === "/api/login") {
    const body = await readBody(req);
    const loginIdentity = `${clientIp(req, TRUST_PROXY)}:${String(body.email || '').trim().toLowerCase().slice(0,254)}`;
    if (!rateLimit(req, "login-ip", 60, 60 * 1000) || !rateLimit(req, "login-account", 8, 10 * 60 * 1000, loginIdentity)) {
      return json(res, 429, { error: "试的次数太多，过几分钟再来" }, { "retry-after": String(req.rateRetryAfter) });
    }
    const result = loginOrBootstrap(body.email, body.password);
    if (result.error) return json(res, result.status || 400, { error: result.error }, result.retryAfter ? { "retry-after": String(result.retryAfter) } : {});
    if ((body.admin === true || (ADMIN_ORIGIN && origin === ADMIN_ORIGIN)) && !isAdmin(result.user)) return json(res, 403, { error: '需要管理员账号' });
    recordAudit(result.user.email, 'user.login', result.user.email);
    const sid = createSession(result.user, req.sessionAudience);
    return json(
      res,
      200,
      { ...result.user, isAdmin: isAdmin(result.user), bootstrapped: result.bootstrapped },
      {
        "set-cookie": sessionCookie(sid, req, origin),
      },
    );
  }

  if (req.method === "POST" && url.pathname === "/api/register") {
    if (!rateLimit(req, "register", 5, 10 * 60 * 1000)) {
      return json(res, 429, { error: "试的次数太多，过几分钟再来" }, { "retry-after": String(req.rateRetryAfter) });
    }
    const body = await readBody(req);
    const result = register(body.email, body.password, body.activationCode);
    if (result.error) return json(res, result.status || 400, { error: result.error }, result.retryAfter ? { "retry-after": String(result.retryAfter) } : {});
    recordAudit(result.user.email, 'user.register', result.user.email);
    const sid = createSession(result.user, req.sessionAudience);
    return json(
      res,
      200,
      { ...result.user, isAdmin: false },
      {
        "set-cookie": sessionCookie(sid, req, origin),
      },
    );
  }

  if (req.method === "POST" && url.pathname === "/api/password") {
    const user = requireUser(req, res);
    if (!user) return;
    if (!rateLimit(req, "password", 8, 10 * 60 * 1000, user.email)) return json(res, 429, { error: "尝试太频繁，请稍后重试" }, { "retry-after": String(req.rateRetryAfter) });
    const body = await readBody(req);
    const result = changePassword(user.email, body.oldPassword, body.newPassword);
    if (result.error) return json(res, result.status || 400, { error: result.error }, result.retryAfter ? { "retry-after": String(result.retryAfter) } : {});
    recordAudit(user.email, 'user.password-change', user.email);
    const sid = createSession(user, req.sessionAudience);
    return json(res, 200, { ok: true }, { "set-cookie": sessionCookie(sid, req, origin) });
  }

  if (req.method === "GET" && url.pathname === "/api/hunts") {
    const user = requireUser(req, res);
    if (!user) return;
    return json(res, 200, { hunts: listHunts() });
  }

  if (req.method === "GET" && url.pathname === "/api/platform-fields") {
    const user = requireUser(req, res);
    if (!user) return;
    const fields = {};
    for (const p of ["巨量信息流", "朋友圈", "小红书", "百度", "抖音", "视频号", "快手", "短视频", "B站", "公众号", "知乎", "千川"]) {
      fields[p] = fieldsFor(p);
    }
    return json(res, 200, { fields });
  }

  if (req.method === "GET" && ["/api/keywords/export", "/api/keywords/template"].includes(url.pathname)) {
    const user = requireUser(req, res);
    if (!user) return;
    let batch;
    if (url.pathname.endsWith("/export")) {
      const customer = readWorkspace(user.email).customers.find(c => c.id === url.searchParams.get("customerId"));
      batch = customer?.keywordLibraries?.find(b => b.id === url.searchParams.get("batchId"));
      if (!batch) return json(res, 404, { error: "没有这批关键词，或不属于当前账号" });
      recordAudit(user.email, 'keywords.export', batch.id, batch.scope?.name || '');
    }
    res.writeHead(200, { "content-type": "text/csv; charset=utf-8", "content-disposition": attachmentName(batch ? `${batch.scope.name}-整理关键词.csv` : "Harta关键词导入模板.csv"), ...securityHeaders() });
    return res.end(keywordCsv(batch));
  }

  if (req.method === "POST" && url.pathname === "/api/keywords/import") {
    const user = requireUser(req, res);
    if (!user) return;
    if (keywordImports.has(user.email)) return json(res, 409, { error: "已有关键词文件正在处理，请稍候" });
    keywordImports.add(user.email);
    let upload;
    try {
      upload = await receiveKeywordBatch(req);
      const space=readWorkspace(user.email),customer=space.customers.find(c=>c.id===upload.customerId);
      if (!customer) return json(res, 404, { error: "没有这个客户，或不属于当前账号" });
      const batch = await prepareKeywordBatch(upload.files, upload.scope,upload.localOnly?{modelReady:false}:{});
      if(upload.preview){
        const now=Date.now();for(const [email,d] of keywordPreviews)if(d.until<=now)keywordPreviews.delete(email);
        keywordPreviews.set(user.email,{id:upload.customerId,batch,until:now+30*60000});
        return json(res,200,{preview:batch,recommendedIds:recommendedKeywordIds(batch,customer,space.acquisition?.products)});
      }
      const result = saveKeywordLibrary(user.email, upload.customerId, batch);
      return result.error ? json(res, 400, result) : json(res, 200, publicWorkspace(result.workspace));
    } catch (error) { return json(res, 400, { error: [1009, 1015, 1016].includes(error.code) ? "最多5个文件，单个10MB，合计20MB" : error.message || "关键词导入失败" }); }
    finally { upload?.cleanup(); keywordImports.delete(user.email); }
  }
  if(req.method==='POST' && url.pathname==='/api/keywords/select'){
    const user=requireUser(req,res);if(!user)return;
    const body=await readBody(req,65000),d=keywordPreviews.get(user.email);
    if(!d||d.id!==body.customerId||d.batch.id!==body.batchId||d.until<=Date.now())return json(res,409,{error:'预览已更新或过期，请重新导入'});
    try{
      if(body.discard!==true){const saved=saveKeywordLibrary(user.email,d.id,selectedKeywordBatch(d.batch,body.ids));if(saved.error)throw new Error(saved.error);}
      keywordPreviews.delete(user.email);return json(res,200,publicWorkspace(readWorkspace(user.email)));
    }catch(e){return json(res,400,{error:e.message});}
  }
  if (req.method === "POST" && url.pathname === "/api/keywords/remove") {
    const user = requireUser(req, res);
    if (!user) return;
    const body = await readBody(req);
    const result = removeKeywordLibrary(user.email, body.customerId, body.batchId);
    return result.error ? json(res, 400, result) : json(res, 200, publicWorkspace(result.workspace));
  }

  if(req.method==='POST' && ['/api/short-references/search','/api/short-references/save'].includes(url.pathname)){
    const user=requireUser(req,res);if(!user)return;
    try{
      const input=await readBody(req);
      if(!readWorkspace(user.email).customers.some(c=>c.id===input.customerId))return json(res,404,{error:'找不到当前业务'});
      if(url.pathname.endsWith('/search'))return json(res,200,await searchShortReferences(input.technique));
      const {workspace,workId}=saveShortReference(user.email,input);return json(res,200,{workspace:publicWorkspace(workspace),workId});
    }catch(e){return json(res,400,{error:e.message||'短片操作未完成'});}
  }

  if (req.method === "POST" && ["/api/keywords/expand", "/api/pain-clusters", "/api/benchmark/teardown", "/api/benchmark/account", "/api/benchmark/group", "/api/account-audience", "/api/writing-playbook", "/api/topic-pool", "/api/topic-decide", "/api/radar-decision", "/api/radar-import", "/api/hunt-calibration"].includes(url.pathname)) {
    const user = requireUser(req, res);
    if (!user) return;
    try {
      const body = await readBody(req, url.pathname === '/api/radar-import' ? 256 * 1024 : MAX_BODY);
      const actions = {
        "/api/keywords/expand": () => expandKeywordsForCustomer(user.email, body),
        "/api/pain-clusters": () => aggregatePains(user.email, body),
        "/api/benchmark/teardown": () => teardownForCustomer(user.email, body),
        "/api/benchmark/account": () => teardownAccountForCustomer(user.email, body),
        "/api/benchmark/group": () => benchmarkGroupAction(user.email, body),
        "/api/account-audience": () => recordAccountAudience(user.email, body),
        "/api/writing-playbook": () => rebuildPlaybook(user.email, body),
        "/api/topic-pool": () => topicPoolFor(user.email, body),
        "/api/topic-decide": () => decideTopic(user.email, body),
        "/api/radar-decision": () => decideRadarWork(user.email, body),
        "/api/radar-import": () => importRadarSamples(user.email, body),
        "/api/hunt-calibration": () => calibrateHuntFor(user.email, body),
      };
      const result = await actions[url.pathname]();
      return json(res, 200, { ...result, workspace: publicWorkspace(result.workspace) });
    } catch (error) { return json(res, error.statusCode || 400, { error: error.message || "操作失败" }); }
  }

  if (req.method === "POST" && url.pathname === "/api/materials/analyze") {
    const user = requireUser(req, res);
    if (!user) return;
    try {
      if (req.headers['x-harta-material-consent'] !== 'external-v1') return json(res, 400, { error: '请先确认资料可以发送给模型服务，勿上传未经授权的个人或患者资料' });
      const batch = await withBusinessModelBudget(user.email, '__materials__', 'material-analysis', () => receiveAndAnalyzeMaterials(req, user.email));
      return json(res, 200, batch);
    } catch (err) {
      const detail = err?.code === 1009
        ? "文件合计不能超过 120MB"
        : err?.code === 1016
          ? "单个文件不能超过 60MB"
          : err?.code === 1015
            ? "文件最多 20 个"
            : err.message;
      return json(res, 400, { error: detail || "资料读取失败" });
    }
  }

  if (req.method === "POST" && url.pathname === "/api/materials/analysis") {
    const user = requireUser(req, res);
    if (!user) return;
    const body = await readBody(req);
    try {
      return json(res, 200, updateMaterialAnalysis(user.email, body.batchId, body.analysis));
    } catch (err) {
      return json(res, 400, { error: err.message || "资料梳理没有保存" });
    }
  }

  // 资料包裹的删除与重建：新资料来了整批换掉，历史出档不动
  if (req.method === "POST" && url.pathname === "/api/materials/clear") {
    const user = requireUser(req, res);
    if (!user) return;
    const body = await readBody(req);
    recordAudit(user.email, 'materials.clear', String(body.customerId || ''));
    const out = clearCustomerMaterials(user.email, body.customerId);
    if (out.error) return json(res, 400, { error: out.error });
    return json(res, 200, publicWorkspace(out.workspace));
  }

  if (req.method === "POST" && url.pathname === "/api/materials/replace") {
    const user = requireUser(req, res);
    if (!user) return;
    const body = await readBody(req);
    const out = replaceCustomerMaterials(user.email, body.customerId, body.batchId, { append: body.append === true });
    if (out.error) return json(res, 400, { error: out.error });
    return json(res, 200, publicWorkspace(out.workspace));
  }

  if (req.method === "POST" && url.pathname === "/api/pack/delete") {
    const user = requireUser(req, res);
    if (!user) return;
    const body = await readBody(req);
    recordAudit(user.email, 'pack.delete', `${String(body.customerId || '')}/${String(body.packId || '')}`);
    const out = removePack(user.email, body.customerId, body.packId);
    if (out.error) return json(res, 400, { error: out.error });
    return json(res, 200, publicWorkspace(out.workspace));
  }

  if (req.method === "POST" && url.pathname === "/api/pack/fix") {
    const user = requireUser(req, res);
    if (!user) return;
    const body = await readBody(req);
    try {
      const out = await fixPack(user.email, body.packId);
      if (out.error) return json(res, 400, { error: out.error });
      return json(res, 200, { workspace: publicWorkspace(out.workspace), fixed: out.fixed });
    } catch (err) {
      return json(res, 500, { error: err.message || "自动修复失败" });
    }
  }

  if (req.method === "GET" && url.pathname === "/api/jobs") {
    const user = requireUser(req, res);
    if (!user) return;
    const space = sweepStaleJobs(user.email);
    return json(res, 200, { customers: space.customers.map(({id,name,job,lastFail,lastRun}) => ({id,name,job:job || null,lastFail:lastFail || null,lastRun:lastRun || null})) });
  }

  if (req.method === "GET" && url.pathname === "/api/workspace") {
    const user = requireUser(req, res);
    if (!user) return;
    // 界面靠轮询这个口等出档结果，顺手把服务重启留下的僵死任务清掉
    return json(res, 200, publicWorkspace(sweepStaleJobs(user.email)));
  }

  const exportMatch = url.pathname.match(/^\/api\/reports\/([^/]+)\/export\/(pdf|docx)$/);
  if (req.method === "GET" && exportMatch) {
    const user = requireUser(req, res);
    if (!user) return;
    const found = reportForUser(user.email, decodeURIComponent(exportMatch[1]));
    if (!found || found.pack.tier === "今日") return json(res, 404, { error: "找不到这份判断报告" });
    found.pack.checks = checkPack(found.pack, found.customer.hunt);
    if (hasHardBlock(found.pack.checks)) {
      return json(res, 409, { error: "这份报告还有红线或硬限制，先改完再导出" });
    }
    try {
      const file = await exportReport(found.pack, found.customer, exportMatch[2]);
      res.writeHead(200, {
        "content-type": file.mime,
        "content-length": file.contents.length,
        "content-disposition": attachmentName(file.filename),
        ...securityHeaders({ cache: "no-store" }),
      });
      res.end(file.contents);
    } catch (err) {
      json(res, 500, { error: err.message || "报告导出失败" });
    }
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/content/export") {
    const user = requireUser(req, res);
    if (!user) return;
    const body = await readBody(req);
    const found = contentPackForUser(user.email, body.packId);
    if (!found) return json(res, 404, { error: "找不到这份内容批次" });
    recordAudit(user.email, 'content.export', String(body.packId || ''), body.format === "md" ? "md" : "xlsx");
    found.pack.checks = checkPack(found.pack, found.customer.hunt);
    try {
      const file = await exportContentBatch({
        pack: found.pack,
        customer: found.customer,
        contentStates: found.space.contentStates || {},
        feedback: found.space.feedback || {},
        options: {
          scope: body.scope,
          group: body.group,
          selection: body.selection,
          kind: body.kind,
          safeOnly: body.includeRisky !== true,
        },
      }, body.format === "md" ? "md" : "xlsx");
      res.writeHead(200, {
        "content-type": file.mime,
        "content-length": file.contents.length,
        "content-disposition": attachmentName(file.filename),
        "x-harta-included": String(file.included),
        "x-harta-excluded": String(file.excluded),
        ...securityHeaders({ cache: "no-store" }),
      });
      res.end(file.contents);
    } catch (err) {
      json(res, 400, { error: err.message || "内容导出失败" });
    }
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/content/export-history") {
    const user = requireUser(req, res);
    if (!user) return;
    const body = await readBody(req);
    const found = customerForUser(user.email, body.customerId);
    if (!found) return json(res, 404, { error: "没有这个客户" });
    recordAudit(user.email, 'content.export-history', String(body.customerId || ''), body.format === "md" ? "md" : "xlsx");
    const packs = (found.customer.drops || []).map((pack) => ({
      ...pack,
      checks: checkPack(pack, found.customer.hunt),
    }));
    try {
      const file = await exportContentHistory({
        packs,
        customer: found.customer,
        contentStates: found.space.contentStates || {},
        feedback: found.space.feedback || {},
      }, body.format === "md" ? "md" : "xlsx");
      res.writeHead(200, {
        "content-type": file.mime,
        "content-length": file.contents.length,
        "content-disposition": attachmentName(file.filename),
        "x-harta-included": String(file.included),
        "x-harta-excluded": "0",
        ...securityHeaders({ cache: "no-store" }),
      });
      res.end(file.contents);
    } catch (err) {
      json(res, 400, { error: err.message || "历史内容导出失败" });
    }
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/research-test") {
    if (!requireAdmin(req, res)) return;
    const config = readResearchConfig();
    const results = [];
    for (const [label, key, test] of [["5118", config.keywordKey, queryKeywords], ["Brave Search", config.searchKey, queryWeb], ["SearXNG", config.searxngUrl, querySearxng], ["RSSHub", config.rsshubUrl, queryRsshub]]) {
      if (!key) { results.push(`${label}未配置`); continue; }
      try { const rows = await test("门窗", key); results.push(rows.length ? `${label}读取成功，返回${rows.length}条` : `${label}接口可访问，但本次查询没有结果`); }
      catch { results.push(`${label}连接失败，请检查密钥、API权益与网络`); }
    }
    if (crawlerInstalled()) {
      const page = await readPublicSource("https://www.5118.com/");
      results.push(page.ok ? `${page.method || "网页读取"}成功，取得${page.text.length}字` : "网页读取失败");
    }
    return json(res, 200, { results });
  }

  if (url.pathname === "/api/research-config" && ["GET", "POST"].includes(req.method)) {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    try {
      if (req.method === "POST") recordAudit(admin.email, 'research-config.save', '数据源配置', '动作留痕，密钥不记录');
      return json(res, 200, req.method === "GET" ? publicResearchConfig() : saveResearchConfig(await readBody(req)));
    } catch (err) { return json(res, err.statusCode || 400, { error: err.message }); }
  }

  if (req.method === "POST" && ['/api/growth-facts/extract', '/api/growth-goal', '/api/production-draft', '/api/production-craft-edit', '/api/production-claim', '/api/live-schedule', '/api/studio-return', '/api/studio-return-action', '/api/production-apply', '/api/creation-standards', '/api/creator-profile', '/api/creator-memory', '/api/creator-packs', '/api/growth-outcomes', '/api/growth-facts', '/api/post-rewrite', '/api/post-version'].includes(url.pathname)) {
    const user = requireUser(req, res);
    if (!user) return;
    try {
      const body = await readBody(req, ['/api/production-draft','/api/production-craft-edit'].includes(url.pathname) ? 512 * 1024 : url.pathname === '/api/growth-facts' ? 256 * 1024 : MAX_BODY);
      const actions = {
        '/api/growth-facts/extract': () => proposeFactCards(user.email, body),
        '/api/growth-goal': () => saveGrowthSettings(user.email, body),
        '/api/production-claim': () => confirmProductionClaim(user.email, body),
        '/api/production-draft': () => saveProductionDraft(user.email, body),
        '/api/production-craft-edit': () => editProductionCraft(user.email, body),
        '/api/live-schedule': () => rescheduleLive(user.email, body),
        '/api/studio-return': () => stageStudioReturn(user.email, body),
        '/api/studio-return-action': () => applyStudioReturn(user.email, body),
        '/api/production-apply': () => applyProductionDraft(user.email, body),
        '/api/creation-standards': () => saveCreationStandards(user.email, body),
        '/api/creator-profile': () => saveCreatorProfile(user.email, body),
        '/api/creator-memory': () => creatorMemoryAction(user.email, body),
        '/api/creator-packs': () => saveCreatorPackSettings(user.email, body),
        '/api/growth-outcomes': () => saveOutcomes(user.email, body),
        '/api/growth-facts': () => saveFactCards(user.email, body),
        '/api/post-rewrite': () => preparePostRewrite(user.email, body, rewriteOrganicPost),
        '/api/post-version': () => applyPostVersion(user.email, body),
      };
      return json(res, 200, publicWorkspace(await actions[url.pathname]()));
    } catch (error) { return json(res, error.statusCode || 400, { error: error.message || '保存失败' }); }
  }

  if(req.method==='POST' && url.pathname==='/api/studio-handoff-check') {
    const user=requireUser(req,res);if(!user)return;
    try{validateStudioSource(user.email,await readBody(req));return json(res,200,{ok:true});}catch(error){return json(res,400,{error:error.message||'交接校验失败'});}
  }

  if(req.method==='POST' && url.pathname==='/api/works-source-read') {
    const user=requireUser(req,res);if(!user)return;
    if(!rateLimit(req,'works-source-read',10,60000,user.email))return json(res,429,{error:'读取过于频繁，请稍后重试'});
    try{const body=await readBody(req);const text=await fetchWorkSource(body,{allowLocal:isAdmin(user)});return json(res,200,{text});}catch(error){return json(res,400,{error:error.message||'读取失败'});}
  }
  if(req.method==='POST' && url.pathname==='/api/works-bulk') {
    const user=requireUser(req,res);if(!user)return;
    try{const body=await readBody(req,3*1024*1024);if(body.action==='preview')return json(res,200,previewWorkImport(readWorkspace(user.email),body));if(body.action==='import'){const result=importWorks(user.email,body);return json(res,200,{workspace:publicWorkspace(result.workspace),count:result.count});}throw new Error('请选择预览或导入');}catch(error){return json(res,400,{error:error.message||'导入失败'});}
  }
  if(req.method==='POST' && ['/api/owned-publication','/api/owned-publication-correct','/api/owned-publication-outcome'].includes(url.pathname)) {
    const user=requireUser(req,res);if(!user)return;
    try{const body=await readBody(req),workspace=url.pathname==='/api/owned-publication'?registerOwnedPublication(user.email,body):url.pathname==='/api/owned-publication-correct'?correctOwnedPublication(user.email,body):recordOwnedPublicationOutcome(user.email,body);return json(res,200,publicWorkspace(workspace));}catch(error){return json(res,400,{error:error.message||'记录失败'});}
  }
  if(req.method==='POST' && url.pathname==='/api/order-review') {
    const user=requireUser(req,res);if(!user)return;
    try {
      const result=orderReviewAction(user.email,await readBody(req,3*1024*1024));
      if(result.workspace) result.workspace=publicWorkspace(result.workspace);
      return json(res,200,result);
    } catch(error) {return json(res,400,{error:error.message});}
  }
  if(req.method==='POST' && url.pathname==='/api/owned-outcomes-import') {
    const user=requireUser(req,res);if(!user)return;
    try{return json(res,200,publicWorkspace(importOwnedPublicationOutcomes(user.email,await readBody(req))));}catch(error){return json(res,400,{error:error.message||'导入失败'});}
  }
  if(req.method==='POST' && url.pathname==='/api/account-review-memory') {
    const user=requireUser(req,res);if(!user)return;
    try{return json(res,200,publicWorkspace(adoptAccountReviewMemory(user.email,await readBody(req))));}catch(error){return json(res,400,{error:error.message||'记忆保存失败'});}
  }

  if(req.method==='POST' && url.pathname==='/api/production-create') {
    const user=requireUser(req,res);if(!user)return;
    try {const result=createProductionContent(user.email,await readBody(req));return json(res,200,{packId:result.packId,workspace:publicWorkspace(result.workspace)});}
    catch(error){return json(res,error.statusCode || 400,{error:error.message || '无法新建制作草稿'});}
  }

  if(req.method==='POST' && url.pathname==='/api/live-duplicate') {
    const user=requireUser(req,res);if(!user)return;
    try {const result=duplicateLiveSession(user.email,await readBody(req));return json(res,200,{packId:result.packId,platform:result.platform,index:result.index,workspace:publicWorkspace(result.workspace)});}
    catch(error){return json(res,error.statusCode || 400,{error:error.message || '无法复制直播场次'});}
  }

  if (url.pathname==='/api/creative-lab' && ['GET','POST'].includes(req.method)) {
    const user=requireUser(req,res); if(!user)return;
    try {
      if(req.method==='POST'){
        const input=await readBody(req,24*1024*1024);
        return json(res,200,await creativeAction(user.email,input));
      }
      const input=Object.fromEntries(url.searchParams);
      const {bytes,mime,name}=await creativeFile(user.email,{...input,index:Number(input.index)});
      res.writeHead(200,securityHeaders({'content-type':mime,'content-length':bytes.length,...(name?{'content-disposition':attachmentName(name)}:{})}));
      return res.end(bytes);
    } catch(error){
      const message=error.name==='ZodError'?'请核对输入格式、长度与图片尺寸':error.code||error instanceof TypeError?'素材处理失败，请核对输入或稍后重试':error.message;
      return json(res,error.statusCode||400,{error:message});
    }
  }

  if(url.pathname==='/api/production-assets' && ['POST','GET'].includes(req.method)) {
    const user=requireUser(req,res);if(!user)return;
    try {
      if(req.method==='POST')return json(res,200,publicWorkspace(await saveProductionAssets(user.email,await readBody(req,24*1024*1024))));
      const input={customerId:url.searchParams.get('customerId'),packId:url.searchParams.get('packId'),platform:url.searchParams.get('platform'),index:Number(url.searchParams.get('index')),bundleId:url.searchParams.get('bundleId'),name:url.searchParams.get('name')};
      const archive=input.name==='bundle',bytes=archive?await exportProductionAssets(user.email,input):readProductionAsset(user.email,input);
      res.writeHead(200,securityHeaders({'content-type':archive?'application/zip':'image/png','content-length':bytes.length,...(archive?{'content-disposition':attachmentName('Harta制作素材.zip')}:{})}));return res.end(bytes);
    } catch(error){return json(res,error.statusCode||400,{error:error.message||'素材操作失败'});}
  }

  if (req.method === 'POST' && url.pathname === '/api/keywords/comparison') {
    const user = requireUser(req,res); if (!user) return;
    try {
      const body=await readBody(req);
      if(body.action==='preview')return json(res,200,previewKeywordComparison(readWorkspace(user.email),body));
      if(body.action!=='create')throw new Error('请选择预览或创建对照');
      const result=createKeywordComparison(user.email,body);
      return json(res,200,{...result,workspace:publicWorkspace(result.workspace)});
    }catch(error){return json(res,400,{error:error.message});}
  }
  if (req.method === 'POST' && url.pathname === '/api/production-craft-review') {
    const user=requireUser(req,res);if(!user)return;
    try { return json(res,200,await reviewProductionCraft(user.email,await readBody(req,512 * 1024),{record:true})); }
    catch(error) { return json(res,error.statusCode || 400,{error:error.message || '内容诊断失败'}); }
  }

  if (req.method === 'POST' && url.pathname === '/api/production-fact-review') {
    const user=requireUser(req,res);if(!user)return;
    try {
      const input=await readBody(req,512 * 1024), result=await reviewProductionFacts(user.email,input);
      return json(res,200,{...result,...recordProductionReview(user.email,input,input.fields,result.issues,result.excerpts || [])});
    }
    catch(error) { return json(res,error.statusCode || 400,{error:error.message || '事实核对失败'}); }
  }

  if (req.method === 'POST' && ['/api/radar-hook-generate','/api/radar-hook-save'].includes(url.pathname)) {
    const user=requireUser(req,res);if(!user)return;
    try {const body=await readBody(req);if(url.pathname.endsWith('-generate'))return json(res,200,await generateRadarHook(user.email,body));const result=saveRadarHook(user.email,body);return json(res,200,{workspace:publicWorkspace(result.workspace)});}
    catch(error) {return json(res,error.statusCode || 400,{error:error.message || '开头操作失败'});}
  }

  if(req.method==='POST' && url.pathname==='/api/production-download-check'){
    const user=requireUser(req,res);if(!user)return;
    try{verifyProductionDownload(user.email,await readBody(req,512*1024));return json(res,200,{ready:true});}
    catch(e){return json(res,400,{error:e.message});}
  }
  if (req.method === 'POST' && url.pathname === '/api/production-generate') {
    const user=requireUser(req,res);if(!user)return;
    try {
      const input=await readBody(req,512 * 1024), result=await generateProductionReviewed(user.email,input);
      if(result.fields){
        const fields={...result.fields,...Object.fromEntries(Object.entries(input.workingFields||{}).filter(([,v])=>v?.trim()))};
        Object.assign(result,recordProductionReview(user.email,input,fields,[...(result.factReview?.issues||[]),...(result.warnings||[])],result.factReview?.status==='completed'?result.factReview.excerpts||[]:undefined));
      }
      return json(res,200,result);
    }
    catch(error) { return json(res,error.statusCode || 400,{error:error.message || '脚本生成失败'}); }
  }

  if (url.pathname === '/api/image-model' && ['GET','POST'].includes(req.method)) {
    const admin = requireAdmin(req,res);
    if (!admin) return;
    try {
      if (req.method === 'POST') recordAudit(admin.email, 'image-model.save', 'AI 封面出图配置');
      return json(res,200,req.method==='GET'?publicImageConfig():await saveImageConfig(await readBody(req)));
    } catch(error) { return json(res,error.statusCode || 400,{error:error.message || '出图配置保存失败'}); }
  }
  if (req.method === 'POST' && url.pathname === '/api/production-cover') {
    const user=requireUser(req,res);if(!user)return;
    try {return json(res,200,await generateCover(user.email,await readBody(req)));}
    catch(error) {return json(res,error.statusCode || 400,{error:error.message || '出图失败'});}
  }

  if (req.method === "POST" && url.pathname === "/api/growth-direction") {
    const user = requireUser(req, res);
    if (!user) return;
    const body = await readBody(req);
    const result = setGrowthDirection(user.email, body.customerId, body.direction);
    if (result.error) return json(res, result.status || 400, { error: result.error }, result.retryAfter ? { "retry-after": String(result.retryAfter) } : {});
    return json(res, 200, publicWorkspace(result.workspace));
  }

  if (req.method === "POST" && url.pathname === "/api/customers") {
    const user = requireUser(req, res);
    if (!user) return;
    const body = await readBody(req);
    const result = addCustomer(user.email, body);
    if (result.error) return json(res, result.status || 400, { error: result.error }, result.retryAfter ? { "retry-after": String(result.retryAfter) } : {});
    return json(res, 200, publicWorkspace(result.workspace));
  }

  if (req.method === "POST" && url.pathname === "/api/repack") {
    const user = requireUser(req, res);
    if (!user) return;
    const body = await readBody(req);
    try {
      const result = repack(user.email, body.customerId, { material: body.material });
      if (result.error) return json(res, result.status || 400, { error: result.error }, result.retryAfter ? { "retry-after": String(result.retryAfter) } : {});
      return json(res, 200, publicWorkspace(result.workspace));
    } catch (err) {
      return json(res, 400, { error: err.message || "重出失败" });
    }
  }

  if (req.method === "POST" && url.pathname === "/api/refill") {
    const user = requireUser(req, res);
    if (!user) return;
    const body = await readBody(req);
    try {
      const result = refillPack(user.email, body.customerId);
      if (result.error) return json(res, result.status || 400, { error: result.error }, result.retryAfter ? { "retry-after": String(result.retryAfter) } : {});
      return json(res, 200, publicWorkspace(result.workspace));
    } catch (err) {
      return json(res, 400, { error: err.message || "补货失败" });
    }
  }

  if (req.method === "POST" && url.pathname === "/api/today") {
    const user = requireUser(req, res);
    if (!user) return;
    const body = await readBody(req);
    try {
      const result = dropToday(user.email, body.customerId, body);
      if (result.error) return json(res, result.status || 400, { error: result.error }, result.retryAfter ? { "retry-after": String(result.retryAfter) } : {});
      return json(res, 200, publicWorkspace(result.workspace));
    } catch (err) {
      return json(res, 400, { error: err.message || "出今日失败" });
    }
  }

  if (req.method === 'POST' && url.pathname === '/api/customer-business') {
    const user = requireUser(req, res);
    if (!user) return;
    const body = await readBody(req);
    const result = updateCustomerBusiness(user.email, body.customerId, body);
    if (result.error) return json(res, result.status || 400, { error: result.error }, result.retryAfter ? { "retry-after": String(result.retryAfter) } : {});
    return json(res, 200, publicWorkspace(result.workspace));
  }

  if (req.method === 'POST' && url.pathname === '/api/customer-stage') {
    const user = requireUser(req, res);
    if (!user) return;
    const body = await readBody(req);
    const result = setCustomerStage(user.email, body.customerId, body.stage);
    if (result.error) return json(res, result.status || 400, { error: result.error }, result.retryAfter ? { "retry-after": String(result.retryAfter) } : {});
    return json(res, 200, publicWorkspace(result.workspace));
  }

  if (req.method === "POST" && url.pathname === "/api/track") {
    const user = requireUser(req, res);
    if (!user) return;
    const body = await readBody(req);
    const result = setTrack(user.email, body.id, body.track);
    if (result.error) return json(res, result.status || 400, { error: result.error }, result.retryAfter ? { "retry-after": String(result.retryAfter) } : {});
    return json(res, 200, publicWorkspace(result.workspace));
  }

  if (req.method === "POST" && url.pathname === "/api/full") {
    const user = requireUser(req, res);
    if (!user) return;
    const body = await readBody(req);
    try {
      const result = await upgradeToFull(user.email, body.packId);
      if (result.error) return json(res, result.status || 400, { error: result.error }, result.retryAfter ? { "retry-after": String(result.retryAfter) } : {});
      return json(res, 200, publicWorkspace(result.workspace));
    } catch (err) {
      return json(res, 400, { error: err.message || "出全档失败" });
    }
  }

  if (req.method === "POST" && url.pathname === "/api/edit") {
    const user = requireUser(req, res);
    if (!user) return;
    const body = await readBody(req);
    const result = editLine(user.email, body.packId, body.key, body.text);
    if (result.error) return json(res, result.status || 400, { error: result.error }, result.retryAfter ? { "retry-after": String(result.retryAfter) } : {});
    return json(res, 200, publicWorkspace(result.workspace));
  }

  if (req.method === "POST" && url.pathname === "/api/feedback") {
    const user = requireUser(req, res);
    if (!user) return;
    const body = await readBody(req);
    const workspace = setFeedback(user.email, body.key, body.value);
    // 有回音 / 没反应是底稿唯一的进化依据，标完立刻重算。
    refreshPlaybookAfterFeedback(user.email, workspace, body.key);
    return json(res, 200, publicWorkspace(workspace));
  }

  if (req.method === "POST" && url.pathname === "/api/content-state") {
    const user = requireUser(req, res);
    if (!user) return;
    const body = await readBody(req);
    const result = setContentState(user.email, body);
    if (result.error) return json(res, result.status || 400, { error: result.error }, result.retryAfter ? { "retry-after": String(result.retryAfter) } : {});
    return json(res, 200, { workspace: publicWorkspace(result.workspace), updated: result.updated });
  }

  if (req.method === "POST" && url.pathname === "/api/content-schedule") {
    const user=requireUser(req,res); if(!user)return;
    const result=scheduleContent(user.email,await readBody(req));
    if(result.error)return json(res,400,{error:result.error});
    return json(res,200,{workspace:publicWorkspace(result.workspace),updated:result.updated});
  }

  if (req.method === "POST" && url.pathname === "/api/using") {
    const user = requireUser(req, res);
    if (!user) return;
    const body = await readBody(req);
    const result = setUsing(user.email, body.id);
    if (result.error) return json(res, result.status || 400, { error: result.error }, result.retryAfter ? { "retry-after": String(result.retryAfter) } : {});
    return json(res, 200, publicWorkspace(result.workspace));
  }

  if (req.method === "POST" && url.pathname === "/api/ledger") {
    const user = requireUser(req, res);
    if (!user) return;
    const body = await readBody(req);
    const out = addLedger(user.email, body);
    if (out.error) return json(res, 400, { error: out.error });
    return json(res, 200, { ...out, workspace: publicWorkspace(out.workspace) });
  }

  if (req.method === "POST" && url.pathname === "/api/logout") {
    const sid = parseCookies(req.headers.cookie).harta_sid;
    if (sid) destroySession(sid, req.sessionAudience);
    return json(res, 200, { ok: true }, { "set-cookie": sessionCookie("", req, origin) });
  }

  if(req.method==='POST' && url.pathname==='/api/opening-requests'){
    if(!rateLimit(req,'opening-request',6,600000))return json(res,429,{error:'申请过于频繁，请稍后重试'});
    try{requestOpening(await readBody(req,4096));return json(res,202,{received:true});}
    catch(e){return json(res,400,{error:e.message});}
  }
  if (req.method === "GET" && url.pathname === "/api/users") {
    if (!requireAdmin(req, res)) return;
    return json(res, 200, { users: listUsersPublic(), whitelist: listWhitelist(), openingRequests:openingRequests() });
  }

  if (req.method === "GET" && url.pathname === "/api/audit") {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const months = auditMonths();
    const requested = url.searchParams.get('month');
    const month = /^\d{4}-\d{2}$/.test(requested || '') ? requested : months[0] || new Date().toISOString().slice(0, 7);
    return json(res, 200, { month, months, entries: readAudit(month) });
  }

  if (req.method === 'GET' && url.pathname === '/api/admin/operations') {
    if (!requireAdmin(req, res)) return;
    const days = Number(url.searchParams.get('days') ?? 30);
    if (!reportWindows.includes(days)) return json(res, 400, { error: '请选择 7、30 或 90 天' });
    try { return json(res, 200, await operationsDashboard(days)); }
    catch { return json(res, 503, { error: '运营数据暂时无法读取，请重试' }); }
  }

  // 管理员只读团队概况；成员工作区仍保持隔离
  if (req.method === "GET" && url.pathname === "/api/overview") {
    if (!requireAdmin(req, res)) return;
    return json(res, 200, groupOverview(listUsersPublic().map((u) => u.email)));
  }

  if (req.method === "POST" && url.pathname === "/api/users/reset") {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const body = await readBody(req);
    const result = resetPassword(body.email);
    if (result.error) return json(res, result.status || 400, { error: result.error }, result.retryAfter ? { "retry-after": String(result.retryAfter) } : {});
    recordAudit(admin.email, 'user.password-reset', String(body.email || ''), '会话已全部撤销，激活码私下交接');
    return json(res, 200, { users: listUsersPublic(), whitelist: listWhitelist(), activationCode: result.activationCode, activationExpiresAt: result.activationExpiresAt });
  }

  if (req.method === "GET" && url.pathname === "/api/whitelist") {
    if (!requireAdmin(req, res)) return;
    return json(res, 200, { whitelist: listWhitelist() });
  }

  if (req.method === "POST" && ["/api/whitelist", "/api/users/activation"].includes(url.pathname)) {
    if (!requireAdmin(req, res)) return;
    const admin = requireUser(req, res);
    const body = await readBody(req);
    const result = addToWhitelist(body.email);
    if (result.error) return json(res, result.status || 400, { error: result.error }, result.retryAfter ? { "retry-after": String(result.retryAfter) } : {});
    if(body.openingId)resolveOpening(body.openingId,String(body.email||'').trim().toLowerCase());
    recordAudit(admin?.email || '', 'whitelist.add', String(body.email || ''), result.activationCode ? '签发激活码' : '');
    return json(res, 200, result);
  }

  if (req.method === "DELETE" && url.pathname === "/api/whitelist") {
    if (!requireAdmin(req, res)) return;
    const admin = requireUser(req, res);
    const body = await readBody(req);
    const result = removeFromWhitelist(body.email);
    if (result.error) return json(res, result.status || 400, { error: result.error }, result.retryAfter ? { "retry-after": String(result.retryAfter) } : {});
    recordAudit(admin?.email || '', 'whitelist.remove', String(body.email || ''), '会话已全部撤销');
    return json(res, 200, result);
  }

  if (req.method === "GET" && url.pathname === "/api/llm") {
    if (!requireAdmin(req, res)) return;
    return json(res, 200, publicLlm());
  }

  if (req.method === "POST" && url.pathname === "/api/llm") {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const body = await readBody(req);
    try {
      recordAudit(admin.email, 'llm.provider-save', String(body.id || ''), '密钥不记录');
      const config = saveProvider(body.id, body);
      return json(res, 200, config);
    } catch (err) {
      return json(res, err.statusCode || 400, { error: err.message });
    }
  }

  if (req.method === "POST" && url.pathname === "/api/llm/add") {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const body = await readBody(req);
    try {
      const config = addCustomProvider(body.name);
      recordAudit(admin.email, 'llm.provider-add', String(body.name || ''));
      return json(res, 200, config);
    } catch (err) {
      return json(res, err.statusCode || 400, { error: err.message });
    }
  }

  if (req.method === "POST" && url.pathname === "/api/llm/remove") {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const body = await readBody(req);
    try {
      const config = removeProvider(body.id);
      recordAudit(admin.email, 'llm.provider-remove', String(body.id || ''));
      return json(res, 200, config);
    } catch (err) {
      return json(res, err.statusCode || 400, { error: err.message });
    }
  }

  if (req.method === "POST" && url.pathname === "/api/llm/active") {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const body = await readBody(req);
    try {
      const config = setActive(body.id);
      recordAudit(admin.email, 'llm.provider-active', String(body.id || ''));
      return json(res, 200, config);
    } catch (err) {
      return json(res, err.statusCode || 400, { error: err.message });
    }
  }

  /* 模型层的三个动作共用一个口：开关（toggle）、点选用（use）、手动补一个（add） */
  if (req.method === "POST" && url.pathname === "/api/llm/model") {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const body = await readBody(req);
    try {
      let config;
      if (body.action === "toggle") config = setModelEnabled(body.id, body.model, body.on !== false);
      else if (body.action === "use") config = useModel(body.id, body.model);
      else if (body.action === "add") config = addModel(body.id, body.model);
      else throw new Error("没有这个操作");
      recordAudit(admin.email, 'llm.model', String(body.id || ''), `${body.action} ${String(body.model || '')}`);
      return json(res, 200, config);
    } catch (err) {
      return json(res, err.statusCode || 400, { error: err.message });
    }
  }

  if (req.method === "POST" && url.pathname === "/api/llm/reorder") {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const body = await readBody(req);
    try {
      const config = reorderProviders(body.ids);
      recordAudit(admin.email, 'llm.reorder', '渠道排序');
      return json(res, 200, config);
    } catch (err) {
      return json(res, err.statusCode || 400, { error: err.message });
    }
  }

  if (req.method === "POST" && url.pathname === "/api/llm/sync") {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    try {
      return json(res, 200, await syncModels(body.id));
    } catch (err) {
      return json(res, err.statusCode || 400, { error: err.message });
    }
  }

  if (req.method === "POST" && url.pathname === "/api/llm/test") {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    try {
      return json(res, 200, await testConnection(body.id));
    } catch (err) {
      return json(res, err.statusCode || 400, { error: err.message });
    }
  }

  if (req.method === "POST" && url.pathname === "/api/llm/test-vision") {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    try {
      return json(res, 200, await testVisionConnection(body.id));
    } catch (err) {
      return json(res, err.statusCode || 400, { error: err.message });
    }
  }

  return json(res, 404, { error: "没有这个接口" });
}

const releaseDataLock = acquireDataLock(path.join(process.cwd(), 'data'), 'runtime');
process.once('exit', releaseDataLock);
readLlm(); // Migrate plaintext credentials before accepting any requests.
readResearchConfig(); // Same for research source keys: decrypt and re-encrypt plaintext at boot.
let maintenance = false, activeRequests = 0;
const server = http.createServer(async (req, res) => {
  if (maintenance) return json(res,503,{error:"正在备份，请稍后重试"},{"retry-after":"30"});
  activeRequests++;
  try {
    const onAdminHost = Boolean(adminHost && req.headers.host?.toLowerCase() === adminHost);
    const origin = onAdminHost ? ADMIN_ORIGIN : PUBLIC_ORIGIN;
    if (!onAdminHost && !validHost(req, { publicOrigin: PUBLIC_ORIGIN, port: PORT })) return json(res, 421, { error: "访问地址不正确" });
    req.sessionAudience = onAdminHost ? 'admin' : 'client';
    const url = new URL(req.url || "/", `http://${req.headers.host}`);
    let name;
    try { name = decodeURIComponent(url.pathname); } catch { return json(res, 400, { error: "访问地址格式不正确" }); }
    if (url.pathname.startsWith("/api/")) {
      if (!rateLimit(req, "api", 240, 60 * 1000)) {
        return json(res, 429, { error: "请求太频繁，请等一会儿再试" }, { "retry-after": String(req.rateRetryAfter) });
      }
      if (onAdminHost && !url.pathname.startsWith('/api/admin/') && !['/api/me', '/api/login', '/api/logout'].includes(url.pathname)) {
        return json(res, 404, { error: '没有这个接口' });
      }
      if (url.pathname.startsWith('/api/admin/')) {
        if (!requireAdmin(req, res)) return;
        const name = url.pathname.slice('/api/admin/'.length);
        if (adminRoutes.has(name)) url.pathname = '/api/' + name;
        else if (name !== 'operations') return json(res, 404, { error: '没有这个接口' });
      }
      // External callbacks use the platform signature, never a browser session.
      const xhsCallback=url.pathname.match(/^\/api\/xhs-service\/([a-f0-9]{64})$/);
      if(xhsCallback && ['GET','POST'].includes(req.method)){
        const body=req.method==='POST'?await readBody(req,256*1024,5000):'';
        try{
          const response=customerSync.callback(xhsCallback[1],{method:req.method,query:url.searchParams,body});
          res.writeHead(200,securityHeaders({'content-type':'text/plain; charset=utf-8'}));
          return res.end(response);
        }catch(e){
          const denied=e.statusCode===403 || e.name==='ConnectionError';
          return json(res,denied?403:503,{error:'小程序推送未接收'});
        }
      }
      if (!url.pathname.startsWith('/api/connector/') && !(/^\/api\/channel\/[a-f0-9]{16}-[a-f0-9]{48}$/.test(url.pathname)&&req.method==='POST'&&req.headers.authorization?.startsWith('Bearer ')) && !sameOriginMutation(req, origin)) return json(res, 403, { error: "请从 Harta 页面提交操作" });
      const expensive = (req.method === 'POST' && EXPENSIVE_ROUTES.has(url.pathname)) || (req.method === 'GET' && /^\/api\/reports\/[^/]+\/export\//.test(url.pathname));
      const startsJob = req.method === 'POST' && JOB_ROUTES.has(url.pathname);
      let release;
      if (expensive || startsJob) {
        const user = requireUser(req, res);
        if (!user) return;
        if (!rateLimit(req, 'expensive', 30, 60 * 60 * 1000, user.email)) return json(res, 429, { error: "处理次数较多，请稍后再试" }, { 'retry-after': String(req.rateRetryAfter) });
        release = expensiveRequests.acquire(user.email);
        if (!release) return json(res, 429, { error: "已有任务正在处理，请完成后再试" }, { 'retry-after': '10' });
      }
      try { await withModelAccount(currentUser(req)?.email || 'unauthenticated', () => handleApi(req, res, url, origin)); } finally { release?.(); }
      return;
    }
    // A full workspace loads many local modules. Keep their budget separate
    // from document requests so normal navigation cannot prevent bootstrapping.
    const assetRequest = /\.(?:js|css|svg|png|jpe?g|webp|woff2?)$/i.test(url.pathname);
    if (!rateLimit(req, assetRequest ? "static-assets" : "static", assetRequest ? 2400 : 600, 60 * 1000)) {
      res.writeHead(429, {
        "content-type": "text/plain; charset=utf-8",
        ...securityHeaders(),
      });
      res.end("请求太频繁，请等一会儿再试");
      return;
    }
    if (!['GET', 'HEAD'].includes(req.method)) return json(res, 405, { error: "这个地址只支持读取" }, { allow: 'GET, HEAD' });
    if(!onAdminHost&&name.startsWith('/consult/')){
      try{
        const {entry,space}=resolveIntake(name.slice(9));
        const page=intakePage(entry,space.customers.find(c=>c.id===entry.customerId).name);
        res.writeHead(200,{...securityHeaders(),'content-type':'text/html; charset=utf-8','referrer-policy':'no-referrer','x-robots-tag':'noindex, nofollow','cache-control':'no-store',
          'content-security-policy':"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'"});
        return res.end(req.method==='HEAD'?'':page);
      }catch{return json(res,404,{error:'咨询入口已停用或不存在'});}
    }
    const adminHome = ['/admin', '/admin/'].includes(name) || (onAdminHost && name === '/');
    const adminLogin = name === '/admin/login';
    if (name === '/login.html' && url.searchParams.get('next') === 'admin') {
      res.writeHead(302, securityHeaders({ location: ADMIN_ORIGIN + '/admin/login' }));
      return res.end();
    }
    let file, versioned = false, adminFile = false;
    if (adminHome || adminLogin) {
      if (ADMIN_ORIGIN && !onAdminHost) {
        res.writeHead(302, securityHeaders({ location: ADMIN_ORIGIN + (adminLogin ? '/admin/login' : '/admin') + url.search }));
        return res.end();
      }
      if (adminHome) {
        const user = currentUser(req);
        if (!user) {
          res.writeHead(302, securityHeaders({ location: '/admin/login', vary: 'Cookie' }));
          return res.end();
        }
        if (!isAdmin(user)) return json(res, 403, { error: '需要管理员账号' });
      }
      adminFile = true;
      file = frontendFile(frontends.root('admin'), adminLogin ? 'login.html' : 'index.html');
      if (!file) return json(res, 503, { error: '运营后台尚未发布' });
    } else if (name.startsWith('/_ui/') || name.startsWith('/admin-assets/')) {
      let app, version, asset;
      if (name.startsWith('/_ui/')) {
        const match = name.match(/^\/_ui\/(admin|client)\/([^/]+)\/(.+)$/);
        if (!match || !versionPattern.test(match[2])) return json(res, 404, { error: '找不到资源' });
        [, app, version, asset] = match;
        versioned = true;
      } else {
        app = 'admin';
        asset = name.slice('/admin-assets/'.length);
      }
      adminFile = app === 'admin';
      if (!ADMIN_ORIGIN || onAdminHost === adminFile) file = frontends.asset(app, asset, version);
      if (!file) return json(res, 404, { error: '找不到资源' });
    } else if (onAdminHost) {
      return json(res, 404, { error: '找不到页面' });
    }
    // 甲方那一页：不进后台，只凭链接。链接不对就是 404，不提示"存在但没权限"。
    if (url.pathname.startsWith("/p/")) {
      if (!rateLimit(req, 'share', 30, 60 * 1000) || !rateLimit(req, 'share-global', 120, 60 * 1000, 'global')) return json(res, 429, { error: "读取太频繁，请稍后再试" }, { 'retry-after': String(req.rateRetryAfter) });
      const found = findShared(url.pathname.slice(3));
      if (!found) {
        res.writeHead(404, { "content-type": "text/plain; charset=utf-8", ...securityHeaders() });
        res.end("这个链接不对");
        return;
      }
      // 分享页每次都按当前行业包重跑硬检查。旧档不能因为当时还没有这条规则就绕过去。
      found.pack.checks = checkPack(found.pack, found.customer.hunt);
      if (hasHardBlock(found.pack.checks)) {
        res.writeHead(409, { "content-type": "text/plain; charset=utf-8", ...securityHeaders() });
        res.end("这份档还有红线或硬限制，先回工作台改完再分享");
        return;
      }
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        ...securityHeaders({ cache: "no-store" }),
      });
      res.end(renderPackPage(found.pack, found.customer));
      return;
    }

    // Resolve a release once per request, so a concurrent switch cannot mix files.
    const clientRoot = file ? null : frontends.root('client');
    if (!file) {
      if (!clientRoot) return json(res, 503, { error: '客户端尚未发布' });
      const home = name === '/' || name === '/index.html';
      const visitorHome = home && !currentUser(req);
      if (visitorHome && name === '/index.html') {
        res.writeHead(302, securityHeaders({ location: '/' + url.search, vary: 'Cookie' }));
        return res.end();
      }
      let doc;
      if (!home || visitorHome) {
        if (clientRoot !== ROOT) doc = publishedDocument(clientRoot, visitorHome ? '/' : name);
        else doc = visitorHome ? { body: publicSite.landing(), type: 'text/html; charset=utf-8' } : publicSite.resolve(name);
      }
      if (doc?.redirect) {
        res.writeHead(308, securityHeaders({ location: doc.redirect + url.search }));
        return res.end();
      }
      if (doc) {
        res.writeHead(200, securityHeaders({ ...publicSite.headers, ...doc.headers, 'content-type': doc.type }));
        return res.end(req.method === 'HEAD' ? undefined : doc.body);
      }
    }
    if (url.pathname === '/openfind' || url.pathname === '/openfind/') {
      const user = currentUser(req);
      if (!user) { res.writeHead(302, { location: '/login.html', ...securityHeaders() }); return res.end(); }
      if (!readWorkspace(user.email).customers.some(c => c.id === url.searchParams.get('customerId'))) return json(res, 404, { error: '请先在 Harta 中选择业务，再打开获客工作区' });
      const version = url.searchParams.get('uiVersion');
      if (version && !versionPattern.test(version)) return json(res, 404, { error: '找不到客户端版本' });
      const html = frontendFile(version ? frontends.root('client', version) : clientRoot, 'js/openfind-app/index.html');
      if (!html) return json(res, 503, { error: 'Harta 获客工作区尚未构建，请完成构建后重启服务' });
      await openFind.endpoint(user.email, url.searchParams.get('customerId'), { activate: true });
      res.writeHead(200, securityHeaders({ 'content-type': 'text/html; charset=utf-8', 'x-frame-options': 'SAMEORIGIN', 'content-security-policy': "base-uri 'none'; object-src 'none'; frame-ancestors 'self'; form-action 'self'" }));
      return res.end(req.method === 'HEAD' ? undefined : fs.readFileSync(html));
    }
    if (!file) {
      const relative = name === '/' ? 'index.html' : name.slice(1);
      if (clientPages.includes(relative) || isAsset(relative)) file = frontendFile(clientRoot, relative);
    }
    if (!file) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8", ...securityHeaders() });
      res.end("找不到");
      return;
    }
    const ext = path.extname(file);
    const stat = fs.statSync(file);
    // Assets without content hashes must revalidate, so deployments cannot retain stale scripts/images.
    const cache = ext === '.html' ? 'private, no-store' : versioned ? 'public, max-age=31536000, immutable' : 'no-cache';
    const assetHeaders = ['.jpg', '.jpeg', '.png', '.webp', '.svg', '.ico'].includes(ext) && publicSite.indexable && !adminFile
      ? { 'x-robots-tag': 'index, follow, max-image-preview:large' } : {};
    const etag = `W/"${stat.size.toString(16)}-${stat.mtimeMs.toString(16)}"`;
    const modified = stat.mtime.toUTCString();
    const candidates = String(req.headers['if-none-match'] || '').split(',').map(value => value.trim());
    const matches = candidates.includes('*') || candidates.some(value => value.replace(/^W\//, '') === etag.replace(/^W\//, ''));
    const since = req.headers['if-modified-since'];
    if (matches || (!req.headers['if-none-match'] && since && Math.floor(stat.mtimeMs / 1000) * 1000 <= Date.parse(since))) {
      res.writeHead(304, { etag, 'last-modified': modified, ...securityHeaders({ cache, ...assetHeaders }), ...(ext === '.html' ? { vary: 'Cookie' } : {}) });
      return res.end();
    }
    res.writeHead(200, {
      etag,
      'last-modified': modified,
      'content-length': stat.size,
      "content-type": TYPES[ext] || "application/octet-stream",
      ...securityHeaders({ cache, ...assetHeaders }),
      ...(ext === '.html' ? { vary: 'Cookie' } : {}),
    });
    if (req.method === 'HEAD') return res.end();
    const stream = fs.createReadStream(file);
    stream.on('error', () => res.destroy());
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  } catch (err) {
    json(res, err.statusCode || 500, { error: err.message || "服务器出错" });
  } finally { activeRequests--; }
});

// Bound slow headers/body uploads and idle keep-alive sockets; completed LLM requests may run longer.
server.headersTimeout = 15000;
server.requestTimeout = 120000;
server.keepAliveTimeout = 5000;
server.maxRequestsPerSocket = 100;
server.maxConnections = 256;
server.maxHeadersCount = 100;

server.listen(PORT, "127.0.0.1", () => {
  console.log(`HARTA http://127.0.0.1:${PORT}/`);
});

// Only durable user-created connections are resumed; boot creates no platform session.
function purgeOldContent() {
  if (maintenance) return;
  try { purgeExpiredContentRuns(); } catch {console.error('内容检查点清理未完成');}
}
setInterval(()=>{
  if(!maintenance&&!customerSync.hasJobs())customerSync.tick().catch(()=>console.error('微信客服同步未完成'));
},15000).unref();
setImmediate(purgeOldContent);
setInterval(purgeOldContent,60*60*1000).unref();
hostedBrowser.startWorker();

openFind.startWorker();
process.on('message', async message => {
  if (message?.type === 'resume-after-backup') { maintenance = false; openFind.startWorker(); return; }
  if (message?.type !== 'prepare-backup' || typeof message.id !== 'string') return;
  let ready = false;
  if (!maintenance && !activeRequests && !customerSync.hasJobs() && !hasCreativeJobs() && !hasContentJobs() && !hasAcquisitionJobs() && !hasAgentJobs() && !hasOutreachJobs()) {
    maintenance = true;
    ready = await openFind.prepareMaintenance();
    if (!ready) maintenance = false;
  }
  if (process.connected) process.send({type:'backup-ready',id:message.id,ready},()=>{});
});
let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true; maintenance = true;
  const timeout = setTimeout(() => process.exit(1), 15000); timeout.unref();
  await Promise.allSettled([openFind.stop(), hostedBrowser.stop(), new Promise(resolve => server.close(resolve))]);
  clearTimeout(timeout); process.exit(0);
}
for (const signal of ['SIGTERM','SIGINT','disconnect']) process.once(signal, shutdown);
