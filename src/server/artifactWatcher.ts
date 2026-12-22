import {
  closeSync,
  existsSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  realpathSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { ChatTurn, TaskActivity, TaskStatus, TokenUsage } from "../shared/types.js";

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
  chatTurns: ChatTurn[];
  tokenUsage: TokenUsage | null;
  /** Latest change to any file in the run directory (epoch ms). */
  lastActivityMs?: number;
}

/**
 * When the run started, for directories without a recorded start time. Some filesystems
 * (overlay, NFS) report no birth time (0), so fall back to the oldest file in the directory.
 */
function runStartMs(dirPath: string, dirStat: { birthtimeMs: number; mtimeMs: number }): number {
  if (dirStat.birthtimeMs > 0) return dirStat.birthtimeMs;
  let oldest = dirStat.mtimeMs;
  for (const name of ARTIFACT_FILES) {
    try {
      oldest = Math.min(oldest, statSync(join(dirPath, name)).mtimeMs);
    } catch {
      // missing file
    }
  }
  return oldest;
}

function lastActivityMs(dirPath: string, dirMtimeMs: number): number {
  let latest = dirMtimeMs;
  for (const name of ARTIFACT_FILES) {
    try {
      latest = Math.max(latest, statSync(join(dirPath, name)).mtimeMs);
    } catch {
      // missing file
    }
  }
  return latest;
}

const KNOWN_ORCHESTRATORS = new Set(["kiro", "claude", "codex", "agy", "opencode", "copilot"]);

const AGY_GLOG_NOISE_RE =
  /^[IWEF]\d{4}\s+\d{2}:\d{2}:\d{2}\.\d+\s+\d+\s+(resolver\.go|server\.go|cache\.go|store_client\.go|manager\.go|auth_store\.go|defaults\.go|model_configs\.go|errorreport\.go|workflow_python\.go|work_efficiently_override\.go|main\.go):/;

/**
 * Reads at most maxBytes of a file without loading the rest: the end of the file by default
 * (logs), or the start with from: "head" (briefs, whose first lines are the summary).
 */
function safeReadText(
  filePath: string,
  maxBytes = 64 * 1024,
  from: "head" | "tail" = "tail",
): string | null {
  let fd: number | null = null;
  try {
    if (!existsSync(filePath)) return null;
    const size = statSync(filePath).size;
    if (size <= maxBytes) return readFileSync(filePath, "utf8");
    fd = openSync(filePath, "r");
    const buf = Buffer.alloc(maxBytes);
    const position = from === "head" ? 0 : size - maxBytes;
    const read = readSync(fd, buf, 0, maxBytes, position);
    let text = buf.subarray(0, read).toString("utf8");
    if (from === "tail") {
      // Drop the partial first line (and any split UTF-8 character) left by the cut.
      const nl = text.indexOf("\n");
      if (nl >= 0) text = text.slice(nl + 1);
    }
    return text;
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        // ignore
      }
    }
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

