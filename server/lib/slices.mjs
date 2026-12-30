import { runLabelled } from './heldLog.mjs';

export const TURN_MS = 40;
export const letOthersIn = () => new Promise((resolve) => { setImmediate(resolve); });

export async function inTurns(label, steps, { turnMs = TURN_MS } = {}) {
  for (;;) {
    const r = runLabelled(label, () => {
      const until = Date.now() + turnMs;
      let step;
      do { step = steps.next(); } while (!step.done && Date.now() < until);
      return step;
    });
    if (r.done) return r.value;
    await letOthersIn();
  }
}
