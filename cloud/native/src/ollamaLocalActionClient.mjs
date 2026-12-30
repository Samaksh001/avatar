import { runLocalActionAndAwait, resolveTargetDevice } from './localActionSyncBridge.mjs';

export function makeOllamaLocalActionClient(env, { companyId, actor }) {
  return {
    async isAvailable() {
      try { return !!(await resolveTargetDevice(env, companyId)); } catch { return false; }
    },
    async generateText(prompt, { timeoutMs } = {}) {
      try {
        const outcome = await runLocalActionAndAwait(env, {
          companyId, actor, type: 'OLLAMA_REQUEST',
          payload: { requestId: crypto.randomUUID(), prompt: String(prompt || '').slice(0, 8000) },
          idempotencyKey: `ollama-${companyId}-${crypto.randomUUID()}`,
          timeoutMs: Math.min(Number(timeoutMs) || 20000, 24000),
        });
        if (!outcome.completed || outcome.job.status !== 'succeeded') return null;
        const text = outcome.job.result?.text;
        return typeof text === 'string' && text ? text : null;
      } catch { return null; }
    },
  };
}
