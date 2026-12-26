import {useState} from 'react';
import type {Platform, Snapshot} from '../../shared/types';
import {customerId} from '../api';
import {useWorkspace} from '../context';
import {Modal} from './ui';
import {XhsDataSettings} from './XhsDataSettings';
import {DouyinDataSettings} from './DouyinDataSettings';
import {platformNames, PlatformConnections} from './PlatformConnections';

export function sourceIssue(data:Snapshot, platform:Platform, comments=false, links=false) {
  if (!links && data.settings.mode!=='live') return '';
  const source=data.sources?.[platform];
  if (!source) return '';
  const {provider,status}=source;
  if (status==='unsupported' && comments) return 'RedFox 暂不支持读取评论';
  if (status==='missing') return provider==='http'?'尚未设置服务地址':
    (provider==='redfox'?'RedFox':'TikHub')+' 未配置 API Key';
  if (provider==='browser' && ((status==='disconnected' && source.loginRequired) || ['awaiting_login','challenge','error'].includes(status))) return '请完成平台登录或验证';
  return '';
}

export function SearchSource({platform, issue}:{platform:Platform; issue:string}) {
  const {embedded,refresh,data,navigate}=useWorkspace();
  const [open,setOpen]=useState(false);
  const provider=data.sources?.[platform]?.provider;
  function close(){setOpen(false);void refresh();}
  if (!issue && !open) return null;
  return <div className="source-recovery">
    {issue && <>
      <span role="status">{platformNames[platform]} · {issue}</span>
      <button className={embedded?'btn':'btn primary'} type="button" onClick={()=>setOpen(true)}>配置数据源</button>
      {embedded && <button className="btn primary" type="button" onClick={()=>
        parent.postMessage({type:'harta-acquisition-native',view:'import',customerId},location.origin)
      }>导入已有需求</button>}
    </>}
    {open && <Modal title={platformNames[platform]+'连接设置'} onClose={close}>
      {provider==='browser' && <PlatformConnections/>}
      {platform==='xiaohongshu'?<XhsDataSettings/>:<DouyinDataSettings/>}
      {provider==='http' && <button className="btn" onClick={()=>navigate('settings')}>高级连接设置</button>}
      <button className="btn" onClick={close}>返回并检查连接</button>
    </Modal>}
  </div>;
}
