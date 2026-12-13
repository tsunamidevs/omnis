// Builds a static copy of the dashboard into out/ (for GitHub Pages or any file host).
// The recorded bundle is copied in as a plain file and the server-only API route is
// set aside for the duration of the build, then restored.
//
// Usage: NEXT_PUBLIC_BASE_PATH=/omnis node scripts/build-static.mjs
import { cpSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const apiDir = path.join(root, "src", "app", "api");
const parked = path.join(root, ".api-parked");
const publicBundle = path.join(root, "public", "recorded", "bundle.json");

mkdirSync(path.dirname(publicBundle), { recursive: true });
cpSync(path.join(root, "..", "fixtures", "recorded", "bundle.json"), publicBundle);
if (existsSync(apiDir)) renameSync(apiDir, parked);
try {
  execSync("npx next build", {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, STATIC_EXPORT: "1", NEXT_PUBLIC_STATIC_SITE: "1" },
  });
  writeFileSync(path.join(root, "out", ".nojekyll"), "");
} finally {
  if (existsSync(parked)) renameSync(parked, apiDir);
  rmSync(path.dirname(publicBundle), { recursive: true, force: true });
}
