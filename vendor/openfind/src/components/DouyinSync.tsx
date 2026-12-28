import { useEffect, useRef, useState } from 'react';
import type { PlatformConnection } from '../../shared/types';
import { api, apiUrl } from '../api';
import { Busy, Modal } from './ui';

const interval = 3 * 60_000;
const inboxOpen = () => window.parent === window || !!window.frameElement?.getClientRects().length;
export const inboxVisible = () => document.visibilityState === 'visible' && inboxOpen();

type Account = PlatformConnection & { accountId: string };
function verified(state: PlatformConnection): state is Account {
  return state.platform === 'douyin' && state.status === 'ready' && /^[1-9]\d{0,31}$/.test(state.accountId || '');
}

// A QR code proves nothing on its own. Only continue on a verified messaging
// identity from this business's browser, never from a query string or storage.
async function connect(signal: AbortSignal, show: (image: Blob) => void, refresh: boolean) {
  const check = () => api<PlatformConnection>('/platforms/douyin/status', {}, 'POST', signal);
  let state = await api<PlatformConnection>('/platforms/douyin/login', {}, 'POST', signal);
  const expires = Date.now() + 120_000;
  let previewed = false, identityPending = 0;
  for (;;) {
    signal.throwIfAborted();
    if (verified(state)) return state;
    if (state.status === 'challenge' || state.status === 'error' || state.status === 'disconnected')
      throw new Error(state.message || '请在官方浏览器完成验证后重新连接');
    if (Date.now() >= expires) throw new Error('扫码已超时，请重新连接抖音');
    if (state.status === 'ready') {
      // The profile link can render before the numeric messaging ID.
      identityPending ||= Date.now();
      if (Date.now() - identityPending > 10_000) throw new Error('尚未核实抖音私信账号，请在官方浏览器确认后重新连接');
    } else if (!previewed) {
      const res = await fetch(apiUrl('/platforms/douyin/login-preview'), {
        method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({refresh}), signal,
      });
      // Login may have completed while the preview was being captured.
      if (res.ok && res.headers.get('content-type')?.includes('image/png')) {
        const image = await res.blob();
        signal.throwIfAborted();
        show(image);
      } else {
        state = await check();
        if (!res.ok && !verified(state)) throw new Error((await res.json()).error || '无法显示扫码页');
        previewed = true;
        continue;
      }
      previewed = true;
    }
    await new Promise(resolve => setTimeout(resolve, 3000));
    signal.throwIfAborted();
    if (inboxVisible()) state = await check();
  }
}

type Batch = { listed: number } | { read: number; linked: number; remaining: number };
function summary(result: Batch) {
  if ('listed' in result) return '已同步 ' + result.listed + ' 个会话，未打开会话';
  if (!result.read) return '未找到可唯一匹配的线索，可在会话中手动关联原评论';
  return '已读取 ' + result.read + ' 个会话，新关联 ' + result.linked + ' 条线索' +
    (result.remaining ? '，另有 ' + result.remaining + ' 个可继续同步' : '');
}

