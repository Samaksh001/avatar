import axios, { AxiosError } from "axios";
import http from "node:http";
import path from "node:path";
import { isMainThread, Worker } from "node:worker_threads";
import { enqueueTallyRequest } from "./tallyRequestQueue";
import { diag } from "./tallyDiagnostic";
import { noteTallyAnswered, noteTallyAsked } from "./tallyGuard";
import { parseXmlSync } from "./xmlParseCore";
import { activeCompanyXmlRequest, companiesXmlRequest, ledgerGroupsXmlRequest, ledgersByGroupXmlRequest, ledgersXmlRequest, stockItemsXmlRequest, vouchersXmlRequest } from "./tallyXmlRequests";
import { parseCompanies, parseLedgerGroups, parseLedgers, parseStockItems, parseVouchers } from "./tallyParsers";
import type { Company, Ledger, LedgerGroup, StockItem, TallyConnectionResult, TallyRequestResult, Voucher } from "./tallyTypes";

const TALLY_REQUEST_TIMEOUT_MS = 120000;

const WORKER_PARSE_THRESHOLD_BYTES = 5 * 1024 * 1024;
const WORKER_PARSE_TIMEOUT_MS = 5 * 60 * 1000;

// How long to wait for Tally to finish whatever it is still doing after one of
// our requests timed out, and how cheaply to ask. "List of Companies" is the
// smallest question Tally answers -- a few hundred bytes, about 30ms when it
// is idle -- so it costs nothing to ask and tells us the one thing we need:
// is the queue clear.
const FREE_PROBE_INTERVAL_MS = 5_000;
const FREE_PROBE_TIMEOUT_MS = 8_000;
const FREE_WAIT_TOTAL_MS = 5 * 60 * 1000;
const COMPANIES_PROBE_XML =
  '<?xml version="1.0" encoding="UTF-8"?><ENVELOPE><HEADER><VERSION>1</VERSION>' +
  "<TALLYREQUEST>Export</TALLYREQUEST><TYPE>Data</TYPE><ID>List of Companies</ID></HEADER>" +
  "<BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT></STATICVARIABLES></DESC></BODY></ENVELOPE>";

// Tests shorten these waits from minutes to seconds; nothing else sets them.
function tunedMs(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

// Is Tally free again? Resolves true as soon as it answers anything at all.
async function waitUntilTallyResponds(url: string): Promise<boolean> {
  const deadline = Date.now() + tunedMs("AVATAR_SYNC_TALLY_FREE_WAIT_MS", FREE_WAIT_TOTAL_MS);
  let attempt = 0;
  while (Date.now() < deadline) {
    attempt += 1;
    try {
      noteTallyAsked();
      await axios.post(url, COMPANIES_PROBE_XML, {
        headers: { "Content-Type": "application/xml" },
        timeout: tunedMs("AVATAR_SYNC_TALLY_FREE_PROBE_TIMEOUT_MS", FREE_PROBE_TIMEOUT_MS),
        responseType: "text",
        httpAgent: new http.Agent({ keepAlive: false }),
        transitional: { clarifyTimeoutError: true }
      });
      diag("client:tally-free-again", `afterAttempts=${attempt}`);
      return true;
    } catch (error) {
      // Closed, not busy. It may be opened again any moment, with a person
      // logging in, so it is not asked again from here.
      if (isClosed(error)) throw new Error(NOT_REACHABLE);
      diag("client:tally-still-busy", `attempt=${attempt}`);
      await wait(tunedMs("AVATAR_SYNC_TALLY_FREE_PROBE_INTERVAL_MS", FREE_PROBE_INTERVAL_MS));
    }
  }
  return false;
}

// The same wait, for callers that manage their own retries -- the staged sync,
// whose recovery from a timeout is smaller requests rather than a resend. It
// must still never send Tally anything more until Tally answers the probe.
export function waitUntilTallyIsFree(ip: string, port: number): Promise<boolean> {
  return waitUntilTallyResponds(buildTallyUrl(ip, port));
}

function parseXmlInWorker(xml: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const workerPath = path.join(__dirname, "xmlParseWorker.js");
    const worker = new Worker(workerPath, { workerData: { xml } });
    const timer = setTimeout(() => {
      diag("parseXml:worker-timeout", `ms=${WORKER_PARSE_TIMEOUT_MS}`);
      worker.terminate().finally(() => reject(new Error(`Tally XML parse exceeded ${WORKER_PARSE_TIMEOUT_MS}ms for a ${(xml.length / 1024 / 1024).toFixed(1)}MB response. Treated as a failed batch instead of hanging indefinitely.`)));
    }, WORKER_PARSE_TIMEOUT_MS);
    worker.once("message", (message: { ok: boolean; result?: unknown; error?: string }) => {
      clearTimeout(timer);
      worker.terminate();
      if (message.ok) resolve(message.result);
      else reject(new Error(message.error || "Worker-thread XML parse failed."));
    });
    worker.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    worker.once("exit", (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(`XML parse worker exited with code ${code} before returning a result.`));
    });
  });
}

