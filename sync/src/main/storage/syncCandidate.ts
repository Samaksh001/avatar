// A fresh full sync's candidate database, and the record of what it is.
//
// WHY THIS EXISTS
//
// Every candidate now has a manifest beside it saying exactly where it is:
//
//   fetching -> fetched -> validating -> validated -> promoting -> promoted
//
// plus promotion_failed (validated, handover failed: keep it and retry) and
// discarded. The manifest is written atomically on every transition, so a
// crash at any moment leaves enough on disk to know what is reusable:
//
//   fetching, fetched, validating   resume: the sync continues INTO this
//                                   database instead of starting again; the
//                                   voucher fetch skips everything already
//                                   saved, and validation runs in full after
//                                   (see syncWorker.ts)
//   validated, promotion_failed     hand over again; Tally is not needed
//   promoting                       decided at recovery from the live
//                                   mirror's generation marker: either the
//                                   handover committed, or it did not
//
// A validated candidate is never deleted because something failed. Only a
// person discards one, or a promotion that has been verified removes it.
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ensureCompanyStorage } from "./companyStorage";

export type CandidateState =
  | "fetching"
  | "fetched"
  | "validating"
  | "validated"
  | "promoting"
  | "promoted"
  | "promotion_failed"
  | "discarded";

export type CandidateManifest = {
  version: 1;
  candidateId: string;
  companyName: string;
  dbFile: string;
  fromDate: string;
  toDate: string;
  state: CandidateState;
  createdAt: string;
  updatedAt: string;
  ownerPid: number;
  history: Array<{ at: string; state: CandidateState; note?: string }>;
  validatedCounts?: Record<string, number>;
  // SQLite's quick_check, run once when the candidate validated -- while its
  // pages were still in the OS cache -- and tied to the file's size and mtime.
  // Reading a 7.4 GB candidate cold on this machine's disk took 640 s; the same
  // check warm took 184 s. A handover, or a retry of one, skips it only while
  // the file is provably the one that was checked.
  integrity?: { checkedAt: string; sizeBytes: number; mtimeMs: number; result: "ok" };
  validation?: { valid: boolean; blockingWarnings: string[]; advisories: string[] };
  promotion?: { attempts: Array<{ at: string; ok: boolean; durationMs: number; error?: string }> };
  lastError?: string;
};

const MANIFEST_PREFIX = ".candidate-";

// What may follow what. Anything else is a bug, and is refused loudly rather
// than written.
const ALLOWED: Record<CandidateState, CandidateState[]> = {
  fetching: ["fetched", "discarded"],
  fetched: ["validating", "fetching", "discarded"],
  validating: ["validated", "fetched", "fetching", "discarded"],
  validated: ["promoting", "discarded"],
  promoting: ["promoted", "promotion_failed"],
  promotion_failed: ["promoting", "discarded"],
  promoted: [],
  discarded: []
};

// States whose database is worth keeping. Everything the app does to clean up
// after itself must leave these alone.
export const REUSABLE_STATES: CandidateState[] = ["fetching", "fetched", "validating", "validated", "promoting", "promotion_failed"];

// States whose database has passed validation. Discarding one needs a person.
export const VALIDATED_STATES: CandidateState[] = ["validated", "promoting", "promotion_failed"];

export function candidateDbPath(manifest: CandidateManifest): string {
  return path.join(ensureCompanyStorage(manifest.companyName).companyDir, manifest.dbFile);
}

export function candidateManifestPath(manifest: Pick<CandidateManifest, "companyName" | "candidateId">): string {
  return path.join(ensureCompanyStorage(manifest.companyName).companyDir, `${MANIFEST_PREFIX}${manifest.candidateId}.json`);
}

function writeManifest(manifest: CandidateManifest): void {
  const target = candidateManifestPath(manifest);
  const temp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(manifest, null, 2), "utf8");
  fs.renameSync(temp, target);
}

export function createCandidate(companyName: string, fromDate: string, toDate: string): CandidateManifest {
  const candidateId = randomUUID();
  const now = new Date().toISOString();
  const manifest: CandidateManifest = {
    version: 1,
    candidateId,
    companyName,
    dbFile: `${MANIFEST_PREFIX}${candidateId}.db`,
    fromDate,
    toDate,
    state: "fetching",
    createdAt: now,
    updatedAt: now,
    ownerPid: process.pid,
    history: [{ at: now, state: "fetching", note: "created" }]
  };
  writeManifest(manifest);
  return manifest;
}

export function readCandidate(companyName: string, candidateId: string): CandidateManifest | null {
  try {
    const manifest = JSON.parse(fs.readFileSync(candidateManifestPath({ companyName, candidateId }), "utf8")) as CandidateManifest;
    return manifest.version === 1 ? manifest : null;
  } catch {
    return null;
  }
}

