// "Connect Tally": find Tally, tick the companies, copy them. Shown by itself
// when nothing has been copied on this PC yet, and from the "Add a company" button.

type FirstCopy = { running: boolean; items: Array<{ companyName: string; state: "waiting" | "copying" | "done" | "failed"; message: string; percent: number }> };
export type SetupApi = {
  findTally: (input: { ip: string; port: number; automatic: boolean }) => Promise<{ state: "waiting" | "closed" | "empty" | "ready"; companies: string[]; message: string }>;
  startFirstCopy: (input: { ip: string; port: number; companies: string[]; allYears: boolean }) => Promise<FirstCopy>;
  firstCopyStatus: () => Promise<FirstCopy>;
};

const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

export function startSetup(api: SetupApi, start: { ip: string; port: number; copied: string[] }, onCopied: () => Promise<void>): void {
  const box = el("setupView");
  const ip = el<HTMLInputElement>("setupIp");
  const port = el<HTMLInputElement>("setupPort");
  const note = el("setupNote");
  const steps = el("setupSteps");
  const list = el("setupCompanies");
  const choose = el("setupChoose");
  const startButton = el<HTMLButtonElement>("setupStart");
  const progress = el("setupProgress");
  const copied = new Set(start.copied);
  ip.value = start.ip;
  port.value = String(start.port);

  const where = () => ({ ip: ip.value.trim() || "localhost", port: Number(port.value) || 9000 });

  let again = 0;
  const find = async (automatic: boolean) => {
    window.clearTimeout(again);
    choose.hidden = true;
    steps.hidden = true;
    note.textContent = "Looking for Tally...";
    const result = await api.findTally({ ...where(), automatic }).catch((error: Error) => ({ state: "closed" as const, companies: [], message: error.message }));
    if (result.state === "waiting") {
      note.textContent = result.message;
      again = window.setTimeout(() => { if (!box.hidden) void find(true); }, 20_000);
      return;
    }
    if (result.state === "closed") {
      note.textContent = `Tally did not answer at ${where().ip}, port ${where().port}.`;
      steps.hidden = false;
      return;
    }
    if (result.state === "empty") {
      note.textContent = "Tally is open, but no company is open in it. Open your company in Tally, then press Look again.";
      return;
    }
    note.textContent = "Tally is open. Tick the companies you want to see in Avatar.";
    list.replaceChildren(...result.companies.map((name) => {
      const label = document.createElement("label");
      label.className = "inline-check";
      const tick = document.createElement("input");
      tick.type = "checkbox";
      tick.value = name;
      tick.checked = !copied.has(name);
      label.append(tick, copied.has(name) ? `${name} (already here; tick to copy it afresh)` : name);
      return label;
    }));
    choose.hidden = false;
  };

  const paint = (status: FirstCopy) => {
    startButton.disabled = status.running;
    progress.hidden = !status.items.length;
    progress.replaceChildren(...status.items.map((item) => {
      const row = document.createElement("li");
      row.className = `home-company ${{ waiting: "idle", copying: "running", done: "ok", failed: "bad" }[item.state]}`;
      row.innerHTML = '<span class="home-dot" aria-hidden="true"></span><div class="home-company-text"><strong></strong><span></span></div>';
      row.querySelector("strong")!.textContent = item.companyName;
      row.querySelector("div span")!.textContent = item.state === "copying" ? `${item.percent}% ${item.message}` : item.message;
      if (item.state === "done") copied.add(item.companyName);
      return row;
    }));
  };

  let timer = 0;
  const follow = async () => {
    window.clearTimeout(timer);
    const status = await api.firstCopyStatus();
    paint(status);
    if (status.running) timer = window.setTimeout(() => void follow(), 1000);
    else if (status.items.length) {
      await onCopied();
      note.textContent = status.items.every((item) => item.state === "done") ? "All done. You can open Avatar now." : "Some companies were not copied. See below, then press Start again.";
    }
  };

  el("setupFind").addEventListener("click", () => void find(false));
  startButton.addEventListener("click", async () => {
    const companies = [...list.querySelectorAll<HTMLInputElement>("input:checked")].map((tick) => tick.value);
    if (!companies.length) {
      note.textContent = "Tick at least one company.";
      return;
    }
    startButton.disabled = true;
    note.textContent = "Copying. The first copy can take a while for big books. You can go on working in Tally.";
    try {
      await api.startFirstCopy({ ...where(), companies, allYears: el<HTMLSelectElement>("setupYears").value === "all" });
      await follow();
    } catch (error) {
      startButton.disabled = false;
      note.textContent = error instanceof Error ? error.message : "The copy could not start.";
    }
  });
  el("setupOpen").addEventListener("click", () => {
    box.hidden = !box.hidden;
    if (!box.hidden) void find(true);
  });

  if (!start.copied.length) {
    box.hidden = false;
    void find(true);
  }
}
