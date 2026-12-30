import { loadSettings } from '../config.mjs';

export function cloudSendingEnabled() {
  try { return loadSettings().nativeCloudEnabled === true; } catch { return false; }
}
