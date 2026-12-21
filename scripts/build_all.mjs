import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const builder = path.join(root, "tools", "agentify", "scripts", "build_network.mjs");
const isCheck = process.argv.includes("--check");

const targets = [
  {
    name: "skillforge-academy",
    hocon: path.join(root, "apps", "skillforge-academy", "skillforge_academy.hocon"),
    manifest: path.join(root, "apps", "skillforge-academy", "agent-manifest.json"),
  },
  {
    name: "arbitermesh-desk",
    hocon: path.join(root, "apps", "arbitermesh-desk", "arbitermesh_desk.hocon"),
    manifest: path.join(root, "apps", "arbitermesh-desk", "agent-manifest.json"),
  },
];

function runNode(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { cwd: root, stdio: "inherit", shell: false });
    child.on("close", (code) => resolve(code ?? 1));
  });
}

let failed = false;
for (const target of targets) {
  console.log(`\n=== Building ${target.name} ${isCheck ? "(--check)" : ""} ===`);
  const args = [builder, target.hocon, "--manifest", target.manifest];
  if (isCheck) args.push("--check");
  const code = await runNode(args);
  if (code !== 0) failed = true;
}

process.exit(failed ? 1 : 0);