export function listCandidates(companyName: string): CandidateManifest[] {
  const dir = ensureCompanyStorage(companyName).companyDir;
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir).filter((name) => name.startsWith(MANIFEST_PREFIX) && name.endsWith(".json"));
  } catch {
    return [];
  }
  return names
    .map((name) => readCandidate(companyName, name.slice(MANIFEST_PREFIX.length, -".json".length)))
    .filter((manifest): manifest is CandidateManifest => Boolean(manifest))
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}

// The candidate a full sync of this company and range should continue with,
// if there is one: the newest reusable candidate for exactly this range whose
// database is still on disk.
export function findReusableCandidate(companyName: string, fromDate: string, toDate: string): CandidateManifest | null {
  return listCandidates(companyName).find((manifest) =>
    REUSABLE_STATES.includes(manifest.state) &&
    manifest.fromDate === fromDate &&
    manifest.toDate === toDate &&
    fs.existsSync(candidateDbPath(manifest))
  ) || null;
}

export function transitionCandidate(
  manifest: CandidateManifest,
  state: CandidateState,
  patch: Partial<Omit<CandidateManifest, "version" | "candidateId" | "companyName" | "dbFile" | "state" | "history">> & { note?: string } = {}
): CandidateManifest {
  if (manifest.state !== state && !ALLOWED[manifest.state].includes(state)) {
    throw new Error(`Candidate ${manifest.candidateId} cannot go from ${manifest.state} to ${state}.`);
  }
  const { note, ...fields } = patch;
  const now = new Date().toISOString();
  const next: CandidateManifest = {
    ...manifest,
    ...fields,
    state,
    updatedAt: now,
    ownerPid: process.pid,
    history: [...manifest.history, { at: now, state, ...(note ? { note } : {}) }].slice(-50)
  };
  writeManifest(next);
  return next;
}

export function recordPromotionAttempt(manifest: CandidateManifest, attempt: { ok: boolean; durationMs: number; error?: string }): CandidateManifest {
  const attempts = [...(manifest.promotion?.attempts || []), { at: new Date().toISOString(), ...attempt }].slice(-20);
  const next = { ...manifest, promotion: { attempts }, updatedAt: new Date().toISOString() };
  writeManifest(next);
  return next;
}

function removeIfExists(target: string): void {
  if (fs.existsSync(target)) fs.rmSync(target, { force: true });
}

// Removes a candidate's database and its record.
//
// `by` says who asked. A validated candidate is only ever removed at a
// person's request, or by the promotion that has just verified the live
// mirror holds exactly its data.
export function removeCandidate(manifest: CandidateManifest, by: "person" | "verified-promotion" | "unvalidated-cleanup"): void {
  if (VALIDATED_STATES.includes(manifest.state) && by === "unvalidated-cleanup") {
    throw new Error(`Refusing to remove validated candidate ${manifest.candidateId} (${manifest.state}) during automatic cleanup.`);
  }
  if (manifest.state === "promoting") {
    throw new Error(`Refusing to remove candidate ${manifest.candidateId} while its handover is undecided.`);
  }
  const dbPath = candidateDbPath(manifest);
  for (const suffix of ["", "-wal", "-shm"]) removeIfExists(`${dbPath}${suffix}`);
  removeIfExists(candidateManifestPath(manifest));
}

// The ids whose candidate files and saved previous mirrors cleanup must leave
// alone: everything still reusable.
export function protectedCandidateIds(companyName: string): Set<string> {
  return new Set(listCandidates(companyName).filter((manifest) => REUSABLE_STATES.includes(manifest.state)).map((manifest) => manifest.candidateId));
}

// At startup, before anything else opens a company's databases.
//
// A candidate left "promoting" means the app stopped during a handover. The
// handover is one SQLite transaction, so the live mirror either carries the
// candidate's generation marker (it committed) or it does not (it rolled
// back). Either way the candidate becomes promotion_failed and stays: the next
// handover verifies and finishes a committed one, or copies again. Leftovers
// of finished candidates are tidied. Every other state is left exactly as it
// is, for the next full sync to continue from.
export function recoverCandidatesAtStartup(companyName: string, liveGeneration: string): { interrupted: number; kept: number; tidied: number } {
  let interrupted = 0;
  let kept = 0;
  let tidied = 0;
  for (const manifest of listCandidates(companyName)) {
    if (manifest.state === "promoted" || manifest.state === "discarded") {
      try {
        removeCandidate(manifest, manifest.state === "promoted" ? "verified-promotion" : "person");
        tidied += 1;
      } catch {
        // Locked; the next start tidies it.
      }
      continue;
    }
    if (manifest.state === "promoting") {
      const committed = liveGeneration === manifest.candidateId;
      transitionCandidate(manifest, "promotion_failed", {
        lastError: "The app stopped during the handover.",
        note: committed
          ? "interrupted after the handover committed; the next handover verifies and finishes it"
          : "interrupted before the handover committed; the live mirror is unchanged"
      });
      interrupted += 1;
    }
    kept += 1;
  }
  return { interrupted, kept, tidied };
}
