import { bundleFetch, currentTag, dropCopies, keepDownloaded, partsFor, savedKey, stillRight } from './apiCache';

export interface Part { path: string; g: string }
export type PartResult = { status: 200; body: string } | { status: 'same' } | { status: number };
export type BundleEnd = 'done' | 'more' | 'off' | 'signedOut' | 'stopped';

const SAVE_COUNT = 24;
const SAVE_CHARS = 1_500_000;
const QUIET_MS = 90_000; 

export async function downloadBundle({ token, parts, onPart, keepGoing = () => true }: {
  token: string; parts: Part[]; onPart?: (part: Part, result: PartResult) => void; keepGoing?: () => boolean;
}): Promise<{ end: BundleEnd; done: number; bytes: number }> {
  if (!parts.length) return { end: 'done', done: 0, bytes: 0 };
  const tag = await currentTag();
  const have = new Map((await partsFor('staff')).filter((p) => p.tk === tag).map((p) => [p.key, p.h]));
  const abort = new AbortController();
  let quiet = window.setTimeout(() => abort.abort(), QUIET_MS);
  let done = 0; let bytes = 0;
  let end: BundleEnd = 'stopped';
  try {
    const res = await bundleFetch('/api/offline/bundle', {
      method: 'POST', signal: abort.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ parts: parts.map((p) => [p.path, have.get(savedKey(p.path)) || '']) }),
    });
    if (res.status === 401) return { end: 'signedOut', done, bytes };
    if (res.status === 403 || res.status === 404) return { end: 'off', done, bytes };
    if (res.status === 503) return { end: (await res.json().catch(() => null))?.off ? 'off' : 'stopped', done, bytes };
    if (!res.ok || !res.body) return { end: 'stopped', done, bytes };

    let changed: { part: Part; body: string }[] = []; let same: Part[] = []; let gone: Part[] = []; let size = 0;
    const flush = async () => {
      const [c, s, g] = [changed, same, gone]; changed = []; same = []; gone = []; size = 0;
      if (c.length) await keepDownloaded(c.map((x) => ({ path: x.part.path, body: x.body, g: x.part.g })), token);
      if (s.length) await stillRight(s);
      if (g.length) await dropCopies(g.map((p) => savedKey(p.path)));
      for (const x of c) onPart?.(x.part, { status: 200, body: x.body });
      for (const p of s) onPart?.(p, { status: 'same' });
      done += c.length + s.length;
    };
    let waiting: Part | null = null; 
    let last: BundleEnd | null = null;
    const line = async (text: string) => {
      if (waiting) { changed.push({ part: waiting, body: text }); size += text.length; waiting = null; }
      else if (text) {
        const head = JSON.parse(text) as { i?: number; s?: number; same?: 1; end?: 1; more?: 1; stop?: number };
        if (head.end) last = 'done';
        else if (head.more) last = 'more';
        else if (head.stop) last = 'signedOut';
        else {
          const part = parts[head.i as number];
          if (head.same) same.push(part);
          else if (head.s === 200) waiting = part;
          else {
            if (head.s === 403 || head.s === 404) gone.push(part);
            onPart?.(part, { status: head.s as number });
          }
        }
      }
      if (changed.length + same.length >= SAVE_COUNT || size > SAVE_CHARS) await flush();
    };
    const reader = res.body.getReader();
    const text = new TextDecoder();
    let open: string[] = [];
    for (;;) {
      const { value, done: over } = await reader.read();
      if (over) break;
      window.clearTimeout(quiet); quiet = window.setTimeout(() => abort.abort(), QUIET_MS);
      bytes += value.length;
      const pieces = text.decode(value, { stream: true }).split('\n');
      for (let i = 0; i < pieces.length; i += 1) {
        open.push(pieces[i]);
        if (i < pieces.length - 1) { const whole = open.join(''); open = []; await line(whole); }
      }
      if (!keepGoing()) { abort.abort(); break; }
    }
    await flush();
    end = last || 'stopped';
  } catch { end = 'stopped'; } finally { window.clearTimeout(quiet); }
  return { end, done, bytes };
}
