export function ruleFor(rules, name) {
  for (const r of Array.isArray(rules) ? rules : []) {
    if (!r?.re) return r || null;
    try { if (new RegExp(r.re, 'i').test(String(name || ''))) return r; } catch {  }
  }
  return null;
}

const all = (text, re) => [...text.matchAll(re)].flatMap((m) => m[1].split('/'));
const clash = (has, says) => !!(says?.length && has.length && !has.some((x) => says.includes(x)));
const list = (xs, unit) => { const each = xs.map((x, i) => (unit[0] === ' ' && i < xs.length - 1 ? x : x + unit)); return each.length < 2 ? each[0] : `${each.slice(0, -1).join(', ')} and ${each[each.length - 1]}`; };

const COLOURED = /\b(blue|ice ?blue|green|pink|red|amber|yellow|purple|orange|rgb)\b/i;
const THREE = /\b(3 ?in ?(1|one)|tri ?colou?r)\b/i;

export function mediaDiffers(says, name) {
  const n = String(name || '');
  if (!says) return {};
  let w = all(n, /(?<![\d.+*])(\d+(?:\.\d+)?(?:\+\d+)?(?:w?\/\d+)?) ?w(?:att)?s?\b/gi).map((x) => x.replace(/w$/i, ''));
  let way = all(n, /(\d+(?:\/\d+)?) ?way\b/gi);
  if (says.way) { way = [...way, ...w]; w = []; }
  const size = says.range && w.length && !w.some((x) => Number(x) >= says.range[0] && Number(x) <= says.range[1]) ? `${says.range[0]}W to ${says.range[1]}W`
    : !says.range && clash(w, says.w) ? list(says.w, 'W')
    : clash(all(n, /(\d+(?:\.\d+)?) ?l(?:tr|it|iter|itre)?s?\b/gi), says.l) ? list(says.l, ' litre')
    : clash(way, says.way) ? list(says.way, ' way')
    : clash(all(n, /(\d+(?:\.\d+)?) ?a(?:mp)?s?\b/gi), says.a) ? list(says.a, 'A') : '';
  const k = [
    ...(/\b(3k|3000k?|ww|w\/w)\b/i.test(n) ? ['3000'] : []),
    ...(/\b(4k|4000k?|nw)\b/i.test(n) ? ['4000'] : []),
    ...(/\b(6k|6000k?|6500k?|cw)\b/i.test(n) ? ['6500'] : []),
  ];
  const light = clash(k, says.k) ? list(says.k, 'K')
    : !says.k?.length || k.length ? ''
    : COLOURED.test(n) ? 'white'
    : THREE.test(n) && says.k.length < 3 ? list(says.k, 'K') : '';
  return { ...(size ? { size } : {}), ...(light ? { light } : {}) };
}

export function pickMedia(l, code, name) {
  if (!l) return null;
  const has = (p) => !!(p && (p.look || p.detail || p.model));
  const near = l.similar?.[code];
  const rule = ruleFor(l.items?.[code], name);
  const id = (rule ? rule.p : l.codes[code]) || '';
  const own = l.products[id];
  const differs = mediaDiffers(own?.says, name);
  const photos = own?.photos?.length ? { photos: own.photos, mayDiffer: !!(differs.size || differs.light || rule?.m === '3d') } : {};
  if (has(own) && !(near && !near.length && differs.size)) return { ...filmsOf(own), ...photos, ...differs, ...webOf(own, id) };
  const like = ruleFor(near, name);
  const other = like && l.products[like.p];
  if (has(other)) return { ...filmsOf(other), ...photos, ...mediaDiffers(other.says, name), ...(like.s ? { size: like.s } : {}), ...webOf(other, like.p) };
  return photos.photos ? { ...photos, ...webOf(own, id) } : null;
}
const webOf = (p, id) => (p.web ? { web: `https://www.example.com/look/${id}/`, webHas: p.webHas || [] } : {});
const filmsOf = ({ look, detail, model }) => ({ ...(look ? { look } : {}), ...(detail ? { detail } : {}), ...(model ? { model } : {}) });
