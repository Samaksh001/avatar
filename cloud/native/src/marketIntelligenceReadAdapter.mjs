import * as Market from '../../../server/lib/marketIntelligence.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { withScopedWarehouse } from '../../../server/lib/warehouseRuntime.mjs';
const PATHS = new Set(['overview','market-performance','product-performance','category-performance','strong-markets','weak-markets','market-gap','market-opportunity','market-risk','range-keeper-presence','diagnostics','drilldown','resolved-retailers']);
export function isMarketIntelligenceReadPath(pathname) { return pathname.startsWith('/api/market-intelligence/') && PATHS.has(pathname.slice('/api/market-intelligence/'.length)); }
const range = (url) => { const from=url.searchParams.get('from'); const to=url.searchParams.get('to'); return (!from&&!to)?null:{from:from||'00000000',to:to||'99999999'}; };
const rootStockGroup = (url) => { const value=url.searchParams.get('rootStockGroup'); return value === '' || value === 'all' ? null : (value || 'Avatar'); };
const value = (url, name) => url.searchParams.get(name) || undefined;
export const isMarketIntelligenceOverridesReadPath = (pathname) => pathname === '/api/market-intelligence/overrides';
export const isMarketIntelligenceOverridesWritePath = (pathname) => pathname === '/api/market-intelligence/overrides' || pathname === '/api/market-intelligence/overrides/delete';
export function queryMarketIntelligenceOverridesRead({ database, url }) {
  if (!isMarketIntelligenceOverridesReadPath(url.pathname)) return undefined;
  return withScopedMetaDb(database, () => Market.miListOverrides(url.searchParams.get('firm') || '__combined__'));
}
export function queryMarketIntelligenceOverridesWrite({ database, pathname, body }) {
  if (!isMarketIntelligenceOverridesWritePath(pathname)) return undefined;
  return withScopedMetaDb(database, () => pathname.endsWith('/delete') ? Market.miDeleteOverride(body?.firm, body?.ledgerName) : Market.miSetOverride(body));
}
export function queryMarketIntelligenceRead({ database, warehouse, url }) {
  if (!isMarketIntelligenceReadPath(url.pathname)) return undefined;
  const firm=String(url.searchParams.get('firm')||'').trim(); if(!firm || firm==='__combined__') throw new Error('A single firm is required.');
  const options={range:range(url),rootStockGroup:rootStockGroup(url)}; const key=url.pathname.slice('/api/market-intelligence/'.length);
  return withScopedWarehouse(warehouse,()=>withScopedMetaDb(database,()=>{
    if(key==='overview') return Market.getMarketOverview([warehouse],options);
    if(key==='market-performance') return Market.getMarketPerformance([warehouse],{...options,marketLevel:url.searchParams.get('marketLevel')||'marketLabel'});
    if(key==='product-performance') return Market.getProductMarketPerformance([warehouse],{...options,product:value(url,'product'),status:value(url,'status'),market:value(url,'market')});
    if(key==='category-performance') return Market.getCategoryMarketPerformance([warehouse],{...options,level:url.searchParams.get('level')||'direct',market:value(url,'market')});
    if(key==='strong-markets') return Market.getStrongMarkets([warehouse],options);
    if(key==='weak-markets') return Market.getWeakMarkets([warehouse],options);
    if(key==='market-gap') return Market.getMarketGapReport([warehouse],{...options,scope:url.searchParams.get('scope')||'category',value:value(url,'value')});
    if(key==='market-opportunity') return Market.getMarketOpportunityReport([warehouse],options);
    if(key==='market-risk') return Market.getMarketRiskReport([warehouse],options);
    if(key==='range-keeper-presence') return Market.getRangeKeeperMarketPresence([warehouse],options);
    if(key==='diagnostics') return Market.getMarketDiagnostics([warehouse],options);
    if(key==='drilldown') return Market.getMarketDrilldown([warehouse],{...options,level:value(url,'level'),market:value(url,'market'),retailer:value(url,'retailer')});
    return Market.getResolvedRetailers([warehouse],{search:url.searchParams.get('search')||''});
  }));
}