// Types for serviceCounts.mjs, which the PC pages and the service app run too.
export type ComplaintStage = 'notSent' | 'atCentre' | 'toClose' | 'closed' | 'stopped';
export const COMPLAINT_STAGE: Record<string, ComplaintStage>;
export function stageOf(status?: string | null): ComplaintStage;
export function lateDays(): number;
export function lateWords(): string;
export function isLateComplaint(status: string | null | undefined, loggedAt: string | number | null | undefined, nowMs?: number): boolean;
export const OPEN_REPLACEMENT_WORDS: string;
export function finishedReplacements(cases: { id?: any; status?: any }[], parcels: { replacement_id?: any; status?: any }[]): Set<number>;
