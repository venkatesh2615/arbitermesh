import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function run(cmd, args) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd: root, stdio: "inherit", shell: false });
    child.on("close", (code) => resolve(code ?? 1));
  });
}

const suites = [
  ["--test","apps/skillforge-academy/tests/procurement.test.mjs"],
  ["--test","scripts/guest.test.mjs"],
  ["--test", "apps/skillforge-academy/tests/exchange.test.mjs"],
  ["--test", "packages/arbiter-kit/tests/arbiter-kit.test.mjs"],
  ["--test", "packages/catalog-kit/tests/catalog-kit.test.mjs"],
  ["--test", "packages/ag-ui-kit/tests/ag-ui-kit.test.mjs"],
  ["--test", "apps/skillforge-academy/tests/site.test.mjs"],
  ["--test", "apps/arbitermesh-desk/tests/site.test.mjs"],
];

let failed = false;
for (const args of suites) {
  const target = path.join(root, args[1]);
  try {
    const { access } = await import("node:fs/promises");
    await access(target);
  } catch {
    throw Error("Missing test suite "+target);
  }
  const code = await run(process.execPath, args);
  if (code !== 0) failed = true;
}

process.exit(failed ? 1 : 0);
