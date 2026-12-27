// Northstar Perp Ballast — offline sandbox entrypoint.
// The live bot runs outside the sandbox; here we only hand the signed
// bind receipt (PREDICTED.json) to the grader, byte for byte.
// Search order: MAKEFUN_BOT_DIR, /bot, this file's directory, then cwd.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const candidates: string[] = [];
if (process.env.MAKEFUN_BOT_DIR) candidates.push(join(process.env.MAKEFUN_BOT_DIR, "PREDICTED.json"));
candidates.push("/bot/PREDICTED.json", join(here, "PREDICTED.json"), join(process.cwd(), "PREDICTED.json"));

const source = candidates.find((p) => existsSync(p));
if (!source) {
  console.error("PREDICTED.json not found in MAKEFUN_BOT_DIR, /bot, entry dir, or cwd");
  process.exit(1);
}
const outDir = resolve(process.env.MAKEFUN_OUTPUT_DIR || "/output");
mkdirSync(outDir, { recursive: true });
copyFileSync(source, join(outDir, "PREDICTED.json"));
console.log(`copied PREDICTED.json from ${source} to ${join(outDir, "PREDICTED.json")}`);
