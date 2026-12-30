import fs from "node:fs/promises";
import path from "node:path";

const dataDir = path.resolve(process.cwd(), "exports");

export async function readLocalJson<T>(relativePath: string, fallback: T): Promise<T> {
  try {
    const filePath = path.join(dataDir, relativePath);
    const content = await fs.readFile(filePath, "utf8");
    return JSON.parse(content) as T;
  } catch {
    return fallback;
  }
}

export async function writeLocalJson(relativePath: string, data: unknown): Promise<void> {
  const filePath = path.join(dataDir, relativePath);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(data, null, 2), "utf8");
}
