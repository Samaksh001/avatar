// Types for visitRunning.mjs (read by the phone and the PC).
export const RUNNING_AFTER_START_MS: number;
export function visitRunning(v: { endedAt?: string | null; visitDate?: string | null; startedAt?: string | null }, now?: number): boolean;
export function endedOnLaterDay(startedAt: string | null | undefined, endedAt: string | null | undefined): boolean;
