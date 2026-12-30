import { app } from "electron";
import fs from "node:fs";
import { clearPause, keeperShouldStart } from "./keeper";
import { avatarDataRoot } from "./storage/dataRoot";

// Logs and saved files belong beside the books, not in the program folder,
// which an update replaces.
// Windows starts it at sign-in with only its arguments, so the folder is one.
const folder = process.argv.find((each) => each.startsWith("--data-folder="))?.slice("--data-folder=".length);
if (folder && !process.env.AVATAR_SYNC_DATA_ROOT) process.env.AVATAR_SYNC_DATA_ROOT = folder;
process.env.AVATAR_SYNC_DATA_ROOT = avatarDataRoot();
fs.mkdirSync(avatarDataRoot(), { recursive: true });
process.chdir(avatarDataRoot());

if (process.argv.includes("--keep-running")) {
  if (keeperShouldStart()) require("./main");
  else app.exit(0);
} else {
  clearPause();
  require("./main");
}
