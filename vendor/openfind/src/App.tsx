import { createStateRefresh } from './state-refresh';
import { CustomerRecord } from './components/CustomerRecord';
import { isAcquisitionPage } from '../../../js/acquisition-route.js';
import { FollowUp } from './components/FollowUp';
import { Inbox } from './components/Inbox';
import { NavigationDialog, useMobileNavigation } from './components/Navigation';
import { useCallback, useEffect, useState, useRef, useMemo } from 'react';
import {
  ClipboardCheck,
  Search,
  Compass,
  Users,
  MessageSquareText,
  PenLine,
  History,
  Settings,
  ChevronRight,
  ArrowUpRight,
  Plus,
  Check,
  AlertCircle,
  X,
  BookOpen,
  Monitor,
  PanelLeftClose,
  PanelLeftOpen,
  Workflow,
  Radio,
  Menu,
} from 'lucide-react';
import type { Snapshot, Note, Draft, Job } from '../shared/types';
import { api, getState, workbenchLocation } from './api';
import { WorkspaceContext, type Page } from './context';
import { Acquisition } from './components/Acquisition';
import { Discover } from './components/Discover';
import { Comments, Leads } from './components/Customers';
import { Studio, Editor, type ProductionSeed } from './components/Studio';
import { SettingsPage, HistoryPage, Guide } from './components/System';
const navs: { id: Page; name: string; icon: typeof Search }[] = [
  { id: 'acquisition', name: '一键获客', icon: Workflow },
  { id: 'discover', name: '发现作品', icon: Compass },
  { id: 'comments', name: '评论采集', icon: MessageSquareText },
  { id: 'leads', name: '线索管理', icon: Users },
  { id: 'inbox', name: '私信工作台', icon: MessageSquareText },
  { id: 'followup', name: '客户跟进', icon: ClipboardCheck },
  { id: 'studio', name: '内容工作室', icon: PenLine },
  { id: 'history', name: '任务记录', icon: History },
];
function currentPage(): Page {
  const p = location.hash.slice(1);
  return [...navs.map((n) => n.id), 'settings'].includes(p) ? (p as Page) : 'discover';
}
const embedded = window.parent !== window;
export default function App() {
  const unsaved = useRef(new Map<string,boolean>());
  const [routeRevision,setRouteRevision] = useState(0);
  const setUnsaved = useCallback((key:string,value:boolean) => {
    if(value) unsaved.current.set(key,true); else unsaved.current.delete(key);
    if(embedded) parent.postMessage({type:'harta-acquisition-dirty',customerId:new URLSearchParams(location.search).get('customerId'),dirty:unsaved.current.size>0},location.origin);
  }, []);
  const mobile = useMobileNavigation();
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [data, setData] = useState<Snapshot | null>(null),
    [businessName, setBusinessName] = useState('Harta 业务'),
    [page, setPage] = useState<Page>(currentPage),
    [error, setError] = useState(''),
    [toast, setToast] = useState<{ text: string; error: boolean } | null>(null),
    [editor, setEditor] = useState<{ note?: Note; draft?: Draft; seed?: ProductionSeed; instance?: string } | null>(null),
    [guide, setGuide] = useState(false),
    [collapsed, setCollapsed] = useState(false),
    [commentNoteId, setCommentNoteId] = useState('');
  const notify = useCallback((text: string, error = false) => setToast({ text, error }), []);
  const refresh = useMemo(() => createStateRefresh({
    load: getState,
    onSuccess: value => { setData(value); setError(''); },
    onError: error => setError((error as Error).message),
  }), []);
  const navigate = useCallback((p: Page) => {
    if(embedded && p === 'followup') { parent.postMessage({type:'harta-acquisition-native',view:'conversations',customerId:new URLSearchParams(location.search).get('customerId')},location.origin); return; }
    if(unsaved.current.size && !window.confirm('有未保存的修改，放弃并继续？')) return;
    unsaved.current.clear(); setEditor(null); setUnsaved('route',false);
    setNavigationOpen(false);
    location.hash = p;
    setPage(p);
  }, [setUnsaved]);
  useEffect(() => { if (!mobile) setNavigationOpen(false); }, [mobile]);
  useEffect(() => { window.scrollTo({ top: 0, behavior: 'instant' }); }, [page]);
  useEffect(() => {
    void refresh();
    void api<{name:string}>('/harta/context').then(c => setBusinessName(c.name)).catch(() => {});
    const id = setInterval(() => {
      if (document.visibilityState === 'hidden' || (embedded && !window.frameElement?.getClientRects().length)) return;
      void refresh();
    }, 3000);
    const hash = () => { setPage(currentPage()); setNavigationOpen(false); if(embedded) parent.postMessage({type:'harta-acquisition-page',page:currentPage(),params:Object.fromEntries([...new URLSearchParams(location.search)].filter(([key])=>['note','lead','job','platform','workflow'].includes(key))),customerId:new URLSearchParams(location.search).get('customerId')},location.origin); };
    window.addEventListener('hashchange', hash);
    return () => {
      clearInterval(id);
      window.removeEventListener('hashchange', hash);
    };
  }, [refresh]);
  useEffect(() => {
    if(!embedded) return;
    const receive = (event:MessageEvent) => {
      const message=event.data;
      if(event.origin===location.origin && event.source===parent && message?.type==='harta-production-handoff' && message.customerId===new URLSearchParams(location.search).get('customerId')) {
        const seed=message.seed;
        if(seed?.productionShots!=null && (typeof seed.productionShots!=='string'||seed.productionShots.length>12000))return;
        if(!seed || !seed.hartaSource || seed.hartaSource.customerId!==message.customerId || (seed.productionNotes != null && (typeof seed.productionNotes!=='string' || seed.productionNotes.length>120000)) || typeof seed.title!=='string' || seed.title.length>12000 || typeof seed.body!=='string' || seed.body.length>12000 || !['xiaohongshu','douyin'].includes(seed.platform) || !['image','video'].includes(seed.kind) || !Array.isArray(seed.images) || seed.images.length>11 || seed.images.some((s:unknown)=>typeof s!=='string' || s.length>6*1024*1024 || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(s))) return;
        if(unsaved.current.size && !window.confirm('当前内容有未保存的修改，放弃并继续？'))return;
        unsaved.current.clear();setPage('studio');setEditor({seed,instance:crypto.randomUUID()});notify('已带入制作草稿，请添加素材并保存到工作室');return;
      }
      if(event.origin!==location.origin || event.source!==parent || message?.type!=='harta-acquisition-navigate' || message.customerId!==new URLSearchParams(location.search).get('customerId') || !isAcquisitionPage(message.page)) return;
      const params=new URLSearchParams(location.search);
      for(const key of ['note','lead','job','platform','workflow']) { params.delete(key); if(typeof message.params?.[key]==='string') params.set(key,message.params[key]); }
      history.replaceState(null,'',location.pathname+'?'+params+'#'+message.page);
      unsaved.current.clear(); setEditor(null); setUnsaved('route',false);
      setCommentNoteId(message.params?.note || '');
      setPage(message.page);setRouteRevision(n=>n+1);
    };
    window.addEventListener('message',receive);
    parent.postMessage({type:'harta-acquisition-ready',customerId:new URLSearchParams(location.search).get('customerId')},location.origin);
    return ()=>window.removeEventListener('message',receive);
  },[setUnsaved,notify]);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(id);
  }, [toast]);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        navigate('discover');
        setTimeout(() => document.getElementById('agent-input')?.focus(), 50);
      }
      if (
        e.key === '?' &&
        !(e.target instanceof HTMLInputElement) &&
        !(e.target instanceof HTMLTextAreaElement)
      )
        setGuide(true);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [navigate]);
  const collect = useCallback(
    async (note: Note) => {
      try {
        const j = await api<Job>('/comments/collect', {
          noteId: note.id,
          limit: 60,
          interval: 1000,
        });
        setCommentNoteId(j.noteId!);
        history.replaceState(null,'',workbenchLocation({note:j.noteId!},currentPage()));
        navigate('comments');
        await refresh();
        notify('评论采集已开始，包含楼中楼回复');
      } catch (e) {
        notify((e as Error).message, true);
      }
    },
    [navigate, refresh, notify],
  );
  const title = navs.find((n) => n.id === page)?.name || '连接设置';
  if (!data)
    return (
      <div className="boot">
        <div className="brand-mark">
          <Search />
        </div>
        <h1>Harta</h1>
        <p>{error ? '本地服务暂时无法连接' : '正在打开你的获客工作台…'}</p>
        {error && (
          <>
            <p>{error}</p>
            <button className="btn primary" onClick={() => void refresh()}>
              重新连接
            </button>
          </>
        )}
      </div>
    );
  const activeFlows = data.workflows.filter((w) => w.status === 'running');
  const running =
    activeFlows.length +
    data.jobs.filter(
      (j) => j.status === 'running' && !activeFlows.some((w) => w.currentJobId === j.id),
    ).length;
  const sidebar = (
    <aside className="sidebar">
      <a className="brand" href="#discover" aria-label="Harta 获客工作区首页" onClick={() => navigate('discover')}>
        <span className="brand-mark">
          <Search size={23} /><Plus size={12} className="brand-plus" />
        </span>
        <span>Harta</span>
      </a>
      <div className="workspace-selector">
        <span className="workspace-avatar">H</span>
        <div><b>{businessName}</b><small>Harta · 业务工作台</small></div>
        <ChevronRight size={14} />
      </div>
      <div className="nav-label">工作空间 <span>WORKSPACE</span></div>
      <nav aria-label="获客工作区">
        {navs.map((n) => (
          <button
            key={n.id}
            aria-label={n.name}
            title={n.name}
            aria-current={page === n.id ? 'page' : undefined}
            className={`nav-item ${page === n.id ? 'active' : ''}`}
            onClick={() => navigate(n.id)}
          >
            <n.icon size={19} /><span>{n.name}</span>
            {n.id === 'leads' && data.leads.length > 0 && <em>{data.leads.length}</em>}
            {n.id === 'history' && running > 0 && <span className="nav-running" />}
          </button>
        ))}
      </nav>
      <div className="sidebar-platform">
        <div className="platform-top">
          <span className="xhs-icon">小红书</span><b>小红书 / 抖音</b><span className="dot" />
        </div>
        <p>{data.settings.mode === 'demo' ? '本地演示环境' : '真实服务模式'}</p>
        <button onClick={() => navigate('settings')}>管理连接<ArrowUpRight size={13} /></button>
      </div>
      <div className="sidebar-bottom">
        <button
          aria-label="连接设置"
          title="连接设置"
          aria-current={page === 'settings' ? 'page' : undefined}
          className={`nav-item ${page === 'settings' ? 'active' : ''}`}
          onClick={() => navigate('settings')}
        >
          <Settings size={18} /><span>连接设置</span>
        </button>
        <button
          aria-label="使用指南与视频解析"
          title="使用指南与视频解析"
          className="nav-item"
          onClick={() => { setNavigationOpen(false); setGuide(true); }}
        >
          <BookOpen size={18} /><span>使用指南与视频解析</span>
        </button>
        <div className="user-line">
          <span className="user-avatar">H</span>
          <div><b>Harta</b><small>已登录 · 业务独立数据</small></div>
          <span className="local-pill">本地</span>
        </div>
      </div>
    </aside>
  );
  return (
    <WorkspaceContext.Provider
      value={{
        data,
        refresh,
        notify,
        navigate,
        clone: (note) => setEditor({ note }),
        editDraft: (draft) => setEditor({ draft }),
        newDraft: () => setEditor({}),
        collect,
        commentNoteId,
        setCommentNoteId,
        setUnsaved,
        embedded,
      }}
    >
      <div className={`app-shell ${embedded ? 'embedded' : ''} ${collapsed ? 'collapsed' : ''}`}>
        {!embedded && (mobile ? (
          <NavigationDialog open={navigationOpen} onClose={() => setNavigationOpen(false)}>
            {sidebar}
          </NavigationDialog>
        ) : sidebar)}
        <div className="main-shell">
          {!embedded && <header className="topbar">
            <div className="breadcrumbs">
              <button
                className={mobile ? "btn sidebar-toggle ui-menu-toggle" : "icon-btn sidebar-toggle"}
                aria-label={mobile ? '打开导航' : '切换侧栏'}
                aria-expanded={mobile ? navigationOpen : !collapsed}
                aria-controls={mobile ? 'openfind-navigation' : undefined}
                onClick={() => mobile ? setNavigationOpen(true) : setCollapsed((v) => !v)}
              >
                {mobile ? <><Menu size={18} /><span>菜单</span></> : collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
              </button>
              <span className="breadcrumb-business">{businessName}</span>
              <ChevronRight className="breadcrumb-divider" size={13} />
              <b>{title}</b>
            </div>
            <div className="topbar-right">
              <span className="service-status">
                <i className="dot" />
                本地服务运行中
              </span>
              <button
                className="shortcut"
                onClick={() => {
                  navigate('discover');
                  setTimeout(() => document.getElementById('agent-input')?.focus(), 50);
                }}
              >
                <Search size={14} />
                <span>快速开始</span>
                <kbd>⌘ K</kbd>
              </button>
              <button
                className="user-avatar"
                aria-label="打开连接设置"
                onClick={() => navigate('settings')}
              >
                H
              </button>
            </div>
          </header>}
          <main className="main-content" key={routeRevision}>
            {error && (
              <div className="inline-error">
                <AlertCircle size={15} />
                与本地服务的连接中断，正在重试。{error}
              </div>
            )}
            {page === 'acquisition' && <Acquisition />}
            {page === 'discover' && <Discover />}
            {page === 'comments' && <Comments />}
            {page === 'leads' && <Leads />}
            {page === 'followup' && (embedded ? <CustomerRecord /> : <FollowUp />)}
            {page === 'inbox' && <Inbox key={routeRevision} />}
            {page === 'studio' && <Studio />}
            {page === 'history' && <HistoryPage />}
            {page === 'settings' && <SettingsPage />}
            {!embedded && <footer className="workspace-footer">
              <span>
                <Workflow size={13} /> Harta
              </span>
              <span title="Harta 获客工作区">
                <Monitor size={12} /> 数据保存在本机
              </span>
            </footer>}
          </main>
        </div>
        {toast && (
          <div
            className={`toast ${toast.error ? 'error' : ''}`}
            role={toast.error ? 'alert' : 'status'}
          >
            {toast.error ? <AlertCircle size={18} /> : <Check size={18} />}
            <span>{toast.text}</span>
            <button aria-label="关闭提示" onClick={() => setToast(null)}>
              <X size={15} />
            </button>
          </div>
        )}
        {running > 0 && (
          <button
            className="running-indicator"
            onClick={() => navigate(activeFlows.length ? 'acquisition' : 'history')}
          >
            <Radio size={15} />
            {running} 个任务正在运行
          </button>
        )}
        {editor && (
          <Editor key={editor.instance || editor.draft?.id || editor.note?.id || 'new'} note={editor.note} draft={editor.draft} seed={editor.seed} onClose={() => setEditor(null)} />
        )}
        {guide && <Guide onClose={() => setGuide(false)} />}
      </div>
    </WorkspaceContext.Provider>
  );
}
