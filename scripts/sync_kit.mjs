import { cp, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const kitDir = path.join(root, "packages", "arbiter-kit");
const targets = [
  path.join(root, "apps", "arbitermesh-desk", "vendor", "arbiter-kit"),
  path.join(root, "apps", "skillforge-academy", "vendor", "arbiter-kit"),
];

const files = [
  "index.mjs",
  "nash-arbiter.mjs",
  "sly-guard.mjs",
  "provenance-receipt.mjs",
  "arbiter-badge.mjs",
];

for (const dest of targets) {
  await mkdir(dest, { recursive: true });
  for (const file of files) {
    await cp(path.join(kitDir, file), path.join(dest, file));
  }
}

console.log(`Synced ${files.length} arbiter-kit modules into ${targets.length} app bundles.`);