const NOT_REACHABLE = "Tally is not reachable. Open Tally with your company, and check that its connection is switched on for this address and port.";

function isClosed(error: unknown): boolean {
  if (!axios.isAxiosError(error)) return false;
  const causes = (error.cause as { errors?: Array<{ code?: string }> } | undefined)?.errors || [];
  return error.code === "ECONNREFUSED" || causes.some((each) => each.code === "ECONNREFUSED") || error.message.includes("ECONNREFUSED");
}

// A sync runs in its own thread. Once Tally is found closed there, the rest of
// that sync asks nothing more: Tally may be back, but on its login screen.
let closedForThisSync = false;

export type TallyPostOptions = {
  timeoutMs?: number;
  retryOnTimeout?: boolean;
  // Pause before this request, after the previous one finished. The queue's
  // 1.5 s default suits big sync requests; the godown read's ~50 ms requests
  // (thousands a night) ask for less (godown/godownStock.ts).
  gapMs?: number;
};

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildTallyUrl(ip: string, port: number): string {
  const host = ip.trim() || "localhost";
  return `http://${host}:${port}`;
}

function assertReadOnlyXml(xml: string): void {
  const blocked = [
    /<\s*TALLYMESSAGE\b/i,
    /<\s*IMPORTDATA\b/i,
    /REQUESTIMPORT/i,
    /TALLYREQUEST>\s*Import\s*</i,
    /ACTION\s*=\s*["']?(Create|Alter|Delete)/i,
    /<\s*VOUCHER\b[^>]*REMOTEID/i,
    /<\s*(CREATE|ALTER|DELETE)\b/i,
    /<\/\s*(CREATE|ALTER|DELETE)\s*>/i
  ];
  const hit = blocked.find((pattern) => pattern.test(xml));
  if (hit) {
    throw new Error(`Blocked unsafe Tally XML. Avatar Sync is read-only. Pattern: ${hit}`);
  }
}

export async function parseXml(xml: string): Promise<unknown> {
  diag("parseXml:enter", `bytes=${xml.length}`);
  if (xml.length < WORKER_PARSE_THRESHOLD_BYTES) {
    const result = parseXmlSync(xml);
    diag("parseXml:parsed-inline");
    return result;
  }
  diag("parseXml:delegating-to-worker", `bytes=${xml.length}`);
  const result = await parseXmlInWorker(xml);
  diag("parseXml:parsed-in-worker");
  return result;
}

export async function postXml(hostname: string, xmlReqData: string): Promise<{ rawXml: string; parsedXml: unknown }> {
  const [host, portText] = hostname.replace(/^https?:\/\//i, "").split(":");
  return postTallyXml(host || "localhost", Number(portText || 9000), xmlReqData);
}

export async function postReadOnly(hostname: string, xmlReqData: string, _entityType: string): Promise<{ rawXml: string; parsedXml: unknown }> {
  return postXml(hostname, xmlReqData);
}

export async function testConnection(hostname: string): Promise<TallyConnectionResult> {
  const [host, portText] = hostname.replace(/^https?:\/\//i, "").split(":");
  return testTallyConnection(host || "localhost", Number(portText || 9000));
}

export async function postTallyXml(ip: string, port: number, xml: string, options: TallyPostOptions = {}): Promise<{ rawXml: string; parsedXml: unknown }> {
  const rawXml = await postTallyRawXml(ip, port, xml, options);
  try {
    return {
      rawXml,
      parsedXml: await parseXml(rawXml)
    };
  } catch (error) {
    throw new Error(`Unable to parse Tally XML response: ${error instanceof Error ? error.message : "Unknown parse error"}`);
  }
}

export async function postTallyRawXml(ip: string, port: number, xml: string, options: TallyPostOptions = {}): Promise<string> {
  assertReadOnlyXml(xml);
  const rawXml = await enqueueTallyRequest(() => postTallyRawXmlNow(ip, port, xml, options), options.gapMs ?? 1500);
  assertValidReadResponse(rawXml);
  return rawXml;
}

export async function postTallyImportXml(ip: string, port: number, xml: string, options: TallyPostOptions = {}): Promise<string> {
  return enqueueTallyRequest(() => postTallyRawXmlNow(ip, port, xml, options), options.gapMs ?? 1500);
}

async function postTallyRawXmlNow(ip: string, port: number, xml: string, options: TallyPostOptions): Promise<string> {
  const url = buildTallyUrl(ip, port);
  const timeout = options.timeoutMs ?? TALLY_REQUEST_TIMEOUT_MS;
  const retryOnTimeout = options.retryOnTimeout ?? true;
  diag("client:enter", `url=${url} xmlBytes=${xml.length} timeoutMs=${timeout} retryOnTimeout=${retryOnTimeout}`);
  const httpAgent = new http.Agent({ keepAlive: false });
  httpAgent.on("free", () => diag("agent:free-socket"));
  const send = () => {
    if (closedForThisSync) throw new Error(NOT_REACHABLE);
    noteTallyAsked();
    diag("client:dispatch");
    const req = axios.post(url, xml, {
      headers: {
        "Content-Type": "application/xml"
      },
      timeout,
      responseType: "text",
      validateStatus: (status) => status >= 200 && status < 300,
      httpAgent,
      transitional: { clarifyTimeoutError: true },
      onDownloadProgress: (event) => diag("client:download-progress", `loaded=${event.loaded}`)
    });
    return req;
  };
  let response: Awaited<ReturnType<typeof send>>;
  try {
    response = await send();
    diag("client:resolved", `status=${response.status} bytes=${typeof response.data === "string" ? response.data.length : "n/a"}`);
  } catch (error) {
    diag("client:rejected", describeError(error));
    if (!isMainThread && isClosed(error)) closedForThisSync = true;
    if (retryOnTimeout && axios.isAxiosError(error) && (error.code === "ETIMEDOUT" || error.code === "ECONNABORTED")) {
      // A TALLY TIMEOUT IS NOT A LOST PACKET.
      diag("client:timeout-waiting-for-tally-to-free-up");
      const freed = await waitUntilTallyResponds(url);
      if (!freed) {
        throw new Error(
          `Tally did not respond for ${Math.round(FREE_WAIT_TOTAL_MS / 1000)}s after a request timed out. ` +
          "It is most likely still working on that request -- Tally handles one at a time -- so this one was not sent again. " +
          "Nothing is lost; the next cycle picks it up."
        );
      }
      diag("client:retry-after-tally-freed");
      response = await send();
      diag("client:retry-resolved", `status=${response.status}`);
    } else {
      throw new Error(describeError(error));
    }
  }

  const rawXml = typeof response.data === "string" ? response.data : String(response.data ?? "");
  diag("client:before-empty-check", `len=${rawXml.length}`);
  if (!rawXml.trim()) {
    throw new Error("Tally returned an empty XML response.");
  }
  diag("client:returning");
  return rawXml;
}

function assertValidReadResponse(rawXml: string): void {
  const trimmed = rawXml.trim();
  if (/^<!doctype\s+html|^<html\b/i.test(trimmed)) {
    throw new Error("Tally returned an HTML page instead of an XML data envelope. Check the configured IP and port.");
  }
  if (!/<(?:ENVELOPE|RESPONSE)\b/i.test(trimmed)) {
    throw new Error("Tally response did not contain an ENVELOPE or RESPONSE root and was not accepted as sync data.");
  }
  const lineErrors = [...trimmed.matchAll(/<LINEERROR[^>]*>([\s\S]*?)<\/LINEERROR>/gi)]
    .map((match) => match[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  if (lineErrors.length) {
    throw new Error(`Tally rejected the read request: ${lineErrors.slice(0, 3).join("; ")}`);
  }
  if (/<STATUS[^>]*>\s*0\s*<\/STATUS>/i.test(trimmed)) {
    throw new Error("Tally returned STATUS 0 for the read request. The response was not treated as valid sync data.");
  }
}

function requestFailure<T>(error: unknown): TallyRequestResult<T> {
  return {
    ok: false,
    message: describeError(error),
    rawXml: "",
    parsedXml: null,
    data: []
  };
}

function describeError(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const axiosError = error as AxiosError;
    if (isClosed(error)) return NOT_REACHABLE;
    if (axiosError.code === "ETIMEDOUT" || axiosError.code === "ECONNABORTED") {
      return "Tally did not respond before the timeout. Check IP, port, firewall, and whether the company is loaded.";
    }
    if (axiosError.response) {
      return `Tally returned HTTP ${axiosError.response.status}. Check the port and XML interface settings.`;
    }
    return axiosError.message;
  }
  return error instanceof Error ? error.message : "Unknown Tally connection error.";
}

export async function executeReadOnlyRequest<T>(
  ip: string,
  port: number,
  xml: string,
  normalize: (parsedXml: unknown) => T[],
  options: TallyPostOptions = {}
): Promise<TallyRequestResult<T>> {
  try {
    const response = await postTallyXml(ip, port, xml, options);
    const data = normalize(response.parsedXml);
    return {
      ok: true,
      message: data.length ? "Data fetched successfully." : "Connected, but no records were returned.",
      requestXml: xml,
      rawXml: response.rawXml,
      parsedXml: response.parsedXml,
      data
    };
  } catch (error) {
    return requestFailure<T>(error);
  }
}

export async function testTallyConnection(ip: string, port: number): Promise<TallyConnectionResult> {
  const companies = await fetchCompanies(ip, port);
  return {
    connected: companies.ok,
    message: companies.ok ? "Tally Connected" : companies.message,
    companies: companies.data,
    rawXml: companies.rawXml,
    parsedXml: companies.parsedXml
  };
}

export const QUICK_CHECK: TallyPostOptions = { timeoutMs: 25_000, retryOnTimeout: false };

export async function fetchCompanies(ip: string, port: number, options: TallyPostOptions = {}): Promise<TallyRequestResult<Company>> {
  const companies = await executeReadOnlyRequest(ip, port, companiesXmlRequest(), parseCompanies, options);
  if (companies.ok && companies.data.length) {
    noteTallyAnswered(companies.data.length);
    return companies;
  }
  const active = await executeReadOnlyRequest(ip, port, activeCompanyXmlRequest(), parseCompanies, options);
  if (active.ok) noteTallyAnswered(active.data.length);
  if (active.ok && active.data.length) {
    return {
      ...active,
      message: "Active Tally company detected.",
      data: active.data
    };
  }
  return companies;
}

export async function fetchLedgers(ip: string, port: number, companyName: string, limit?: number): Promise<TallyRequestResult<Ledger>> {
  if (!companyName.trim()) {
    return requestFailure(new Error("Company name is empty. Select a loaded Tally company first."));
  }
  return executeReadOnlyRequest(ip, port, ledgersXmlRequest(companyName, { limit }), parseLedgers);
}

export async function fetchLedgerGroups(ip: string, port: number, companyName: string, limit?: number): Promise<TallyRequestResult<LedgerGroup>> {
  if (!companyName.trim()) {
    return requestFailure(new Error("Company name is empty. Select a loaded Tally company first."));
  }
  return executeReadOnlyRequest(ip, port, ledgerGroupsXmlRequest(companyName, { limit }), parseLedgerGroups);
}

export async function fetchLedgersByGroup(
  ip: string,
  port: number,
  companyName: string,
  groupName: string,
  limit?: number
): Promise<TallyRequestResult<Ledger>> {
  if (!companyName.trim()) {
    return requestFailure(new Error("Company name is empty. Select a loaded Tally company first."));
  }
  if (!groupName.trim()) {
    return requestFailure(new Error("Ledger group name is empty."));
  }
  return executeReadOnlyRequest(ip, port, ledgersByGroupXmlRequest(companyName, groupName, { limit }), parseLedgers);
}

export async function fetchStockItems(ip: string, port: number, companyName: string, limit?: number): Promise<TallyRequestResult<StockItem>> {
  if (!companyName.trim()) {
    return requestFailure(new Error("Company name is empty. Select a loaded Tally company first."));
  }
  return executeReadOnlyRequest(ip, port, stockItemsXmlRequest(companyName, { limit }), parseStockItems);
}

export async function fetchVouchers(
  ip: string,
  port: number,
  companyName: string,
  fromDate?: string,
  toDate?: string,
  limit?: number
): Promise<TallyRequestResult<Voucher>> {
  if (!companyName.trim()) {
    return requestFailure(new Error("Company name is empty. Select a loaded Tally company first."));
  }
  return executeReadOnlyRequest(ip, port, vouchersXmlRequest(companyName, fromDate, toDate, limit), parseVouchers);
}
