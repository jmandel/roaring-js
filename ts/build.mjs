#!/usr/bin/env node
/**
 * Builds the 100% Pure TypeScript Roaring Bitmap library into zero-dependency
 * CommonJS (`ts/dist/index.cjs`) and ESM (`ts/dist/index.mjs`) bundles using `bun build`.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const entry = path.join(__dirname, "src", "index.ts");
const distDir = path.join(__dirname, "dist");
const outCjs = path.join(distDir, "index.cjs");
const outMjs = path.join(distDir, "index.mjs");

fs.mkdirSync(distDir, { recursive: true });

const bunBin = fs.existsSync("/usr/bin/bun") ? "/usr/bin/bun" : "bun";

execFileSync(
  bunBin,
  [
    "build",
    entry,
    "--target=node",
    "--format=cjs",
    `--outfile=${outCjs}`,
  ],
  { stdio: "inherit" },
);

// Ensure `module.exports` exposes the exact `roaring` namespace object with proper
// descriptors (`default === module.exports`, `__esModule: true`, non-writable formats, etc.)
const cjsSrc = fs.readFileSync(outCjs, "utf8");
fs.writeFileSync(
  outCjs,
  cjsSrc +
    "\nif (typeof module !== 'undefined' && module.exports && module.exports.default) {\n" +
    "  module.exports = module.exports.default;\n" +
    "}\n",
  "utf8",
);

execFileSync(
  bunBin,
  [
    "build",
    entry,
    "--target=node",
    "--format=esm",
    `--outfile=${outMjs}`,
  ],
  { stdio: "inherit" },
);

const cjsSize = (fs.statSync(outCjs).size / 1024).toFixed(1);
const mjsSize = (fs.statSync(outMjs).size / 1024).toFixed(1);
console.log(
  `Built ts/dist/index.cjs (${cjsSize} KiB) and ts/dist/index.mjs (${mjsSize} KiB)`,
);
