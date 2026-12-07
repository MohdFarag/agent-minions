#!/usr/bin/env node
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = dirname(__dirname);
const distEntry = join(rootDir, "dist", "server", "index.js");

if (!existsSync(distEntry)) {
  console.error("agent-minions: build artifacts missing. Run `npm run build` first.");
  process.exit(1);
}

await import(pathToFileURL(distEntry).href);
