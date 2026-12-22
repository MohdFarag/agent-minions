import { execFile } from "node:child_process";
import {
  closeSync,
  existsSync,
  fstatSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  statSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { normalizeQuota } from "./validation.js";
import type { AgentInfo, AgentQuota, DelegationTask, QuotaWindow } from "../shared/types.js";

const execFileAsync = promisify(execFile);

export function parseAgyUsage(stdout: string): AgentQuota | null {
  const lines = stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const windows: QuotaWindow[] = [];
  for (const line of lines) {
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

  const pcts = windows
    .map((w) => w.remainingPct)
    .filter((p): p is number => typeof p === "number");
  const primaryRemainingPct = pcts.length > 0 ? Math.min(...pcts) : null;

  const summaryParts = windows
    .slice(0, 2)
    .map((w) => `${w.remainingPct}% ${w.label.split("·")[1]?.trim() || ""}`.trim());

  return {
    source: "cli",
    updatedAt: new Date().toISOString(),
    primaryRemainingPct,
    summary: summaryParts.join(" · "),
    windows,
  };
}

/**
 * Newest Codex rollout files. Sessions live under sessions/YYYY/MM/DD, so walking names in
 * descending order reaches the newest days first and the walk stops once it has enough,
 * instead of visiting every session ever recorded.
 */
function findRecentCodexSessionFiles(sessionsDir: string, limit = 8): string[] {
  if (!existsSync(sessionsDir)) return [];
  const found: Array<{ path: string; mtimeMs: number }> = [];

  const walk = (dir: string, depth: number) => {
    if (depth > 4 || found.length >= limit) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => (a.name < b.name ? 1 : a.name > b.name ? -1 : 0));
    for (const ent of entries) {
      const full = join(dir, ent.name);
      if (ent.isFile() && /^rollout-.*\.jsonl$/.test(ent.name)) {
        try {
          found.push({ path: full, mtimeMs: statSync(full).mtimeMs });
        } catch {
          // ignore
        }
      }
    }
    for (const ent of entries) {
      if (found.length >= limit) return;
      if (ent.isDirectory()) walk(join(dir, ent.name), depth + 1);
    }
  };

  walk(sessionsDir, 0);
  return found.sort((a, b) => b.mtimeMs - a.mtimeMs).map((f) => f.path);
}

function readFileTail(filePath: string, maxBytes = 128 * 1024): string {
  let fd: number | null = null;
  try {
    fd = openSync(filePath, "r");
    const size = fstatSync(fd).size;
    const start = Math.max(0, size - maxBytes);
    const len = size - start;
    if (len <= 0) return "";
    const buf = Buffer.alloc(len);
    readSync(fd, buf, 0, len, start);
    return buf.toString("utf8");
  } catch {
    return "";
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

export function readCodexQuota(hostHome: string, now: number = Date.now()): AgentQuota | null {
  const codexHome = process.env.CODEX_HOME || join(hostHome, ".codex");
  // The newest session may not have reported rate limits yet, so look a few sessions back.
  for (const file of findRecentCodexSessionFiles(join(codexHome, "sessions"))) {
    const quota = readCodexQuotaFromFile(file, now);
    if (quota) return quota;
  }
  return null;
}

function readCodexQuotaFromFile(filePath: string, now: number): AgentQuota | null {
  const tail = readFileTail(filePath, 128 * 1024);
  if (!tail) return null;

  const lines = tail.split(/\r?\n/).reverse();
  for (const line of lines) {
    if (!line.includes('"rate_limits"')) continue;
    const idx = line.indexOf('"rate_limits":');
    if (idx < 0) continue;

    // Extract balanced JSON object starting after `"rate_limits":`
    const sub = line.slice(idx + '"rate_limits":'.length).trim();
    if (!sub.startsWith("{")) continue;
    let depth = 0;
    let end = -1;
    for (let i = 0; i < sub.length; i++) {
      if (sub[i] === "{") depth += 1;
      else if (sub[i] === "}") {
        depth -= 1;
        if (depth === 0) {
          end = i + 1;
          break;
        }
      }
    }
    if (end <= 0) continue;

    try {
      const rl = JSON.parse(sub.slice(0, end)) as {
        primary?: { used_percent?: number; window_minutes?: number; resets_at?: number };
        secondary?: { used_percent?: number; window_minutes?: number; resets_at?: number } | null;
      };
      const windows: QuotaWindow[] = [];

      const pushWindow = (
        label: string,
        win?: { used_percent?: number; window_minutes?: number; resets_at?: number } | null,
      ) => {
        if (!win || typeof win.used_percent !== "number") return;
        const resetsAtMs =
          typeof win.resets_at === "number" && win.resets_at > 1_000_000_000
            ? win.resets_at * 1000
            : null;
        // Once the reset time has passed, the recorded usage is stale: the window is full again.
        const hasReset = resetsAtMs !== null && resetsAtMs <= now;
        const used = hasReset ? 0 : Math.max(0, Math.min(100, Math.round(win.used_percent)));
        const rem = 100 - used;
        const hrs = win.window_minutes ? Math.round(win.window_minutes / 60) : null;
        const resetsAt = resetsAtMs !== null && !hasReset ? new Date(resetsAtMs).toISOString() : null;
        windows.push({
          label: hrs ? `${hrs}h Window` : label,
          remainingPct: rem,
          usedPct: used,
          resetsAt,
        });
      };

      pushWindow("Primary", rl.primary);
      pushWindow("Secondary", rl.secondary);

      if (windows.length === 0) continue;
      // The tightest window is what limits work (e.g. weekly exhausted while 5h is fine).
      const tightest = windows.reduce((min, w) =>
        (w.remainingPct ?? 100) < (min.remainingPct ?? 100) ? w : min,
      );
      const primaryRemainingPct = tightest.remainingPct ?? null;
      return {
        source: "session",
        updatedAt: new Date().toISOString(),
        primaryRemainingPct,
        summary: `${primaryRemainingPct}% left (${tightest.label})`,
        windows,
      };
    } catch {
      // try older lines
    }
  }

  return null;
}

export function parseOpenCodeStats(stdout: string): AgentQuota | null {
  const clean = stdout.replace(/\x1b\[[0-9;]*m/g, "").trim();
  if (!clean) return null;

  const costMatch = clean.match(/\$\s*(\d+(?:\.\d+)?)/);
  const tokMatch = clean.match(/(\d+(?:\.\d+)?\s*[KMB]?)\s*(?:tokens?|tok)/i);
  const sessMatch = clean.match(/(\d+)\s+sessions?/i);

  const parts: string[] = [];
  if (tokMatch) parts.push(`${tokMatch[1].trim()} tok`);
  if (costMatch) parts.push(`$${costMatch[1]}`);
  if (sessMatch) parts.push(`${sessMatch[1]} sess`);

  const summary = parts.length > 0 ? parts.join(" · ") : clean.split(/\r?\n/)[0].slice(0, 48);
  return {
    source: "cli",
    updatedAt: new Date().toISOString(),
    primaryRemainingPct: null,
    summary,
    windows: [
      {
        label: "OpenCode Stats",
        remainingPct: null,
        detail: summary,
      },
    ],
  };
}

function formatCompactTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

export function buildClaudeQuota(tasks: DelegationTask[]): AgentQuota {
  const claudeTasks = tasks.filter((t) => t.agentId === "claude" && t.source !== "demo");
  let input = 0;
  let output = 0;
  let cache = 0;
  let cost = 0;

  for (const t of claudeTasks) {
    if (!t.tokenUsage) continue;
    input += t.tokenUsage.inputTokens || 0;
    output += t.tokenUsage.outputTokens || 0;
    cache += t.tokenUsage.cacheReadTokens || 0;
    cost += t.tokenUsage.costUsd || 0;
  }

  const totalTokens = input + output;
  const parts: string[] = [];
  if (totalTokens > 0) parts.push(`${formatCompactTokens(totalTokens)} tok`);
  if (cost > 0) parts.push(`$${cost.toFixed(2)}`);
  if (parts.length === 0) parts.push(`${claudeTasks.length} runs`);

  return {
    source: "runs",
    updatedAt: new Date().toISOString(),
    primaryRemainingPct: null,
    summary: `${parts.join(" · ")} · % N/A`,
    windows: [
      {
        label: "Tracked Usage",
        remainingPct: null,
        detail:
          totalTokens > 0
            ? `${formatCompactTokens(input)} in / ${formatCompactTokens(output)} out${cache > 0 ? ` (${formatCompactTokens(cache)} cache)` : ""}${cost > 0 ? ` · $${cost.toFixed(2)}` : ""}`
            : `${claudeTasks.length} tracked run(s) · CLI does not expose % left`,
      },
    ],
  };
}

export function buildRunBasedQuota(agentId: string, tasks: DelegationTask[]): AgentQuota {
  const agentTasks = tasks.filter((t) => t.agentId === agentId && t.source !== "demo");
  const now = Date.now();
  const last24h = agentTasks.filter((t) => now - Date.parse(t.startedAt) < 24 * 60 * 60 * 1000).length;

  return {
    source: "runs",
    updatedAt: new Date().toISOString(),
    primaryRemainingPct: null,
    summary: `${agentTasks.length} runs · quota N/A`,
    windows: [
      {
        label: "Activity (24h / Total)",
        remainingPct: null,
        detail: `${last24h} runs today · ${agentTasks.length} total (CLI exposes no remaining %)`,
      },
    ],
  };
}

export function readQuotaCacheFile(hostHome: string): Record<string, AgentQuota> {
  const candidates = [
    process.env.AGENT_MINIONS_DATA_DIR
      ? join(process.env.AGENT_MINIONS_DATA_DIR, "quota-cache.json")
      : "",
    join(hostHome, ".local", "share", "agent-minions", "quota-cache.json"),
  ].filter(Boolean);

  for (const path of candidates) {
    if (!existsSync(path)) continue;
    try {
      const raw = JSON.parse(readFileSync(path, "utf8")) as unknown;
      if (!raw || typeof raw !== "object") continue;
      const quotas: Record<string, AgentQuota> = {};
      for (const [agentId, value] of Object.entries(raw)) {
        const quota = normalizeQuota(value);
        if (quota) quotas[agentId] = quota;
      }
      return quotas;
    } catch {
      // ignore malformed cache
    }
  }
  return {};
}

async function tryExecStdout(binPath: string, args: string[], timeoutMs = 4500): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync(binPath, args, {
      timeout: timeoutMs,
      maxBuffer: 1024 * 256,
      env: { ...process.env, NO_COLOR: "1" },
    });
    return String(stdout || "");
  } catch {
    return null;
  }
}

export async function collectAllQuotas(options: {
  hostHome?: string;
  agents: AgentInfo[];
  tasks: DelegationTask[];
  pushedQuotas?: Map<string, AgentQuota>;
}): Promise<Map<string, AgentQuota>> {
  const hostHome = options.hostHome || process.env.AGENT_MINIONS_HOST_HOME || homedir();
  const cached = readQuotaCacheFile(hostHome);
  const result = new Map<string, AgentQuota>();

  const agyAgent = options.agents.find((a) => a.id === "agy");
  const opencodeAgent = options.agents.find((a) => a.id === "opencode");

  // 1. Live CLI probes when running directly on host (or writable home)
  const [agyOut, opencodeOut] = await Promise.all([
    agyAgent?.path ? tryExecStdout(agyAgent.path, ["usage"], 5000) : Promise.resolve(null),
    opencodeAgent?.path ? tryExecStdout(opencodeAgent.path, ["stats"], 4000) : Promise.resolve(null),
  ]);

  const liveAgy = agyOut ? parseAgyUsage(agyOut) : null;
  const liveOpenCode = opencodeOut ? parseOpenCodeStats(opencodeOut) : null;
  const codexSessionQuota = readCodexQuota(hostHome);

  for (const agent of options.agents) {
    const pushed = options.pushedQuotas?.get(agent.id);
    const fromCache = cached[agent.id];

    if (agent.id === "agy") {
      result.set(
        "agy",
        liveAgy || pushed || fromCache || buildRunBasedQuota("agy", options.tasks),
      );
    } else if (agent.id === "codex") {
      result.set(
        "codex",
        codexSessionQuota || pushed || fromCache || buildRunBasedQuota("codex", options.tasks),
      );
    } else if (agent.id === "opencode") {
      result.set(
        "opencode",
        liveOpenCode || pushed || fromCache || buildRunBasedQuota("opencode", options.tasks),
      );
    } else if (agent.id === "claude") {
      result.set("claude", pushed || fromCache || buildClaudeQuota(options.tasks));
    } else {
      result.set(agent.id, pushed || fromCache || buildRunBasedQuota(agent.id, options.tasks));
    }
  }

  return result;
}
