// Status comes from the main process's memory (home:status), never from a
// mirror, so refreshing it every few seconds costs nothing.

type Outcome = { at: string; ok: boolean; message: string };
type CompanyStatus = { name: string; lastSuccessAt: string | null; lastAttemptAt: string | null; outcome: Outcome | null };
type HomeStatus = {
  automatic: boolean;
  frequency: string;
  running: string | null;
  tallyWait: { until: string; message: string } | null;
  busy: boolean;
  tallyOpen: boolean | null;
  ip: string;
  port: number;
  companies: CompanyStatus[];
};
type HomeApi = {
  homeStatus: () => Promise<HomeStatus>;
  homeSyncNow: (companyName: string) => Promise<{ started: boolean; reason: string }>;
  testConnection: (input: { ip: string; port: number }) => Promise<{ connected: boolean; message?: string }>;
};

const FREQUENCY_WORDS: Record<string, string> = {
  "5m": "every 5 minutes", "10m": "every 10 minutes", "15m": "every 15 minutes", "30m": "every 30 minutes",
  "1h": "every hour", "6h": "every 6 hours", "24h": "once a day"
};

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));

export function timeAgo(iso: string | null, now = Date.now()): string {
  const at = Date.parse(iso || "");
  if (!at) return "";
  const minutes = Math.round((now - at) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

// The scheduler's own words, turned into what someone at the counter can act on.
export function plainProblem(message: string): { text: string; tallyClosed: boolean } {
  if (/not reachable|ECONNREFUSED|could not reach tally/i.test(message)) {
    return { text: "Tally is closed, or its connection is switched off.", tallyClosed: true };
  }
  if (/is not open in Tally/i.test(message)) return { text: "Not open in Tally. Open this company in Tally and it will sync.", tallyClosed: false };
  if (/full sync|Fresh Full Sync/i.test(message)) return { text: "Needs one full copy first: press Add a company and tick it.", tallyClosed: false };
  if (/already running/i.test(message)) return { text: "A sync is already running.", tallyClosed: false };
  const firstSentence = message.split(/(?<=\.)\s/)[0] || message;
  return { text: firstSentence.length > 160 ? `${firstSentence.slice(0, 157)}...` : firstSentence, tallyClosed: false };
}

function companyRow(company: CompanyStatus, status: HomeStatus): string {
  const running = status.running === company.name;
  const failed = company.outcome && !company.outcome.ok;
  const problem = failed ? plainProblem(company.outcome!.message) : null;
  const synced = company.lastSuccessAt ? `Synced ${timeAgo(company.lastSuccessAt)}` : "Not synced yet";
  const state = running ? "running" : failed ? "bad" : company.lastSuccessAt ? "ok" : "idle";
  const detail = running ? "Syncing now..." : problem ? problem.text : synced;
  const sub = running || problem ? synced : "";
  return `<li class="home-company ${state}">
    <span class="home-dot" aria-hidden="true"></span>
    <div class="home-company-text">
      <strong>${escapeHtml(company.name)}</strong>
      <span>${escapeHtml(detail)}${sub ? ` <em>${escapeHtml(sub)}</em>` : ""}</span>
    </div>
    <button class="secondary-button home-sync-now" data-company="${escapeHtml(company.name)}" ${status.busy ? "disabled" : ""}>${running ? "Syncing..." : "Sync now"}</button>
  </li>`;
}

export function startHome(api: HomeApi, elements: { list: HTMLElement; alert: HTMLElement; summary: HTMLElement; badge?: HTMLElement }): () => void {
  let status: HomeStatus | null = null;
  let note = "";
  let noteTimer = 0;
  const setNote = (text: string) => {
    note = text;
    window.clearTimeout(noteTimer);
    if (text) noteTimer = window.setTimeout(() => { note = ""; render(); }, 30000);
  };

  const render = () => {
    if (!status) return;
    const companies = status.companies;
    elements.list.innerHTML = companies.length
      ? companies.map((company) => companyRow(company, status!)).join("")
      : `<li class="home-empty">No company is set up on this PC yet. Use Connect Tally above.</li>`;
    elements.summary.textContent = status.automatic
      ? `Syncs on its own ${FREQUENCY_WORDS[status.frequency] || status.frequency}.`
      : "Automatic sync is off. Turn it on below, or use Sync now.";
    const tallyClosed = companies.some((company) => company.outcome && !company.outcome.ok && plainProblem(company.outcome.message).tallyClosed);
    const alert = note || status.tallyWait?.message || (tallyClosed ? `Tally is closed, or its connection is off (${status.ip}:${status.port}). Open Tally with your companies; syncing starts again by itself.` : "");
    elements.alert.hidden = !alert;
    elements.alert.querySelector<HTMLElement>(".home-alert-text")!.textContent = alert;
    // The header badge follows the newest attempt, so it is never stuck on
    // "not checked" while syncs are running or failing.
    const newest = companies
      .map((company) => company.outcome)
      .filter((outcome): outcome is Outcome => !!outcome)
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
    if (elements.badge && (newest || status.tallyOpen !== null)) {
      const closed = status.tallyOpen === false || (status.tallyOpen === null && !newest.ok && plainProblem(newest.message).tallyClosed);
      elements.badge.textContent = closed ? "Tally: closed" : "Tally: open";
      elements.badge.className = closed ? "status-pill bad" : "status-pill ok";
    }
  };

  const refresh = async () => {
    try {
      status = await api.homeStatus();
      render();
    } catch {
      // The next tick tries again; the screen keeps what it last knew.
    }
  };

  elements.list.addEventListener("click", async (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>(".home-sync-now");
    if (!button?.dataset.company) return;
    button.disabled = true;
    button.textContent = "Starting...";
    const outcome = await api.homeSyncNow(button.dataset.company).catch((error: Error) => ({ started: false, reason: error.message }));
    setNote(outcome.started ? "" : plainProblem(outcome.reason).text);
    await refresh();
  });

  elements.alert.querySelector<HTMLButtonElement>(".home-check-tally")?.addEventListener("click", async (event) => {
    const button = event.currentTarget as HTMLButtonElement;
    if (!status) return;
    button.disabled = true;
    button.textContent = "Checking...";
    const result = await api.testConnection({ ip: status.ip, port: status.port }).catch(() => ({ connected: false, message: "" }));
    setNote(result.connected ? "Tally answered. Companies sync on the next round, or press Sync now." : `Tally did not answer at ${status.ip}:${status.port}. Open Tally, then check again.`);
    button.disabled = false;
    button.textContent = "Check Tally";
    render();
  });

  void refresh();
  const timer = window.setInterval(() => void refresh(), 4000);
  return () => window.clearInterval(timer);
}
