#!/usr/bin/env node
/**
 * Host-side quota sync helper for Agent Minions.
 * Probes CLIs that only run cleanly on the host (e.g. `agy usage`, `opencode stats`),
 * caches them to ~/.local/share/agent-minions/quota-cache.json, and pushes them to
 * the running Agent Minions server (`POST /api/quota`).
 */
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const home = homedir();
const url = (process.env.AGENT_MINIONS_URL || "http://127.0.0.1:4747").replace(/\/+$/, "");
const cacheDir =
  process.env.AGENT_MINIONS_DATA_DIR || join(home, ".local", "share", "agent-minions");
const cachePath = join(cacheDir, "quota-cache.json");

function parseAgyUsage(stdout) {
  const windows = [];
  for (const line of stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const cols = line.split("\t").map((c) => c.trim());
    if (cols.length < 3) continue;
    const pctMatch = cols[2].match(/(\d+(?:\.\d+)?)\s*%/);
    if (!pctMatch) continue;
    const remainingPct = Math.max(0, Math.min(100, Math.round(Number(pctMatch[1]))));
    const modelGroup = cols[0].replace(/\s+models?$/i, "");
    const winShort = /five\s*hour/i.test(cols[1])
      ? "5h"
      : /weekly/i.test(cols[1])
        ? "Weekly"
        : cols[1];
    const resetsAt =
      cols[3] && !cols[3].startsWith("1970-") && !Number.isNaN(Date.parse(cols[3]))
        ? cols[3]
        : null;
    windows.push({
      label: `${modelGroup} · ${winShort}`,
      remainingPct,
      usedPct: 100 - remainingPct,
      resetsAt,
    });
  }
  if (windows.length === 0) return null;
  const primaryRemainingPct = Math.min(...windows.map((w) => w.remainingPct));
  const summary = windows
    .slice(0, 2)
    .map((w) => `${w.remainingPct}% ${w.label.split("·")[1]?.trim() || ""}`.trim())
    .join(" · ");
  return {
    source: "cli",
    updatedAt: new Date().toISOString(),
    primaryRemainingPct,
    summary,
    windows,
  };
}

function parseOpenCodeStats(stdout) {
  const clean = stdout.replace(/\x1b\[[0-9;]*m/g, "").trim();
  if (!clean) return null;
  const costMatch = clean.match(/\$\s*(\d+(?:\.\d+)?)/);
  const tokMatch = clean.match(/(\d+(?:\.\d+)?\s*[KMB]?)\s*(?:tokens?|tok)/i);
  const sessMatch = clean.match(/(\d+)\s+sessions?/i);
  const parts = [];
  if (tokMatch) parts.push(`${tokMatch[1].trim()} tok`);
  if (costMatch) parts.push(`$${costMatch[1]}`);
  if (sessMatch) parts.push(`${sessMatch[1]} sess`);
  const summary = parts.length > 0 ? parts.join(" · ") : clean.split(/\r?\n/)[0].slice(0, 48);
  return {
    source: "cli",
    updatedAt: new Date().toISOString(),
    primaryRemainingPct: null,
    summary,
    windows: [{ label: "OpenCode Stats", remainingPct: null, detail: summary }],
  };
}

async function runBin(candidates, args) {
  for (const bin of candidates) {
    try {
      const { stdout } = await execFileAsync(bin, args, {
        timeout: 8000,
        maxBuffer: 1024 * 256,
        env: { ...process.env, NO_COLOR: "1" },
      });
      return String(stdout || "");
    } catch {
      // try next candidate
    }
  }
  return null;
}

const quotas = {};

const agyOut = await runBin(
  ["agy", join(home, ".gemini", "bin", "agy")],
  ["usage"],
);
if (agyOut) {
  const parsed = parseAgyUsage(agyOut);
  if (parsed) quotas.agy = parsed;
}

const opencodeOut = await runBin(
  ["opencode", join(home, ".opencode", "bin", "opencode")],
  ["stats"],
);
if (opencodeOut) {
  const parsed = parseOpenCodeStats(opencodeOut);
  if (parsed) quotas.opencode = parsed;
}

if (Object.keys(quotas).length > 0) {
  if (!existsSync(cacheDir)) mkdirSync(cacheDir, { recursive: true });
  writeFileSync(cachePath, `${JSON.stringify(quotas, null, 2)}\n`, "utf8");

  try {
    await fetch(`${url}/api/quota`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ quotas }),
      signal: AbortSignal.timeout(2000),
    });
  } catch {
    // Server offline; quota-cache.json will be picked up when it starts
  }
}

console.log(JSON.stringify({ synced: Object.keys(quotas), cachePath }));