function formatToolTarget(input: unknown): string {
  if (!input || typeof input !== "object") return "";
  const rec = input as Record<string, unknown>;
  const target =
    rec.file_path ??
    rec.path ??
    rec.command ??
    rec.pattern ??
    rec.query ??
    rec.url ??
    null;
  if (typeof target !== "string" || !target.trim()) return "";
  const clean = target.trim().split(/\r?\n/)[0];
  return clean.length > 90 ? `${clean.slice(0, 87)}...` : clean;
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

export function parseChatTurns(params: {
  briefFull?: string | null;
  eventsRaw?: string | null;
  finalMessage?: string | null;
  errorMessage?: string | null;
  agentId?: string | null;
  parentAgentId?: string | null;
  status?: TaskStatus;
}): ChatTurn[] {
  const turns: ChatTurn[] = [];
  let seq = 0;
  const nextId = () => `turn-${++seq}`;

  if (params.briefFull) {
    const cleanedBrief = params.briefFull
      .replace(/^\s*<\/?[a-zA-Z0-9_-]+>\s*$/gm, "")
      .trim();
    if (cleanedBrief) {
      turns.push({
        id: nextId(),
        role: "prompt",
        title: params.parentAgentId
          ? `${params.parentAgentId} → ${params.agentId || "worker"}`
          : "Delegation Brief",
        content: cleanedBrief.length > 1200 ? `${cleanedBrief.slice(0, 1197)}...` : cleanedBrief,
      });
    }
  }

  if (params.eventsRaw) {
    const lines = params.eventsRaw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(-120);

    for (const line of lines) {
      if (line.startsWith("{")) {
        try {
          const obj = JSON.parse(line) as Record<string, unknown>;
          const type = typeof obj.type === "string" ? obj.type : "";
          const subtype = typeof obj.subtype === "string" ? obj.subtype : "";

          // Skip noisy hook startup/response chatter
          if (type === "system" && (subtype === "hook_started" || subtype === "hook_response")) {
            continue;
          }

          if (type === "assistant" && obj.message && typeof obj.message === "object") {
            const msg = obj.message as {
              content?: Array<{ type?: string; name?: string; text?: string; input?: unknown }>;
            };
            if (Array.isArray(msg.content)) {
              for (const part of msg.content) {
                if (part.type === "tool_use" && part.name) {
                  const target = formatToolTarget(part.input);
                  turns.push({
                    id: nextId(),
                    role: "tool",
                    toolName: part.name,
                    content: target || part.name,
                  });
                } else if (part.type === "text" && part.text && part.text.trim()) {
                  const txt = part.text.trim();
                  turns.push({
                    id: nextId(),
                    role: "assistant",
                    content: txt.length > 900 ? `${txt.slice(0, 897)}...` : txt,
                  });
                }
              }
            }
            continue;
          }

          if (typeof obj.tool === "string") {
            const target = formatToolTarget(obj.input ?? obj.args);
            turns.push({
              id: nextId(),
              role: "tool",
              toolName: obj.tool,
              content: target || obj.tool,
            });
            continue;
          }

          if (typeof obj.text === "string" && obj.text.trim()) {
            turns.push({
              id: nextId(),
              role: "assistant",
              content: obj.text.trim().slice(0, 900),
            });
            continue;
          }

          if (typeof obj.error === "string" && obj.error.trim()) {
            turns.push({
              id: nextId(),
              role: "error",
              content: obj.error.trim(),
            });
            continue;
          }

          continue;
        } catch {
          // Fall through to plain line handling
        }
      }

      // Filter Go glog startup boilerplate from agy.log
      if (AGY_GLOG_NOISE_RE.test(line)) {
        continue;
      }

      if (/^\[tool\]/i.test(line)) {
        const rest = line.replace(/^\[tool\]\s*/i, "").trim();
        const [toolName, ...parts] = rest.split(/\s+/);
        turns.push({
          id: nextId(),
          role: "tool",
          toolName: toolName || "tool",
          content: parts.join(" ") || toolName || rest,
        });
      } else if (/^\[(error|stderr|watchdog)\]/i.test(line)) {
        turns.push({
          id: nextId(),
          role: "error",
          content: line.replace(/^\[(error|stderr|watchdog)\]\s*/i, "").trim(),
        });
      } else if (line.length > 0 && !/^ERROR: logging before google\.Init/i.test(line)) {
        turns.push({
          id: nextId(),
          role: "assistant",
          content: line.slice(0, 320),
        });
      }
    }
  }

  if (params.finalMessage && params.finalMessage.trim()) {
    const finalLines = params.finalMessage
      .trim()
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const lastAssistant = [...turns].reverse().find((t) => t.role === "assistant");
    const joined = finalLines.join("\n");
    if (!lastAssistant || lastAssistant.content !== joined) {
      for (const fl of finalLines.slice(-6)) {
        if (lastAssistant && lastAssistant.content === fl) continue;
        turns.push({
          id: nextId(),
          role: "assistant",
          content: fl.length > 900 ? `${fl.slice(0, 897)}...` : fl,
        });
      }
    }
  }

  if (params.errorMessage && params.errorMessage.trim()) {
    const errText = params.errorMessage.trim();
    const lastErr = [...turns].reverse().find((t) => t.role === "error");
    if (!lastErr || lastErr.content !== errText) {
      turns.push({
        id: nextId(),
        role: "error",
        content: errText,
      });
    }
  }

  // Keep prompt turn + latest 39 turns if over 40
  if (turns.length > 40) {
    const hasPrompt = turns[0]?.role === "prompt";
    return hasPrompt ? [turns[0], ...turns.slice(-39)] : turns.slice(-40);
  }
  return turns;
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

function parseTokenUsage(result: Record<string, unknown>): TokenUsage | null {
  const usage = result.usage as Record<string, unknown> | undefined;
  const cost =
    typeof result.total_cost_usd === "number"
      ? result.total_cost_usd
      : typeof result.cost === "number"
        ? result.cost
        : null;

  if (!usage || typeof usage !== "object") {
    if (cost !== null) {
      return { inputTokens: 0, outputTokens: 0, costUsd: cost };
    }
    return null;
  }

  const inputTokens = Number(usage.input_tokens ?? usage.inputTokens ?? 0) || 0;
  const outputTokens = Number(usage.output_tokens ?? usage.outputTokens ?? 0) || 0;
  const cacheReadTokens =
    Number(usage.cache_read_input_tokens ?? usage.cacheReadTokens ?? 0) || 0;

  if (inputTokens === 0 && outputTokens === 0 && cacheReadTokens === 0 && cost === null) {
    return null;
  }
  return {
    inputTokens,
    outputTokens,
    cacheReadTokens: cacheReadTokens || undefined,
    costUsd: cost,
  };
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
  const briefRaw = safeReadText(join(canonicalDir, "brief.txt"), 16 * 1024, "head");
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
        : new Date(runStartMs(canonicalDir, dirStat)).toISOString();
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

    const finalMessageRaw =
      typeof result.finalMessage === "string" && result.finalMessage.trim()
        ? result.finalMessage.trim()
        : safeReadText(join(canonicalDir, "final.txt"), 16 * 1024);
    const finalMessage = finalMessageRaw ? finalMessageRaw.slice(0, 8000) : null;
    const briefFull = briefRaw ? briefRaw.slice(0, 12000) : null;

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
      briefFull,
      startedAt,
      finishedAt,
      durationMs,
      exitCode: typeof result.exitCode === "number" ? result.exitCode : null,
      touchedFiles,
      finalMessage,
      errorMessage,
      recentLogs: parsedTail.logs.length > 0 ? parsedTail.logs : stderrLines,
      chatTurns: parseChatTurns({
        briefFull,
        eventsRaw,
        finalMessage,
        errorMessage,
        agentId,
        parentAgentId: parentHint,
        status,
      }),
      tokenUsage: parseTokenUsage(result),
    };
  }

  // Still running (or crashed before result.json)
  let inferredAgent: string | null = dirName.startsWith("kiro-delegate-") ? "kiro" : null;
  if (!inferredAgent && existsSync(join(canonicalDir, "agy.log"))) {
    inferredAgent = "agy";
  }

  const briefFull = briefRaw ? briefRaw.slice(0, 12000) : null;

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
    briefFull,
    startedAt: new Date(runStartMs(canonicalDir, dirStat)).toISOString(),
    finishedAt: null,
    durationMs: null,
    exitCode: null,
    touchedFiles: [],
    finalMessage: null,
    errorMessage: null,
    recentLogs: parsedTail.logs.length > 0 ? parsedTail.logs : stderrLines,
    chatTurns: parseChatTurns({
      briefFull,
      eventsRaw,
      agentId: inferredAgent,
      status: "running",
    }),
    tokenUsage: null,
    lastActivityMs: lastActivityMs(canonicalDir, dirStat.mtimeMs),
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

const ARTIFACT_FILES = [
  "brief.txt",
  "events.jsonl",
  "agy.log",
  "stdout.log",
  "stderr.txt",
  "stderr.log",
  "result.json",
  "final.txt",
];
const parseCache = new Map<string, { sig: string; parsed: ParsedRelayArtifact | null }>();

/** Skips re-parsing a run directory whose files have not changed since the last scan. */
function parseRelayArtifactDirCached(dir: string): ParsedRelayArtifact | null {
  const parts: string[] = [];
  for (const name of ARTIFACT_FILES) {
    try {
      const st = statSync(join(dir, name));
      parts.push(`${name}:${st.size}:${st.mtimeMs}`);
    } catch {
      parts.push(`${name}:-`);
    }
  }
  const sig = parts.join("|");
  const cached = parseCache.get(dir);
  if (cached && cached.sig === sig) return cached.parsed;
  const parsed = parseRelayArtifactDir(dir);
  parseCache.set(dir, { sig, parsed });
  return parsed;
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
    const parsed = parseRelayArtifactDirCached(dir);
    if (parsed) {
      results.push(parsed);
    }
  }

  for (const key of parseCache.keys()) {
    if (!dirs.has(key)) parseCache.delete(key);
  }

  results.sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  return results;
}
