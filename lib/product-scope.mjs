import crypto from 'node:crypto';
export const scopeHash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const currentPrice = row => {
  const priceExpired=Boolean(row.priceExpiresAt&&!(Date.parse(row.priceExpiresAt)>Date.now()));
  // Never extract a number from restricted terms. Keep the original record for the business owner.
  const restricted=/仅供内部|内部(?:价|底价|参考价|成本|使用|报价)|不(?:得|可)(?:公开|外传|外发|对外)|禁止外传|不对外|待审批|待确认|尚未确认|未获批/;
  const unavailable=priceExpired||restricted.test(row.priceTerms)||restricted.test(row.source);
  return {priceTerms:unavailable?'':row.priceTerms||'',priceExpiresAt:row.priceExpiresAt||'',priceExpired};
};
export function productScope(space, customerId, input = {}) {
  const a = space.acquisition || {};
  const ids = (value, label, max) => {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.length > max || value.some(id => typeof id !== 'string' || !id || id.length > 100)) throw new Error(`${label}无效`);
    return [...new Set(value)];
  };
  const productIds = ids(input.productIds, '产品范围', 12), skuIds = ids(input.skuIds, '规格范围', 30);
  const products = productIds.map(id => {
    const p = (a.products || []).find(p => p.id === id && p.customerId === customerId);
    if (!p) throw new Error('产品不属于当前业务');
    if (p.status === 'archived') throw new Error('产品已停止推广，请重新选择');
    return { id:p.id, name:p.name, facts:p.facts, ...currentPrice(p), hasVariants:(a.skus||[]).some(s=>s.customerId===customerId&&s.productId===p.id&&s.status==='active'), source:p.source, revision:p.revision };
  });
  const skus = skuIds.map(id => {
    const s = (a.skus || []).find(s => s.id === id && s.customerId === customerId && productIds.includes(s.productId));
    if (!s) throw new Error('规格必须属于本次选择的产品');
    if (s.status === 'archived') throw new Error('规格已停止推广');
    return { id:s.id, productId:s.productId, name:s.name, attributes:s.attributes, facts:s.facts, ...currentPrice(s), source:s.source, revision:s.revision };
  });
  const snapshot = { productIds, skuIds, products, skus };
  return { ...snapshot, hash:scopeHash(snapshot), text:products.length ? `本次只讨论以下产品，其他产品信息不得混用。有规格的产品未选择规格时不得使用任一规格的价格或参数；无规格的产品可使用自身已确认价格条件。未知保持未知。\n${JSON.stringify({products,skus})}` : '' };
}
export function isScopeCurrent(space, customerId, snapshot) {
  if (!snapshot) return true;
  try { return productScope(space, customerId, snapshot).hash === snapshot.hash; } catch { return false; }
}
