import { cp, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const bundles = [
  {
    src: path.join(root, "packages", "arbiter-kit"),
    sub: "arbiter-kit",
    files: [
      "index.mjs",
      "nash-arbiter.mjs",
      "sly-guard.mjs",
      "provenance-receipt.mjs",
      "arbiter-badge.mjs", "supplier.mjs", "allocation.mjs","licensing.mjs",
    ],
  },
  {
    src: path.join(root, "packages", "catalog-kit"),
    sub: "catalog-kit",
    files: [
      "index.mjs",
      "courses.mjs",
      "pricing.mjs",
      "query.mjs",
      "research.mjs",
    ],
  },
  {
    src: path.join(root, "packages", "ag-ui-kit"),
    sub: "ag-ui-kit",
    files: [
      "index.mjs",
      "bundle-panel.mjs", "consent.mjs",
      "ag-ui-adapter.mjs",
      "thread-store.mjs",
      "markdown-stream.mjs",
      "provider-vault.mjs",
      "neural-orb.mjs",
      "ag-ui-renderer.mjs",
      "vault-modal.mjs",
      "ag-ui.css",
    ],
  },
];

const appDirs = [
  path.join(root, "apps", "arbitermesh-desk", "vendor"),
  path.join(root, "apps", "skillforge-academy", "vendor"),
];

let count = 0;
for (const appVendor of appDirs) {
  for (const b of bundles) {
    const dest = path.join(appVendor, b.sub);
    await mkdir(dest, { recursive: true });
    for (const file of b.files) {
      await cp(path.join(b.src, file), path.join(dest, file));
      count += 1;
    }
  }
}

console.log(`Synced ${count} shared kit files (arbiter-kit + ag-ui-kit) across ${appDirs.length} apps.`);
