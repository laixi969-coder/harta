import {xhsSettings} from './xhs-data.ts';
import {douyinSettings} from './douyin-data.ts';
import {configGet} from './store.ts';
import {connection} from './platforms/browser.ts';

// Report only the selected source. A key for a different provider cannot
// satisfy this request. An existing browser profile can reopen on demand.
type ApiProvider='redfox'|'tikhub';
function apiSource(provider:ApiProvider, keys:Record<ApiProvider,boolean>, comments=true) {
  return {provider,status:!keys[provider]?'missing':comments?'configured':'unsupported'};
}
export function collectionSources() {
  const xhs=xhsSettings(), dy=douyinSettings();
  const douyin=dy.provider==='browser'
    ? {provider:dy.provider,status:connection('douyin').status}
    : dy.provider==='http'
      ? {provider:dy.provider,status:configGet('providerUrl')?'configured':'missing'}
      : apiSource(dy.provider,dy.hasKeys,dy.commentsSupported);
  return {xiaohongshu:apiSource(xhs.provider,xhs.hasKeys),douyin};
}
