// The standalone server needs the public files and static assets next to it.
import { cpSync, existsSync } from "node:fs";

const target = ".next/standalone";
if (existsSync(target)) {
  cpSync("public", `${target}/public`, { recursive: true });
  cpSync(".next/static", `${target}/.next/static`, { recursive: true });
}
