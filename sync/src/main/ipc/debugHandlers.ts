import { ipcMain } from "electron";
import { z } from "zod";
import { runTallyDebug } from "../debug/tallyDebug";
import type { AppLogger } from "../logs/logger";
import { runWorkerTask } from "../workers/runWorker";

const debugInputSchema = z.object({
  ip: z.string().trim().min(1).default("localhost"),
  port: z.coerce.number().int().positive().default(9000),
  companyName: z.string().trim().min(1),
  fromDate: z.string().optional(),
  toDate: z.string().optional(),
  batchSize: z.coerce.number().int().min(1).max(5000).default(2000)
});

export function registerDebugHandlers(logger: AppLogger): void {
  ipcMain.handle("debug:tally", async (_event, input: unknown) => {
    const params = debugInputSchema.parse(input);
    logger.info(`Running Tally debug capture for ${params.companyName}`);
    return runWorkerTask("tally-debug", params);
  });
}
