// Bundles the TypeScript tests with esbuild and runs them with node:test.
import { spawn } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { styles } from "../build.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
// Inside node_modules, so the bundles still resolve happy-dom.
const out = await mkdtemp(path.join(here, "../../node_modules/.widget-test-"));
const files = (await readdir(here)).filter((f) => f.endsWith(".test.ts"));
let code = 1;
try {
  await build({
    entryPoints: files.map((f) => path.join(here, f)),
    outdir: out,
    outExtension: { ".js": ".mjs" },
    bundle: true,
    format: "esm",
    platform: "node",
    packages: "external",
    sourcemap: "inline",
    plugins: [styles],
  });
  const tests = files.map((f) => path.join(out, f.replace(/\.ts$/, ".mjs")));
  const child = spawn(process.execPath, ["--enable-source-maps", "--test", ...tests], { stdio: "inherit" });
  code = await new Promise((resolve) => child.on("exit", resolve));
} finally {
  await rm(out, { recursive: true, force: true });
}
process.exit(code ?? 1);
