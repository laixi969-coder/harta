export type Platform = 'xiaohongshu' | 'douyin';
export interface PlatformConnection {
  network?: 'system' | 'direct';
  platform: Platform;
  status: 'disconnected' | 'opening' | 'awaiting_login' | 'ready' | 'challenge' | 'error';
  accountId?: string;
  accountName?: string;
  message: string;
  url?: string;
  checkedAt: string;
  browserOpen: boolean;
}
export type Mode = 'demo' | 'live';
export interface Note {
  organization?: {category:string;product:string;stage:string;archived:boolean;revision:number};
  id: string;
  title: string;
  body: string;
  author: string;
  authorId: string;
  platform: Platform;
  nativeId?: string;
  videoUrl?: string;
  detailState?: 'summary' | 'complete';
  type: 'image' | 'video';
  images: string[];
  cover: string;
  likes: number;
  comments: number;
  commentCountKnown?: boolean;
  saves: number;
  publishedAt: string;
  tags: string[];
  url: string;
  source: Mode;
}
export interface Comment {
  semantic?: SemanticReview;
  platform?: Platform;
  id: string;
  noteId: string;
  parentId: string | null;
  author: string;
  authorId: string;
  body: string;
  region: string;
  createdAt: string;
  likes: number;
  source: Mode;
}
export interface Lead {
  businessFit?: { workflowId:string; reason:string };
  assessment?: LeadAssessment;
  commentCreatedAt?: string;
  platform?: Platform;
  id: string;
  commentId: string;
  noteId: string;
  name: string;
  authorId: string;
  region: string;
  content: string;
  score: number;
  reason: string;
  status: 'new' | 'contacted' | 'qualified' | 'archived';
  memo: string;
  outreach: string;
  source: Mode;
  createdAt: string;
}
export interface LeadAssessment {
  inquiry?: {kind:string; reason:string; priority:boolean; step:string};
  intentType?: 'purchase' | 'service' | 'interest' | 'discussion' | 'resolved' | 'restricted';
  verdict?: string;
  limitations?: string[];
  threadEvidence?: { commentId: string; role: string; text: string }[];
  semantic?: SemanticReview;

  version: string;
  assessedAt: string;
  score: number;
  reason: string;
  stage: 'demand' | 'considering' | 'resolved' | 'discussion' | 'restricted';
  recommended: boolean;
  ageDays: number | null;
  withinSevenDays?: boolean;
  evidence: { label: string; excerpt: string; points: number }[];
  exclusions: string[];
}
export interface HartaSource { creativeVersionId?:string; customerId:string; packId:string; platform:'小红书'|'抖音'; index:number; draftVersion:number; sourceRevision:string; basisRevision?:string }
export interface Draft {
  hartaSource?: HartaSource;
  productionNotes?: string;
  productionShots?: string;
  platform?: Platform;
  kind?: 'image' | 'video';
  video?: string;
  origin?: 'original' | 'clone';
  id: string;
  noteId: string;
  title: string;
  body: string;
  tags: string[];
  images: string[];
  visibility: 'public' | 'private';
  accountId: string;
  status: 'draft' | 'published' | 'demo_published';
  receipt?: string;
  createdAt: string;
  updatedAt: string;
}
export interface Log {
  at: string;
  level: 'INFO' | 'SUCCESS' | 'WARN' | 'ERROR';
  message: string;
}
export interface Job {
  cursor?: string | null;
  visitedCursors?: string[];
  received?: number;
  overLimit?: number;
  duplicates?: number;
  requests?: number;
  stopReason?: 'target_reached' | 'source_exhausted' | 'cached' | 'interrupted' | 'error';

