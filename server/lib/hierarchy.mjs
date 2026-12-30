import { normName } from './util.mjs';

const TALLY_PRIMARIES = new Set([
  'capital account', 'loans (liability)', 'current liabilities', 'fixed assets',
  'investments', 'current assets', 'branch / divisions', 'misc. expenses (asset)',
  'suspense a/c', 'sales accounts', 'purchase accounts', 'direct expenses',
  'direct incomes', 'indirect expenses', 'indirect incomes', 'provisions',
]);
export const isTallyPrimary = (name) => TALLY_PRIMARIES.has(normName(name));

const compactKey = (key) => String(key || '').replace(/[^a-z0-9]/g, '');

export const NO_SALESMAN = '(No salesman)';
let linkedGroups = new Set();
export function setLinkedSalesmanGroups(names) {
  const next = new Set((names || []).map((n) => normName(n)).filter(Boolean));
  const changed = next.size !== linkedGroups.size || [...next].some((n) => !linkedGroups.has(n));
  linkedGroups = next;
  return changed;
}
export function getLinkedSalesmanGroups() { return [...linkedGroups]; }
export function ledgerSalesman(resolved, direct) {
  const root = resolved?.root || direct || '';
  if (normName(root) !== 'sundry debtors') return NO_SALESMAN;
  if (linkedGroups.size && resolved?.path) {
    const parts = String(resolved.path).split(' / ').map((p) => p.trim()).filter(Boolean);
    for (let i = parts.length - 1; i >= 2; i--) if (linkedGroups.has(normName(parts[i]))) return parts[i];
  }
  return resolved?.salesmen || direct || '(Ungrouped)';
}

export class GroupHierarchy {
  constructor(rows, { skipPrimaries = true } = {}) {
    this.parent = new Map();   
    this.display = new Map();  
    this.children = new Map(); 
    for (const r of rows) {
      const rawName = (r.name || '').trim();
      if (!rawName) continue;
      const key = normName(rawName);
      const rawPar = (r.parent || '').trim();
      if (!this.display.has(key)) this.display.set(key, rawName);
      this.parent.set(key, normName(rawPar));
    }
    this._compact = new Map();
    for (const key of this.parent.keys()) {
      const c = compactKey(key);
      if (c) this._compact.set(c, this._compact.has(c) && this._compact.get(c) !== key ? null : key);
    }
    for (const [key, parKey] of this.parent) {
      if (!parKey || parKey === 'primary' || this.parent.has(parKey)) continue;
      const alt = this._compact.get(compactKey(parKey));
      if (alt && alt !== key) this.parent.set(key, alt);
    }
    for (const [key, parKey] of this.parent) {
      if (parKey && this.parent.has(parKey)) {
        if (!this.children.has(parKey)) this.children.set(parKey, []);
        this.children.get(parKey).push(key);
      }
    }
    this.skipPrimaries = skipPrimaries;
    this._cache = new Map();
    this._descCache = new Map();
  }

  keyOf(name) {
    const key = normName(name);
    if (!key || this.parent.has(key)) return key;
    return this._compact?.get(compactKey(key)) || key;
  }

  hasGroup(name) { return this.parent.has(this.keyOf(name)); }

  chain(name) {
    let key = this.keyOf(name);
    const rawFallback = (name || '').trim();
    const out = [];
    const seen = new Set();
    let first = true;
    while (key && !seen.has(key)) {
      out.push(this.display.get(key) || (first ? rawFallback : key));
      seen.add(key);
      first = false;
      const parKey = this.parent.get(key);
      if (!parKey || parKey === 'primary' || !this.parent.has(parKey)) break;
      key = parKey;
    }
    return out; 
  }

  resolve(directName) {
    const key = normName(directName);
    if (!key) return { direct: '', parent: '', root: '', path: '', level: 0, salesmen: '' };
    if (this._cache.has(key)) return this._cache.get(key);
    const ch = this.chain(directName); 
    const directDisplay = ch[0] || (directName || '').trim();
    const parent = ch.length > 1 ? ch[1] : '';
    let salesmen = '';
    if (ch.length > 2) {
      let smIdx = ch.length - 1;
      if (this.skipPrimaries && TALLY_PRIMARIES.has(normName(ch[smIdx]))) {
        smIdx = ch.length - 2; 
      }
      if (smIdx > 0) {
        salesmen = ch[smIdx - 1]; 
      }
    }
    let rootIdx = ch.length - 1;
    if (this.skipPrimaries && ch.length >= 2 && TALLY_PRIMARIES.has(normName(ch[rootIdx]))) {
      rootIdx = ch.length - 2;
    }
    const root = ch[rootIdx] || directDisplay;
    const pathArr = ch.slice(0, rootIdx + 1).reverse(); 
    const res = {
      direct: directDisplay,
      parent,
      root,
      salesmen,
      path: pathArr.join(' / '),
      level: pathArr.length, 
    };
    this._cache.set(key, res);
    return res;
  }

  childrenCount(name) { return (this.children.get(normName(name)) || []).length; }

  childGroups(name) {
    return (this.children.get(normName(name)) || []).map((key) => ({ key, display: this.display.get(key) || key }));
  }

  descendantGroupKeys(name) {
    const k = normName(name);
    const out = [];
    const stack = [...(this.children.get(k) || [])];
    const seen = new Set();
    while (stack.length) {
      const cur = stack.pop();
      if (seen.has(cur)) continue;
      seen.add(cur);
      out.push(cur);
      for (const ch of this.children.get(cur) || []) stack.push(ch);
    }
    return out;
  }

  descendantCount(name) {
    const k = normName(name);
    if (this._descCache.has(k)) return this._descCache.get(k);
    let total = 0;
    const stack = [...(this.children.get(k) || [])];
    const seen = new Set();
    while (stack.length) {
      const cur = stack.pop();
      if (seen.has(cur)) continue;
      seen.add(cur);
      total++;
      for (const ch of this.children.get(cur) || []) stack.push(ch);
    }
    this._descCache.set(k, total);
    return total;
  }

  asDimension() {
    const out = [];
    for (const key of this.parent.keys()) {
      const name = this.display.get(key) || key;
      const r = this.resolve(name);
      out.push({
        name, parentName: r.parent, rootName: r.root, path: r.path, level: r.level,
        childrenCount: this.childrenCount(name), descendantCount: this.descendantCount(name),
      });
    }
    return out;
  }

  diagnostics(sampleLeaves = []) {
    const allKeys = [...this.parent.keys()];
    let withParent = 0, unresolved = 0, maxDepth = 0;
    const roots = new Set();
    for (const key of allKeys) {
      const parKey = this.parent.get(key);
      const hasRealParent = parKey && parKey !== 'primary';
      if (hasRealParent) withParent++;
      if (hasRealParent && !this.parent.has(parKey)) unresolved++;
      const name = this.display.get(key) || key;
      const ch = this.chain(name);
      maxDepth = Math.max(maxDepth, ch.length);
      roots.add(this.resolve(name).root);
    }
    const sampleNames = sampleLeaves.length ? sampleLeaves : allKeys.map((k) => this.display.get(k) || k).slice(0, 6);
    const samplePaths = sampleNames.map((n) => this.resolve(n).path).filter(Boolean).slice(0, 6);
    return {
      totalGroups: allKeys.length,
      groupsWithParent: withParent,
      rootGroups: roots.size,
      maxDepth,
      unresolvedParents: unresolved,
      samplePaths,
    };
  }
}
