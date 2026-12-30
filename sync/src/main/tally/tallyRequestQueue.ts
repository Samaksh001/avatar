import { diag } from "./tallyDiagnostic";
import { whenNoOrderWaits } from "./tallyTurn";

let queue = Promise.resolve();
let lastFinishedAt = 0;
let queueDepth = 0;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Tests against a fake Tally shorten the gap between requests; nothing else
// sets the override.
function gapBetweenRequestsMs(requested: number): number {
  const override = Number(process.env.AVATAR_SYNC_TALLY_QUEUE_GAP_MS);
  return Number.isFinite(override) && override >= 0 ? override : requested;
}

export function enqueueTallyRequest<T>(task: () => Promise<T>, requestedDelayMs = 1500): Promise<T> {
  const delayMs = gapBetweenRequestsMs(requestedDelayMs);
  queueDepth += 1;
  diag("queue:enqueued", `depth=${queueDepth}`);
  const queued = queue.then(async () => {
    diag("queue:acquired");
    const elapsed = Date.now() - lastFinishedAt;
    if (elapsed < delayMs) {
      diag("queue:pre-delay-wait", `ms=${delayMs - elapsed}`);
      await wait(delayMs - elapsed);
      diag("queue:pre-delay-wait-done");
    }
    try {
      diag("queue:task-start");
      const result = await whenNoOrderWaits(task);
      diag("queue:task-resolved");
      return result;
    } catch (error) {
      diag("queue:task-rejected", String(error instanceof Error ? error.message : error));
      throw error;
    } finally {
      lastFinishedAt = Date.now();
      queueDepth -= 1;
      diag("queue:released", `depth=${queueDepth}`);
    }
  });
  queue = queued.then(
    () => undefined,
    () => undefined
  );
  return queued;
}