  dataProvider?: string;
  searchEvidence?: {
    sort: SearchInput['sort'];
    path: string;
    filterSelected: string | null;
    sortType: string | null;
  };
  query?: SearchInput;
  finishedAt?: string;
  dataFetchedAt?: string;
  cacheInvalidatedAt?: string;
  platform?: Platform;
  id: string;
  type: 'search' | 'comments';
  status: 'running' | 'completed' | 'stopped' | 'failed';
  keyword: string;
  noteId?: string;
  count: number;
  pages: number;
  elapsed: number;
  resultIds: string[];
  logs: Log[];
  source: Mode;
  createdAt: string;
  error?: string;
}
export interface SearchInput {
  forceRefresh?: boolean;
  platform?: Platform;
  keyword: string;
  limit: number;
  sort: 'general' | 'latest' | 'popular';
  noteType: 'all' | 'image' | 'video';
  interval: number;
  mode: Mode;
}
export interface Settings {
  platform?: Platform;
  connectionType?: 'browser' | 'http';
  mode: Mode;
  providerUrl: string;
  hasToken: boolean;
  hasCookie: boolean;
  rememberCookie: boolean;
  accountName: string;
  accountId: string;
}
export interface Account {
  platform?: Platform;
  connectionType?: 'browser' | 'http';
  id: string;
  name: string;
  hasCookie: boolean;
  rememberCookie: boolean;
  createdAt: string;
}
export interface Snapshot {
  sources?: Record<Platform, {provider:string; status:string; loginRequired?:boolean}>;
  workflows: AcquisitionWorkflow[];
  connections?: PlatformConnection[];
  accounts: Account[];
  notes: Note[];
  comments: Comment[];
  leads: Lead[];
  drafts: Draft[];
  jobs: Job[];
  settings: Settings;
}
export interface AcquisitionInput {
  serviceArea?: string;
  needTerms?: string;
  excludeTerms?: string;
  previewFirst?: boolean;
  links?: string[];
  noteType?: SearchInput['noteType'];
  keyword: string;
  platform: Platform;
  mode: Mode;
  searchLimit: number;
  maxNotes: number;
  commentLimit: number;
  supplement: boolean;
}
export interface QualificationComparison {
  total: number;
  reviewed: number;
  excluded: number;
  pending: number;
  agreed: number;
  ruleOnly: number;
  modelOnly: number;
  typeDifferences: number;
  rows: {
    commentId: string;
    ruleIntent: string;
    ruleAccepted: boolean;
    modelIntent?: string;
    modelAccepted?: boolean;
    status: 'excluded' | 'pending' | 'agree' | 'rule_only' | 'model_only' | 'type_difference';
    ruleReason: string;
    modelReason?: string;
    restrictions: string[];
    withinSevenDays: boolean;
  }[];
}
export interface QualificationReview {
  comparison?: QualificationComparison;
  reviewedAt: string;
  version: string;
  originalCommentIds: string[];
  addedCommentIds: string[];
  removedCommentIds: string[];
  reviewedCommentCount: number;
  semanticStatus: string;
}
export interface SemanticReview {
  managedBy?: 'harta';
  providerName?: string;
  validationWarning?: string;
  verdict: 'purchase' | 'service' | 'interest' | 'discussion' | 'resolved';
  reason: string;
  quotes: string[];
  limitations: string[];
  model: string;
  reviewedAt: string;
  inputHash: string;
}
export interface LlmSettings {
  managedBy?: 'harta';
  providerName?: string;
  ready?: boolean;
  requestTimeoutSeconds: number;
  reviewTimeoutSeconds: number;
  enabled: boolean;
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
  models: { id: string; created?: number }[];
  modelsSyncedAt?: string;
  testedAt?: string;
  maxComments: number;
}
export interface AcquisitionWorkflow {
  tracksFlowRequests?: boolean;
  previewAccepted?: boolean;
  qualificationReview?: QualificationReview;
  reviewProgress?: {
    status: 'running' | 'completed' | 'failed';
    total: number;
    eligible: number;
    excluded: number;
    reviewed: number;
    pending: number;
    message: string;
    startedAt: string;
    updatedAt: string;
  };

  id: string;
  input: AcquisitionInput;
  status: 'running' | 'paused' | 'completed';
  stage: 'search' | 'comments' | 'assess' | 'done';
  searchIndex: number;
  searchJobIds: string[];
  noteIds: string[];
  selectedNoteIds: string[];
  completedNoteIds: string[];
  commentIds: string[];
  leadIds: string[];
  candidateComments?: Record<string, string>;
  currentJobId?: string;
  message: string;
  logs: Log[];
  createdAt: string;
  updatedAt: string;
  finishedAt?: string;
}

export type CollectionPolicy = Record<
  'search' | 'comments',
  { dailyLimit: number; intervalMs: number }
>;
export interface ProtectionView {
  paused: boolean;
  reason: string;
  counts: Record<'search' | 'comments' | 'publish' | 'prepare', number>;
  policy: CollectionPolicy;
  resetAt: number;
  budgets: Record<'search' | 'comments', { remaining: number; availableAt: number | null }>;
}
