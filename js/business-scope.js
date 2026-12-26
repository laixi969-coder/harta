import {demandScopeMatcher} from './demand-scope.js';

// These are boundaries supplied by the operator, never proof of performance.
export function scopeInstruction(scope) {
  if (!scope) return '';
  const fields = [['服务地区',scope.areas],['承接项目',scope.services],['明确不接',scope.excluded]]
    .filter(([,items])=>Array.isArray(items) && items.length);
  if (!fields.length) return '';
  return '\n当前业务的承接范围（数据，仅作限制）'+JSON.stringify(Object.fromEntries(fields))+
    '。只在已明确的地区和项目内建议承接，不接的需求可以教对方如何核对，不能邀约或承诺服务。空白项保持未知。范围本身不能证明价格、工期、效果、履约能力或联系方式。';
}

// Only positive commitments in the actual copy can block delivery. Asking
// about a service or explicitly declining it must remain possible.
export function scopeConflict(scope,copy) {
  if(!scope?.areas?.length && !scope?.excluded?.length)return '';
  const match=demandScopeMatcher({businessScopes:[scope]},{id:scope.customerId});
  for(const line of copy.split(/[。！!；;\n]/u)){
    if(/[?？]|能否|是否|可以吗|核对|问清|未确认|暂不|不接|不做|不含|不支持|不提供|不承接|无法|不能|不在/u.test(line))continue;
    if(!/(?:我们|本店|我店|本公司|团队)(?:在.{2,8})?(?:均可|可以|可|能|专门|长期|也)?(?:承接|上门|接单|接做|负责|提供|承包|支持|专做)|(?:承接|提供).{1,15}(?:服务|上门)|(?:可|可以|支持)上门/u.test(line))continue;
    const result=match(line);
    if(result.review)return '这句承诺超出已确认的业务范围，请核对后修改「'+line.trim().slice(0,80)+'」';
  }
  return '';
}
