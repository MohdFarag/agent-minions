import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { TaskActivity, TaskStatus } from "../shared/types.js";

export interface ParsedRelayArtifact {
  artifactDir: string;
  agentId: string | null;
  parentHint: string | null;
  lane: string | null;
  model: string | null;
  effort: string | null;
  workdir: string | null;
  status: TaskStatus;
  activity: TaskActivity;
  briefSummary: string;
  briefFull: string | null;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  exitCode: number | null;
  touchedFiles: string[];
  finalMessage: string | null;
  errorMessage: string | null;
  recentLogs: string[];
}

const KNOWN_ORCHESTRATORS = new Set(["kiro", "claude", "codex", "agy", "opencode", "copilot"]);

function safeReadText(filePath: string, maxBytes = 64 * 1024): string | null {
  try {
    if (!existsSync(filePath)) return null;
    const raw = readFileSync(filePath, "utf8");
    return raw.length > maxBytes ? raw.slice(-maxBytes) : raw;
  } catch {
    return null;
  }
}

export function summarizeBrief(raw: string | null): string {
  if (!raw) return "Delegated task";
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.replace(/^#+\s*/, "").replace(/<\/?[a-zA-Z0-9_-]+>/g, "").trim())
    .filter((l) => l.length > 0 && !l.startsWith("---"));
  const first = lines[0] || "Delegated task";
  return first.length > 110 ? `${first.slice(0, 107)}...` : first;
}

export function inferActivityFromText(text: string): TaskActivity {
  const tail = text.slice(-4000);
  if (/(Edit|Write|str_replace|apply_patch|write_file|create_file|update_file)/i.test(tail)) {
    return "typing";
  }
  if (/(Bash|shell|command|run_command|exec|npm test|pytest|vitest|cargo test)/i.test(tail)) {
    return "shell";
  }
  if (/(Read|Glob|Grep|read_file|grep_search|search_files|list_dir)/i.test(tail)) {
    return "reading";
  }
  return "thinking";
}

export function parseEventsJsonlTail(content: string | null): {
  logs: string[];
  activity: TaskActivity;
} {
  if (!content) return { logs: [], activity: "thinking" };
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const tailLines = lines.slice(-30);
  const formatted: string[] = [];

  for (const line of tailLines) {
    try {
      const obj = JSON.parse(line) as Record<string, unknown>;
      const type = typeof obj.type === "string" ? obj.type : "";
      if (type === "assistant" && obj.message && typeof obj.message === "object") {
        const msg = obj.message as { content?: Array<{ type?: string; name?: string; text?: string }> };
        if (Array.isArray(msg.content)) {
          for (const part of msg.content) {
            if (part.type === "tool_use" && part.name) {
              formatted.push(`[tool] ${part.name}`);
            } else if (part.type === "text" && part.text) {
              formatted.push(part.text.split(/\r?\n/)[0].slice(0, 160));
            }
          }
          continue;
        }
      }
      if (typeof obj.tool === "string") {
        formatted.push(`[tool] ${obj.tool}`);
        continue;
      }
      if (typeof obj.text === "string") {
        formatted.push(obj.text.slice(0, 160));
        continue;
      }
      if (typeof obj.error === "string") {
        formatted.push(`[error] ${obj.error}`);
        continue;
      }
      if (type) {
        formatted.push(`[${type}]`);
        continue;
      }
    } catch {
      // Plain text log line
    }
    formatted.push(line.slice(0, 180));
  }

  const combined = tailLines.join("\n");
  return {
    logs: formatted.slice(-25),
    activity: inferActivityFromText(combined),
  };
}

function cleanPorcelainPath(entry: string): string {
  return entry.replace(/^\s*[MADRCU?!]{1,2}\s+/, "").trim();
}

function parseKiroChangedFiles(before: string | null, after: string | null): string[] {
  if (!after) return [];
  const beforeSet = new Set(
    (before || "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean),
  );
  const files: string[] = [];
  for (const line of after.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (!beforeSet.has(trimmed)) {
      const filePart = cleanPorcelainPath(trimmed);
      if (filePart) files.push(filePart);
    }
  }
  return files;
}

function mapResultStatus(rawStatus: unknown): TaskStatus {
  const s = String(rawStatus || "").toLowerCase();
  if (s === "completed") return "completed";
  if (s === "timeout" || s === "timed_out") return "timeout";
  if (s === "stalled") return "stalled";
  if (s.endsWith("_unavailable") || s === "unavailable") return "unavailable";
  return "failed";
}

function normalizeToolName(raw: string): string | null {
  const low = raw.trim().toLowerCase();
  if (!low) return null;
  if (low === "antigravity") return "agy";
  if (low === "kiro-cli") return "kiro";
  return low;
}

function inferAgentFromResult(result: Record<string, unknown>, dirName: string): string | null {
  if (typeof result.tool === "string") {
    const normalized = normalizeToolName(result.tool);
    if (normalized) return normalized;
  }
  if (typeof result.claudeVersion === "string" || result.status === "claude_unavailable") return "claude";
  if (typeof result.codexVersion === "string" || result.status === "codex_unavailable") return "codex";
  if (typeof result.agyVersion === "string" || result.status === "agy_unavailable") return "agy";
  if (typeof result.opencodeVersion === "string" || result.status === "opencode_unavailable") return "opencode";
  if (typeof result.copilotVersion === "string" || result.status === "copilot_unavailable") return "copilot";
  if (
    dirName.startsWith("kiro-delegate-") ||
    result.status === "kiro_unavailable" ||
    "gitStatusBefore" in result
  ) {
    return "kiro";
  }
  return null;
}

function inferParentHint(workdir: string | null, agentId: string | null): string | null {
  if (!workdir) return null;
  const base = basename(workdir).toLowerCase();
  if (KNOWN_ORCHESTRATORS.has(base) && base !== agentId) {
    return base;
  }
  return null;
}

export function parseRelayArtifactDir(dirPath: string): ParsedRelayArtifact | null {
  if (!existsSync(dirPath)) return null;
  let dirStat;
  try {
    dirStat = statSync(dirPath);
    if (!dirStat.isDirectory()) return null;
  } catch {
    return null;
  }

  let canonicalDir = dirPath;
  try {
    canonicalDir = realpathSync(dirPath);
  } catch {
    // keep dirPath
  }

  const dirName = basename(canonicalDir);
  const briefRaw = safeReadText(join(canonicalDir, "brief.txt"), 16 * 1024);
  const eventsRaw =
    safeReadText(join(canonicalDir, "events.jsonl")) ??
    safeReadText(join(canonicalDir, "agy.log")) ??
    safeReadText(join(canonicalDir, "stdout.log"));
  const stderrRaw =
    safeReadText(join(canonicalDir, "stderr.txt"), 16 * 1024) ??
    safeReadText(join(canonicalDir, "stderr.log"), 16 * 1024);
  const resultRaw = safeReadText(join(canonicalDir, "result.json"), 128 * 1024);

  const parsedTail = parseEventsJsonlTail(eventsRaw);
  const stderrLines = stderrRaw
    ? stderrRaw
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(-8)
    : [];

  let result: Record<string, unknown> | null = null;
  if (resultRaw) {
    try {
      result = JSON.parse(resultRaw) as Record<string, unknown>;
    } catch {
      result = null;
    }
  }

  if (result) {
    const status = mapResultStatus(result.status);
    const agentId = inferAgentFromResult(result, dirName);
    const workdir = typeof result.workdir === "string" ? result.workdir : null;
    const parentHint = inferParentHint(workdir, agentId);

    const startedAt =
      typeof result.startedAt === "string"
        ? result.startedAt
        : dirStat.birthtime.toISOString();
    const finishedAt =
      typeof result.finishedAt === "string"
        ? result.finishedAt
        : new Date(dirStat.mtimeMs).toISOString();
    const durationMs = Math.max(0, Date.parse(finishedAt) - Date.parse(startedAt)) || null;

    let touchedFiles: string[] = [];
    if (Array.isArray(result.touchedFiles)) {
      touchedFiles = result.touchedFiles
        .filter((f): f is string => typeof f === "string")
        .map(cleanPorcelainPath)
        .filter(Boolean);
    } else if (typeof result.gitStatusAfter === "string") {
      touchedFiles = parseKiroChangedFiles(
        typeof result.gitStatusBefore === "string" ? result.gitStatusBefore : null,
        result.gitStatusAfter,
      );
    }

    const tailFromResult = Array.isArray(result.stderrTail)
      ? result.stderrTail.filter((x): x is string => typeof x === "string")
      : [];

    const errorMessage =
      typeof result.error === "string" && result.error
        ? result.error
        : status !== "completed"
          ? tailFromResult.slice(-3).join("\n") ||
            stderrLines.slice(-3).join("\n") ||
            `Exited with status ${String(result.status)}${typeof result.exitCode === "number" ? ` (exit ${result.exitCode})` : ""}`
          : null;

    const finalMessage =
      typeof result.finalMessage === "string" && result.finalMessage.trim()
        ? result.finalMessage.trim()
        : safeReadText(join(canonicalDir, "final.txt"), 16 * 1024);

    return {
      artifactDir: canonicalDir,
      agentId,
      parentHint,
      lane: typeof result.lane === "string" ? result.lane : null,
      model: typeof result.model === "string" ? result.model : null,
      effort:
        typeof result.effort === "string"
          ? result.effort
          : typeof result.variant === "string"
            ? result.variant
            : null,
      workdir,
      status,
      activity: status === "running" ? parsedTail.activity : "idle",
      briefSummary: summarizeBrief(briefRaw),
      briefFull: briefRaw ? briefRaw.slice(0, 12000) : null,
      startedAt,
      finishedAt,
      durationMs,
      exitCode: typeof result.exitCode === "number" ? result.exitCode : null,
      touchedFiles,
      finalMessage: finalMessage ? finalMessage.slice(0, 8000) : null,
      errorMessage,
      recentLogs: parsedTail.logs.length > 0 ? parsedTail.logs : stderrLines,
    };
  }

  // Still running (or crashed before result.json)
  let inferredAgent: string | null = dirName.startsWith("kiro-delegate-") ? "kiro" : null;
  if (!inferredAgent && existsSync(join(canonicalDir, "agy.log"))) {
    inferredAgent = "agy";
  }

  return {
    artifactDir: canonicalDir,
    agentId: inferredAgent,
    parentHint: null,
    lane: null,
    model: null,
    effort: null,
    workdir: null,
    status: "running",
    activity: parsedTail.activity,
    briefSummary: summarizeBrief(briefRaw),
    briefFull: briefRaw ? briefRaw.slice(0, 12000) : null,
    startedAt: dirStat.birthtime.toISOString(),
    finishedAt: null,
    durationMs: null,
    exitCode: null,
    touchedFiles: [],
    finalMessage: null,
    errorMessage: null,
    recentLogs: parsedTail.logs.length > 0 ? parsedTail.logs : stderrLines,
  };
}

function isRunArtifactDir(dirPath: string): boolean {
  if (existsSync(join(dirPath, "result.json"))) return true;
  const hasBrief = existsSync(join(dirPath, "brief.txt"));
  const hasLog =
    existsSync(join(dirPath, "agy.log")) ||
    existsSync(join(dirPath, "events.jsonl")) ||
    existsSync(join(dirPath, "stdout.log"));
  return hasBrief && hasLog;
}

export function scanWorkspaceTaskDirs(workspaceDirs: string[]): string[] {
  const discovered = new Set<string>();

  const walk = (dir: string, depth: number) => {
    if (depth > 3 || !existsSync(dir)) return;
    if (isRunArtifactDir(dir)) {
      try {
        discovered.add(realpathSync(dir));
      } catch {
        discovered.add(dir);
      }
      return;
    }
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      if (ent.name === "node_modules" || ent.name === ".git") continue;
      walk(join(dir, ent.name), depth + 1);
    }
  };

  for (const ws of workspaceDirs) {
    if (!ws) continue;
    for (const sub of [".agents/tasks", ".agents/runs"]) {
      const candidate = join(ws, sub);
      if (existsSync(candidate)) {
        walk(candidate, 0);
      }
    }
  }

  return Array.from(discovered);
}

export function scanRelayArtifacts(
  baseTmpDir: string = tmpdir(),
  extraDirs: string[] = [],
  maxAgeMs = 48 * 60 * 60 * 1000,
  workspaceDirs: string[] = [],
): ParsedRelayArtifact[] {
  const dirs = new Set<string>();
  const now = Date.now();

  const addDir = (p: string) => {
    if (!p || !existsSync(p)) return;
    try {
      dirs.add(realpathSync(p));
    } catch {
      dirs.add(p);
    }
  };

  const relayRoot = join(baseTmpDir, "delegate-relay");
  if (existsSync(relayRoot)) {
    try {
      for (const entry of readdirSync(relayRoot)) {
        addDir(join(relayRoot, entry));
      }
    } catch {
      // ignore unreadable temp dir
    }
  }

  try {
    for (const entry of readdirSync(baseTmpDir)) {
      if (entry.startsWith("kiro-delegate-")) {
        addDir(join(baseTmpDir, entry));
      }
    }
  } catch {
    // ignore
  }

  for (const extra of extraDirs) {
    addDir(extra);
  }

  for (const wsRunDir of scanWorkspaceTaskDirs(workspaceDirs)) {
    addDir(wsRunDir);
  }

  const results: ParsedRelayArtifact[] = [];
  for (const dir of dirs) {
    try {
      const st = statSync(dir);
      if (now - st.mtimeMs > maxAgeMs) continue;
    } catch {
      continue;
    }
    const parsed = parseRelayArtifactDir(dir);
    if (parsed) {
      results.push(parsed);
    }
  }

  results.sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  return results;
}
