import fs from 'node:fs';
import path from 'node:path';

export function createBooksWarm({ file = null, now = () => Date.now() } = {}) {
  let state = { loading: false, startedAt: null, total: 0, done: 0, finishedAt: null };
  const lastMs = () => { try { const v = JSON.parse(fs.readFileSync(file, 'utf8')); return Number(v?.lastMs) > 0 ? Number(v.lastMs) : null; } catch { return null; } };
  let last = file ? lastMs() : null;
  return {
    start(total) { state = { loading: total > 0, startedAt: now(), total, done: 0, finishedAt: total > 0 ? null : now() }; },
    oneDone() { if (state.loading) state.done = Math.min(state.total, state.done + 1); },
    finish() {
      if (!state.startedAt) return;
      const took = now() - state.startedAt;
      state = { ...state, loading: false, done: state.total, finishedAt: now() };
      if (state.total > 0) {
        last = took;
        if (file) { try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify({ lastMs: took, at: new Date(now()).toISOString() })); } catch {  } }
      }
    },
    status() {
      if (!state.loading) return { loading: false, ready: state.done, total: state.total, minutesLeft: 0, words: '' };
      const elapsed = now() - state.startedAt;
      const minutesLeft = last ? Math.max(1, Math.ceil((last - elapsed) / 60_000)) : null;
      const words = `The books are loading after a restart (${state.done} of ${state.total} companies ready). ${minutesLeft ? `Ready in about ${minutesLeft} min.` : 'Ready in a few minutes.'} You can sign in now; figures show when they are ready.`;
      return { loading: true, ready: state.done, total: state.total, minutesLeft, words };
    },
  };
}