export function DouyinSync({busy, setBusy, onAccount, update}: {
  busy: boolean; setBusy: (busy: boolean) => void;
  onAccount: (id: string) => void; update: () => Promise<void>;
}) {
  const [account, setAccount] = useState<Account>();
  const [automatic, setAutomatic] = useState(false);
  const [preview, setPreview] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const current = useRef<AbortController | null>(null);
  const snapshot = useRef<AbortController | null>(null);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  function stop() {
    snapshot.current?.abort();
    if (current.current) {
      current.current.abort();
      current.current = null;
      setBusy(false);
    }
    setAutomatic(false);
    setPreview('');
    setStatus('已停止同步');
  }

  useEffect(() => {
    // Read only the worker's local connection snapshot. Visiting the page
    // never opens a browser or a conversation.
    const request = new AbortController();
    snapshot.current = request;
    void api<PlatformConnection[]>('/platforms', undefined, 'GET', request.signal).then(rows => {
      const active = rows.find(verified);
      if (!request.signal.aborted && active) {
        setAccount(active);
        onAccount(active.accountId);
      }
    }).catch(() => {});
    const frame = window.frameElement;
    // The child document's own resize callbacks can be suspended as soon
    // as the host hides its frame. Observe from the still-visible host.
    const Observer = frame?.ownerDocument.defaultView?.ResizeObserver || ResizeObserver;
    const observer = new Observer(() => { if (!inboxOpen()) stop(); });
    if (frame) observer.observe(frame);
    window.addEventListener('pagehide', stop);
    return () => {
      request.abort();
      current.current?.abort();
      observer.disconnect();
      window.removeEventListener('pagehide', stop);
    };
  }, []);

  async function sync(mode: 'list' | 'once' | 'auto', refresh = false) {
    if (current.current || !inboxVisible()) return;
    snapshot.current?.abort(); // A late initial snapshot must never switch an active grant.
    const request = new AbortController();
    current.current = request;
    const signal = request.signal;
    setBusy(true);
    setError('');
    setStatus('');
    setAutomatic(mode === 'auto');
    try {
      const owner = account || await connect(signal, image => setPreview(URL.createObjectURL(image)), refresh);
      signal.throwIfAborted();
      if (!inboxVisible()) return stop();
      setPreview('');
      setAccount(owner);
      onAccount(owner.accountId);
      const result = await api<Batch>('/inbox/douyin/sync',
        {accountId: owner.accountId, matchLeads: mode !== 'list'}, 'POST', signal);
      signal.throwIfAborted();
      setStatus(new Date().toLocaleTimeString('zh-CN') + ' · ' + summary(result));
      await update();
    } catch (e) {
      if (signal.aborted) return;
      setError('同步已暂停。' + (e as Error).message);
      setAccount(undefined);
      setAutomatic(false);
      setPreview('');
    } finally {
      if (request === current.current) {
        current.current = null;
        setBusy(false);
      }
    }
  }

  // Only schedule after a completed batch. No server poller or durable grant.
  useEffect(() => {
    if (!automatic || !account) return;
    const pause = () => {
      if (!inboxVisible() && current.current) stop();
    };
    document.addEventListener('visibilitychange', pause);
    const timer = !busy ? setInterval(() => void sync('auto'), interval) : undefined;
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', pause);
    };
  }, [automatic, busy, account]);

  return <>
    {account && <span className="field-hint">{account.accountName || '抖音账号'} · ID {account.accountId}</span>}
    <div className="native-platform-actions">
      {!automatic && <button className={account ? 'btn' : 'btn primary'} disabled={busy} onClick={() => void sync('list')}>
        {account ? '刷新列表' : '连接抖音并同步列表'}
      </button>}
      {account && !automatic && <>
        <button className="btn" disabled={busy} onClick={() => void sync('once')}>同步匹配会话</button>
        <button className="btn primary" disabled={busy} onClick={() => void sync('auto')}>开启自动同步</button>
      </>}
      {current.current && <Busy text={account ? '正在同步' : '正在连接抖音'} />}
      {(automatic || current.current) && <button className="btn" onClick={stop}>
        {automatic ? '停止自动同步' : '取消'}
      </button>}
    </div>
    {account && <p className="field-hint">
      {automatic ? '自动同步中。' : ''}每次按用户 ID 读取最多 5 个唯一匹配的会话，可能标为已读。自动同步仅在本页可见时每 3 分钟执行，离开本页即停止。
    </p>}
    {status && <p role="status" className="field-hint">{status}</p>}
    {error && <p role="alert" className="inline-error">{error}</p>}
    {preview && <Modal wide title="抖音扫码登录" sub="用抖音扫码并在手机确认，成功后自动同步列表。安全验证需在官方浏览器完成。" onClose={stop}>
      <img src={preview} style={{width:'100%'}} alt="抖音官方登录页二维码" />
      <div className="native-platform-actions">
        <button className="btn" onClick={() => { stop(); void sync('list', true); }}>刷新二维码</button>
        <button className="btn" onClick={stop}>取消连接</button>
      </div>
    </Modal>}
  </>;
}
