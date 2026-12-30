import fs from "node:fs";
import path from "node:path";

export type AppLogger = {
  info: (message: string) => void;
  error: (message: string) => void;
};

function logPath(): string {
  return path.resolve(process.cwd(), "logs", "avatar-sync.log");
}

let waiting: string[] = [];
let writing = false;
let inFlight = "";

async function drain(): Promise<void> {
  if (writing) return;
  writing = true;
  try {
    while (waiting.length) {
      inFlight = waiting.join("");
      waiting = [];
      try {
        await fs.promises.mkdir(path.dirname(logPath()), { recursive: true });
        await fs.promises.appendFile(logPath(), inFlight, "utf8");
      } catch {
        // A log line that cannot be written must not stop the app.
      }
      inFlight = "";
    }
  } finally {
    writing = false;
  }
}

export function flushLog(): void {
  // A line being written at this very moment is written again rather than
  // lost: a double line in the log is harmless.
  const text = inFlight + waiting.join("");
  waiting = [];
  if (!text) return;
  try {
    fs.mkdirSync(path.dirname(logPath()), { recursive: true });
    fs.appendFileSync(logPath(), text, "utf8");
  } catch {
    // The app is closing; nothing more can be done.
  }
}

function append(level: "INFO" | "ERROR", message: string): void {
  waiting.push(`${new Date().toISOString()} ${level} ${message}\n`);
  void drain();
}

export function createLogger(): AppLogger {
  return {
    info: (message: string) => append("INFO", message),
    error: (message: string) => append("ERROR", message)
  };
}
