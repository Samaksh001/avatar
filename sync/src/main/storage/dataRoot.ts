import path from "node:path";

export function safeCompanyName(value: string): string {
  return value.replace(/[<>:"/\|?*\u0000-\u001F]/g, "_").trim().slice(0, 120) || "unknown-company";
}

export function avatarDataRoot(): string {
  const override = process.env.AVATAR_SYNC_DATA_ROOT;
  if (override && override.trim()) return path.resolve(override.trim());
  const appData = process.env.LOCALAPPDATA;
  if (appData) return path.join(appData, "Avatar Sync", "data");
  return path.resolve(process.cwd(), "data");
}
