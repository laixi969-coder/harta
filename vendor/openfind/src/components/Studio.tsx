import {StudioStandards} from './StudioStandards';
import {footageReview,legacyVideoShots} from '../../../../js/video-shots.js';
import { MediaGallery, MediaImage } from './Media';
import { useState, useRef, useEffect } from 'react';
import {
  Plus,
  PenLine,
  ArrowRight,
  Image as ImageIcon,
  Upload,
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  X,
  Save,
  Send,
  Download,
  Trash2,
  Copy,
  Clock,
  CheckCircle2,
  ShieldCheck,
  Eye,
  ExternalLink,
} from 'lucide-react';
import type { Note, Draft, Platform, HartaSource } from '../../shared/types';
import { api, safeUrl, apiUrl, mediaUrl, downloadDraft } from '../api';
import { useWorkspace } from '../context';
import { AccountForm } from './Accounts';
import { Modal, PageHeading, Empty, Busy, ExternalLink as SourceLink, SourceTag } from './ui';
export function Studio() {
  const { data, navigate, editDraft, notify, refresh, newDraft } = useWorkspace();
  const [filter, setFilter] = useState('all'),
    [query, setQuery] = useState(''),
    [platformFilter, setPlatformFilter] = useState('all');
  const drafts = data.drafts.filter(
    (d) =>
      (platformFilter === 'all' || d.platform === platformFilter) &&
      [d.title, d.body, ...d.tags]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()) &&
      (filter === 'all' ||
        (filter === 'draft' && d.status === 'draft') ||
        (filter === 'published' && d.status !== 'draft')),
  );
  async function remove(id: string) {
    try {
      await api(`/drafts/${id}`, undefined, 'DELETE');
      await refresh();
      notify('草稿已删除');
    } catch (e) {
      notify((e as Error).message, true);
    }
  }
  return (
    <>
      <PageHeading
        title="内容工作室"
        action={
          <div className="original-creation-tools">
            <button className="btn" onClick={() => navigate('discover')}>
              从作品开始创作
            </button>
            <button className="btn primary" onClick={newDraft}>
              <Plus size={16} />
              新建内容
            </button>
          </div>
        }
      />
      <section className="panel results-box">
        <div className="results-heading">
          <div>
            <h2>
              我的创作<span>{data.drafts.length}</span>
            </h2>

          </div>
        </div>
        <div className="results-toolbar">
          <div className="filter-tabs">
            {[
              ['all', '全部创作'],
              ['draft', '草稿箱'],
              ['published', '发布记录'],
            ].map(([id, t]) => (
              <button
                key={id}
                onClick={() => setFilter(id)}
                className={filter === id ? 'active' : ''}
              >
                {t}
              </button>
            ))}
          </div>
          <label className="field-label">
            发布平台
            <select
              aria-label="创作平台筛选"
              value={platformFilter}
              onChange={(e) => setPlatformFilter(e.target.value)}
            >
              <option value="all">全部平台</option>
              <option value="xiaohongshu">小红书</option>
              <option value="douyin">抖音</option>
            </select>
          </label>
          <input
            aria-label="搜索创作"
            placeholder="搜索标题、正文或话题"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <p className="field-hint studio-filter-count" role="status">
          显示 {drafts.length} / {data.drafts.length} 篇 · 草稿保存与发布记录分别保留
        </p>
        {drafts.length ? (
          <div className="draft-grid">
            {drafts.map((d) => (
              <article className="draft-card" key={d.id}>
                <button className="draft-cover" onClick={() => editDraft(d)}>
                  {d.kind === 'video' && d.video ? (
                    <video
                      src={mediaUrl(d.video)}
                      muted
                      preload="metadata"
                      aria-label={d.title}
                    />
                  ) : (
                    <MediaImage url={d.images[0]} alt={d.title} />
                  )}
                  <span className={`draft-state ${d.status !== 'draft' ? 'published' : ''}`}>
                    {d.status === 'draft'
                      ? '草稿'
                      : d.status === 'demo_published'
                        ? '模拟发布'
                        : '已发布'}
                  </span>
                </button>
                <div>
                  <span className="field-hint">
                    {d.platform === 'douyin' ? '抖音' : '小红书'} ·{' '}
                    {d.kind === 'video' ? '视频' : `${d.images.length} 张图片`}
                  </span>
                  <h3>{d.title}</h3>
                  <p>
                    <Clock size={12} />
                    {new Date(d.updatedAt).toLocaleString('zh-CN')}
                  </p>
                  <div className="draft-actions">
                    <button className="text-btn" onClick={() => editDraft(d)}>
                      <PenLine size={13} />
                      继续编辑
                    </button>
                    {!d.hartaSource?.creativeVersionId && <button
                      type="button"
                      title="下载图文草稿包"
                      onClick={() =>
                        void downloadDraft(d.id).catch((e) => notify(e.message, true))
                      }
                    >
                      <Download size={15} />
                    </button>}
                    <button
                      className="icon-btn"
                      aria-label={`删除草稿 ${d.title}`}
                      onClick={() => void remove(d.id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <Empty
            title={
              query || platformFilter !== 'all' || filter !== 'all'
                ? '没有符合条件的草稿'
                : '还没有内容草稿'
            }
            sub={query || platformFilter !== 'all' || filter !== 'all' ? '换个关键词，或清除筛选。' : '从作品中选择「参考创作」，或新建草稿。'}
            action={
              <button
                className="btn primary"
                onClick={() =>
                  query || platformFilter !== 'all' || filter !== 'all'
                    ? (setQuery(''), setPlatformFilter('all'), setFilter('all'))
                    : navigate('discover')
                }
              >
                {query || platformFilter !== 'all' || filter !== 'all'
                  ? '清除筛选'
                  : '去发现作品'}
                <ArrowRight size={15} />
              </button>
            }
          />
        )}
      </section>
    </>
  );
}
export type ProductionSeed = {title:string; body:string; productionNotes?:string; productionShots?:string; platform:Platform; kind:'image'|'video'; images:string[]; hartaSource:HartaSource};

function FootagePreview({src,shots}:{src?:string;shots:string}) {
  const player=useRef<HTMLVideoElement>(null);
  const [duration,setDuration]=useState<number|null>(null);
  const [failed,setFailed]=useState(false);
  const {rows,planned,actual,delta}=footageReview(shots,duration);
  const seconds=(n:number)=>Number(n.toFixed(2))+' 秒';
  const seek=(start:number|null)=>{
    const video=player.current;
    if(start==null||!video||!Number.isFinite(video.duration)||start>=video.duration)return;
    video.pause();
    video.currentTime=start;
  };
  return <>
    <video src={src} controls playsInline ref={player} preload="metadata"
      onDurationChange={event=>setDuration(event.currentTarget.duration)}
      onError={()=>{setFailed(true);setDuration(null);}} />
    <details className="footage-review">
      <summary>核对成片与分镜</summary>
      <p role="status">
        {failed||!src?'浏览器无法读取这段视频，请核对文件格式。':actual==null?'正在读取成片时长…':'成片 '+seconds(actual)}
        {planned!=null&&' · 分镜至 '+seconds(planned)}
        {delta!=null&&delta!==0&&(' · 成片'+(delta>0?'长 ':'短 ')+seconds(Math.abs(delta)))}
      </p>
      {!rows.length?<p>未带入分镜。</p>:<>
        {planned==null&&<p>分镜时间不完整或有重叠，仅可定位有明确时间的镜头。</p>}
        {rows.map(row=>{
          const label=`第 ${row.index} 镜`;
          return <div className="footage-shot" key={row.index}>
            {row.seekable&&row.start!=null
              ?<button type="button" className="btn" aria-label={`定位到${label}`} onClick={()=>seek(row.start)}>{label} · {seconds(row.start)}</button>
              :<span>{label}</span>}
            <span>{row.visual}{row.truncated&&<strong>{row.seekable?' · 末段超出成片':' · 超出成片'}</strong>}</span>
          </div>;
        })}
      </>}
    </details>
  </>;
}

export function Editor({
  note,
  draft: initial,
  seed,
  onClose,
}: {
  note?: Note;
  draft?: Draft;
  seed?: ProductionSeed;
  onClose: () => void;
}) {
  const { data, refresh, notify, navigate, setUnsaved } = useWorkspace();
  const source = note || data.notes.find((n) => n.id === initial?.noteId);
  const hartaSource = initial?.hartaSource || seed?.hartaSource;
  const productionNotes = initial?.productionNotes ?? seed?.productionNotes ?? '';
  const productionShots = initial?.productionShots ?? seed?.productionShots ?? legacyVideoShots(productionNotes);

  const [platform, setPlatform] = useState<Platform>(
    initial?.platform || seed?.platform || source?.platform || data.settings.platform || 'xiaohongshu',
  );
  const [kind, setKind] = useState<'image' | 'video'>(initial?.kind || seed?.kind || 'image');
  const [video, setVideo] = useState(initial?.video || '');
  const videoFile = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState(initial?.title || seed?.title || note?.title.slice(0, 20) || ''),
    [body, setBody] = useState(initial?.body || seed?.body || note?.body || ''),
    [tags, setTags] = useState((initial?.tags || note?.tags || []).join(' ')),
    [images, setImages] = useState<string[]>(initial?.images || seed?.images || note?.images || []),
    [visibility, setVisibility] = useState<Draft['visibility']>(
      initial?.visibility || 'public',
    ),
    [accountId, setAccountId] = useState(
      initial?.accountId ||
        data.accounts.find(
          (a) =>
            (a.platform || 'xiaohongshu') ===
              (seed?.platform || source?.platform || data.settings.platform || 'xiaohongshu') &&
            a.connectionType === 'browser',
        )?.id ||
        data.settings.accountId,
    ),
    [saved, setSaved] = useState<Draft | undefined>(initial),
    [busy, setBusy] = useState(''),
    [dirty, setDirty] = useState(Boolean(seed)),
    [preview, setPreview] = useState(false),
    [returned, setReturned] = useState(false),
    [accountDialog, setAccountDialog] = useState(false),
    [closeRequested, setCloseRequested] = useState(false);
  useEffect(()=>{setUnsaved?.('editor',dirty);return ()=>setUnsaved?.('editor',false);},[dirty,setUnsaved]);
  const file = useRef<HTMLInputElement>(null);
  const demo = source?.source === 'demo';
  const valid =
    title.trim().length > 0 &&
    title.length <= 20 &&
    body.length <= 1000 &&
    (kind === 'video' ? !!video : images.length >= 1 && images.length <= 18);
  const changed = () => {
    setDirty(true);
    setReturned(false);
  };
  async function sendBack() {
    if(!hartaSource)return;
    setBusy('return');
    try {
      const tagsText=tags.split(/\s+/).filter(Boolean).map(t=>t.startsWith('#')?t:'#'+t).join(' ');
      const creative=hartaSource.creativeVersionId;
      const payload=creative ? {...hartaSource,action:'studio',id:creative,title,body:[body,tagsText].filter(Boolean).join('\n\n'),images,studioPlatform:platform,kind} : {source:hartaSource,title,body,tagsText,studioPlatform:platform,kind};
      const response=await fetch(creative?'/api/creative-lab':'/api/studio-return',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});
      const result=await response.json();if(!response.ok)throw new Error(result.error || '送回失败');
      setReturned(true);notify('已送回原作品，请核对并采用；尚未登记发布');
      if(window.parent!==window)parent.postMessage({type:'harta-studio-synced',customerId:hartaSource.customerId},location.origin);
    } catch(e){notify((e as Error).message,true);}finally{setBusy('');}
  }
  async function persist() {
    const d = await api<Draft>('/drafts', {
      id: saved?.id,
      noteId: source?.id || initial?.noteId || '',
      title,
      body,
      tags: tags.split(/[\s#]+/).filter(Boolean),
      images,
      visibility,
      accountId,
      platform,
      kind,
      video: kind === 'video' ? video : undefined,
      origin: source ? 'clone' : 'original',
      hartaSource: initial?.hartaSource || seed?.hartaSource,
      productionNotes: productionNotes || undefined,
      productionShots: productionShots || undefined,
    });
    setSaved(d);
    setDirty(false);
    await refresh();
    return d;
  }
  async function save() {
    setBusy('save');
    try {
      await persist();
      notify(`${kind === 'video' ? '视频' : '图文'}草稿已保存到内容工作室`);
    } catch (e) {
      notify((e as Error).message, true);
    } finally {
      setBusy('');
    }
  }
  async function upload(files: FileList | null) {
    if (!files) return;
    try {
      if (files.length + images.length > 18) throw new Error('最多可添加 18 张图片');
      const arr = await Promise.all(
        Array.from(files).map(
          (f) =>
            new Promise<string>((resolve, reject) => {
              if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type)) {
                reject(new Error('仅支持 PNG、JPG、WebP 图片'));
                return;
              }
              if (f.size > 5 * 1024 * 1024) {
                reject(new Error('每张图片不能超过 5 MB'));
                return;
              }
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result as string);
              reader.onerror = () => reject(new Error('图片读取失败'));
              reader.readAsDataURL(f);
            }),
        ),
      );
      if (images.concat(arr).reduce((s, v) => s + v.length, 0) > 25_000_000)
        throw new Error('图片总大小超过本地请求上限，请减少图片');
      setImages((v) => [...v, ...arr]);
      changed();
    } catch (e) {
      notify((e as Error).message, true);
    }
    if (file.current) file.current.value = '';
  }
  function move(i: number, direction: number) {
    setImages((v) => {
      const a = [...v];
      [a[i], a[i + direction]] = [a[i + direction], a[i]];
      return a;
    });
    changed();
  }
  const requestClose = () => {
    if (busy) return;
    if (dirty) setCloseRequested(true);
    else onClose();
  };
  const published = saved && !dirty && saved.status !== 'draft';
  return (
    <Modal
      title={initial ? '编辑草稿' : source ? '参考创作' : '新建内容'}
      onClose={requestClose}
      wide
    >
      <div className="editor-source">
        <span>{source ? '来源作品：' + source.title : '原创内容 · 图片与视频保存在本机'}</span>
        <SourceLink url={safeUrl(source?.url || '')} label="打开原作品" />
      </div>
      <div className="editor-original-options">
        <div>
          <label className="field-label" htmlFor="draft-platform">
            目标平台
          </label>
          <select
            id="draft-platform"
            value={platform}
            onChange={(e) => {
              const p = e.target.value as Platform;
              setPlatform(p);
              setAccountId(
                data.accounts.find(
                  (a) => (a.platform || 'xiaohongshu') === p && a.connectionType === 'browser',
                )?.id || '',
              );
              changed();
            }}
          >
            <option value="xiaohongshu">小红书</option>
            <option value="douyin">抖音</option>
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor="draft-kind">
            内容类型
          </label>
          <select
            id="draft-kind"
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as 'image' | 'video');
              changed();
            }}
          >
            <option value="image">图文</option>
            <option value="video">视频</option>
          </select>
        </div>
      </div>
      <div className="editor-layout">
        <section className="editor-assets">
          {kind === 'video' && (
            <div className="video-uploader">
              {video && <FootagePreview key={video} src={mediaUrl(video)} shots={productionShots} />}
              <button
                className="btn"
                disabled={!!busy}
                onClick={() => videoFile.current?.click()}
              >
                {busy === 'video' ? (
                  <Busy text="上传中" />
                ) : (
                  <>
                    <Upload size={15} />
                    选择本地视频
                  </>
                )}
              </button>
              <input
                ref={videoFile}
                type="file"
                accept="video/mp4,video/webm,video/quicktime"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  if (file.size > 500 * 1024 * 1024) {
                    notify('视频不能超过500MB', true);
                    return;
                  }
                  setBusy('video');
                  const form = new FormData();
                  form.append('file', file);
                  void fetch(apiUrl('/media/video'), { method: 'POST', body: form })
                    .then(async (r) => {
                      const d = await r.json();
                      if (!r.ok) throw new Error(d.error);
                      setVideo(d.url);
                      changed();
                      notify('视频已保存到本机');
                    })
                    .catch((e) => notify((e as Error).message, true))
                    .finally(() => setBusy(''));
                }}
              />
              <p>
                MP4 / WebM / MOV · 最大500MB
                <br />
                保存后可下载素材，由你在官方平台上传。
              </p>
            </div>
          )}
            <>
              <div className="editor-section-label">
                <h3>{kind === 'video' ? '视频封面与图片素材' : '图片素材'}</h3>
                <span>{images.length} / 18</span>
              </div>
              <p className="field-hint">{kind === 'video' ? '首张作为封面参考，下载后请在平台选择；不会自动设置视频封面。' : '首张作为封面，可调整顺序或加入自己的图片。'}</p>
              <div className="editor-image-grid">
                {images.map((url, i) => (
                  <div className="editor-image" key={url + '-' + i}>
                    <MediaImage url={url} alt={`素材 ${i + 1}`} />
                    <span className="image-index">
                      {i + 1}
                      {i === 0 ? ' · 封面' : ''}
                    </span>
                    <div className="image-controls">
                      <button
                        aria-label={`图片${i + 1}前移`}
                        disabled={i === 0}
                        onClick={() => move(i, -1)}
                      >
                        <ArrowLeft size={11} />
                      </button>
                      <button
                        aria-label={`图片${i + 1}后移`}
                        disabled={i === images.length - 1}
                        onClick={() => move(i, 1)}
                      >
                        <ArrowRight size={11} />
                      </button>
                      <button
                        aria-label={`删除图片${i + 1}`}
                        onClick={() => {
                          setImages((v) => v.filter((_, j) => i !== j));
                          changed();
                        }}
                      >
                        <X size={11} />
                      </button>
                    </div>
                  </div>
                ))}
                {images.length < 18 && (
                  <button className="upload-tile" onClick={() => file.current?.click()}>
                    <Plus size={22} />
                    <span>添加本地图片</span>
                  </button>
                )}
              </div>
              <input
                ref={file}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                hidden
                onChange={(e) => void upload(e.target.files)}
              />
              <p className="field-hint">PNG / JPG / WebP · 单张不超过 5 MB</p>
            </>
          <div className="editor-note">
            <ShieldCheck size={16} />
            <p>草稿保存在本机。请在发布前确认图片、文案和拟用账号（备注）。</p>
          </div>
          {preview && (
            <div className="publish-preview">
              <h4>作品预览</h4>
              <MediaGallery
                key={images.join('|') + kind}
                cover={images[0] || ''}
                images={images}
                title={title || '草稿预览'}
                video={kind === 'video' ? video : undefined}
              />
              <h3>{title || '填写一个标题'}</h3>
              <p>{body}</p>
              <div className="tag-list">
                {tags
                  .split(/\s+/)
                  .filter(Boolean)
                  .map((t, i) => (
                    <span key={i}>#{t}</span>
                  ))}
              </div>
            </div>
          )}
        </section>
        <section className="editor-fields">
          <div className="editor-section-label">
            <h3>内容编辑</h3>
            <button className="text-btn" onClick={() => setPreview((v) => !v)}>
              <Eye size={13} />
              {preview ? '收起预览' : '预览作品'}
            </button>
          </div>
          {productionNotes && <details className="panel" aria-label="制作说明"><summary>查看制作说明</summary><p className="muted">制作参考，不进入发布正文。</p><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{productionNotes}</pre></details>}
          <label className="field-label" htmlFor="draft-title">
            标题<span>{title.length} / 20</span>
          </label>
          <input
            id="draft-title"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              changed();
            }}
            maxLength={20}
            placeholder="为这篇作品起一个好标题"
          />
          <label className="field-label" htmlFor="draft-body">
            正文<span>{body.length} / 1000</span>
          </label>
          <textarea
            id="draft-body"
            rows={9}
            value={body}
            onChange={(e) => {
              setBody(e.target.value);
              changed();
            }}
            maxLength={1000}
            placeholder="写下你的独特表达…"
          />
          <label className="field-label" htmlFor="draft-tags">
            话题标签
          </label>
          <input
            id="draft-tags"
            value={tags}
            onChange={(e) => {
              setTags(e.target.value);
              changed();
            }}
            placeholder="多个话题用空格分隔"
          />
          <div className="field-row">
            <div>
              <label className="field-label" htmlFor="draft-visibility">
                可见范围
              </label>
              <select
                id="draft-visibility"
                value={visibility}
                onChange={(e) => {
                  setVisibility(e.target.value as Draft['visibility']);
                  changed();
                }}
              >
                <option value="public">公开可见</option>
                <option value="private">仅自己可见</option>
              </select>
            </div>
            <div>
              <label className="field-label" htmlFor="draft-account">
                拟用账号（备注）
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => setAccountDialog(true)}
                >
                  <Plus size={11} />
                  添加账号
                </button>
              </label>
              <select
                id="draft-account"
                value={accountId}
                onChange={(e) => {
                  setAccountId(e.target.value);
                  changed();
                }}
              >
                {data.accounts
                  .filter((a) => (a.platform || 'xiaohongshu') === platform)
                  .map((a) => (
                    <option value={a.id} key={a.id}>
                      {a.name}
                    </option>
                  ))}
              </select>
            </div>
          </div>
          <div className="publish-status">
            <ShieldCheck size={16} />
            <div>
              <b>保存素材，由你手动发布</b>
              <p>复制文案、下载素材后，到官方平台发布。</p>
            </div>
          </div>
        </section>
        <StudioStandards content={{title,body,tags:tags.split(/[\s#]+/).filter(Boolean),platform,kind}} disabled={!!busy} notify={notify}/>
      </div>
      <footer className="editor-footer">
        <span className="muted">
          {hartaSource?.creativeVersionId ? '获客配图需送回核对，采用后在 Harta 下载' : dirty ? '有未保存的修改' : saved ? '已保存到本机' : '完成后保存为草稿'}
        </span>
        <div>
          {hartaSource && <button type="button" className="btn" disabled={!!busy} onClick={()=>void sendBack()}>送回 Harta 核对</button>}
          {hartaSource && returned && <button type="button" className="btn" onClick={()=>parent.postMessage({type:'harta-studio-return',creativeSource:hartaSource.creativeVersionId?hartaSource:undefined,customerId:hartaSource.customerId,packId:hartaSource.packId},location.origin)}>返回原作品核对</button>}
          <button className="btn" onClick={requestClose} disabled={!!busy}>
            <ArrowLeft size={14} />
            返回作品列表
          </button>
          {saved && !hartaSource?.creativeVersionId && (
            <button
              type="button"
              className="icon-btn"
              title="保存并下载当前草稿包"
              disabled={!!busy || !valid}
              onClick={() => {
                setBusy('download');
                void persist()
                  .then((d) => downloadDraft(d.id))
                  .catch((e) => notify(e.message, true))
                  .finally(() => setBusy(''));
              }}
            >
              <Download size={16} />
            </button>
          )}
          <button className="btn" disabled={!!busy || !valid} onClick={() => void save()}>
            {busy === 'save' ? (
              <Busy text="保存中" />
            ) : (
              <>
                <Save size={14} />
                保存草稿
              </>
            )}
          </button>

        </div>
      </footer>
      {closeRequested && (
        <Modal
          title="保存后再离开？"
          sub="当前草稿有未保存的修改。"
          onClose={() => setCloseRequested(false)}
        >
          <div className="modal-body">
            <div className="modal-action-row">
              <button className="btn" onClick={() => setCloseRequested(false)}>
                继续编辑
              </button>
              <button className="btn" disabled={!!busy} onClick={onClose}>
                放弃本次修改
              </button>
              <button
                className="btn primary"
                disabled={!!busy || !valid}
                onClick={() => {
                  setBusy('save');
                  void persist()
                    .then(() => {
                      notify('草稿已保存');
                      onClose();
                    })
                    .catch((e) => notify(e.message, true))
                    .finally(() => setBusy(''));
                }}
              >
                保存并返回
              </button>
            </div>
          </div>
        </Modal>
      )}
      {accountDialog && (
        <AccountForm
          onClose={() => setAccountDialog(false)}
          onCreated={(a) => {
            setAccountId(a.id);
            changed();
          }}
        />
      )}
    </Modal>
  );
}
