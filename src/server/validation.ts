import type {
  AgentQuota,
  AgentState,
  ChatTurn,
  DelegationTask,
  QuotaWindow,
  TaskActivity,
  TaskStatus,
} from "../shared/types.js";
import type { StarStatusPayload, StructuredEventPayload } from "./store.js";

/** The request body does not have the shape the API documents. */
export class ValidationError extends Error {}

type Rec = Record<string, unknown>;

const EVENT_TYPES = ["dispatch_start", "dispatch_progress", "dispatch_end", "agent_state"] as const;
const TASK_STATUSES: readonly TaskStatus[] = [
  "running", "completed", "failed", "timeout", "stalled", "unavailable",
];
const ACTIVITIES: readonly TaskActivity[] = [
  "typing", "reading", "shell", "thinking", "waiting", "idle",
];
const AGENT_STATES: readonly AgentState[] = [
  "idle", "working", "reading", "delegating", "waiting_input", "error", "offline",
];
const TASK_SOURCES: readonly DelegationTask["source"][] = ["relay", "process", "api", "demo"];
const QUOTA_SOURCES: readonly AgentQuota["source"][] = [
  "cli", "session", "runs", "push", "unavailable",
];
const CHAT_ROLES: readonly ChatTurn["role"][] = ["prompt", "assistant", "tool", "error", "system"];

const isRecord = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isStringArray = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string");
const isOneOf = <T extends string>(v: unknown, allowed: readonly T[]): v is T =>
  typeof v === "string" && (allowed as readonly string[]).includes(v);

function requireStrings(body: Rec, fields: string[]): void {
  for (const f of fields) {
    if (typeof body[f] !== "string" || !(body[f] as string).trim()) {
      throw new ValidationError(`Missing required field: ${f}`);
    }
  }
}

/** Optional fields may be left out or null, but not hold another type. */
function optionalStrings(body: Rec, fields: string[]): void {
  for (const f of fields) {
    if (body[f] != null && typeof body[f] !== "string") {
      throw new ValidationError(`Field ${f} must be a string`);
    }
  }
}

function optionalOneOf(body: Rec, field: string, allowed: readonly string[]): void {
  if (body[field] != null && !isOneOf(body[field], allowed)) {
    throw new ValidationError(`Field ${field} must be one of: ${allowed.join(", ")}`);
  }
}

export function parseStatusPayload(body: Rec): StarStatusPayload {
  requireStrings(body, ["state"]);
  optionalStrings(body, ["agent", "detail", "task", "workdir"]);
  return body as unknown as StarStatusPayload;
}

export function parseEventPayload(body: Rec): StructuredEventPayload {
  requireStrings(body, ["type", "agentId"]);
  optionalOneOf(body, "type", EVENT_TYPES);
  optionalStrings(body, [
    "taskId", "parentAgentId", "lane", "model", "effort", "workdir", "brief",
    "finalMessage", "errorMessage", "logLine", "detail",
  ]);
  optionalOneOf(body, "activity", ACTIVITIES);
  optionalOneOf(body, "status", TASK_STATUSES);
  optionalOneOf(body, "state", AGENT_STATES);
  if (body.exitCode != null && !isNumber(body.exitCode)) {
    throw new ValidationError("Field exitCode must be a number");
  }
  if (body.touchedFiles != null && !isStringArray(body.touchedFiles)) {
    throw new ValidationError("Field touchedFiles must be an array of strings");
  }
  return body as unknown as StructuredEventPayload;
}

/** Returns a complete quota, or null when the value cannot be shown safely. */
export function normalizeQuota(value: unknown): AgentQuota | null {
  if (!isRecord(value) || typeof value.summary !== "string" || !Array.isArray(value.windows)) {
    return null;
  }
  const windows: QuotaWindow[] = [];
  for (const w of value.windows as unknown[]) {
    if (!isRecord(w) || typeof w.label !== "string") return null;
    if (w.remainingPct != null && !isNumber(w.remainingPct)) return null;
    windows.push({
      label: w.label,
      remainingPct: w.remainingPct ?? null,
      usedPct: isNumber(w.usedPct) ? w.usedPct : null,
      resetsAt: typeof w.resetsAt === "string" ? w.resetsAt : null,
      detail: typeof w.detail === "string" ? w.detail : null,
    });
  }
  if (value.primaryRemainingPct != null && !isNumber(value.primaryRemainingPct)) return null;
  return {
    source: isOneOf(value.source, QUOTA_SOURCES) ? value.source : "push",
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : new Date().toISOString(),
    primaryRemainingPct: value.primaryRemainingPct ?? null,
    summary: value.summary,
    windows,
  };
}

/** Accepts { quotas: { id: quota } } or { agentId, quota }. */
export function parseQuotaPayload(body: Rec): Record<string, AgentQuota> {
  const input = isRecord(body.quotas)
    ? body.quotas
    : typeof body.agentId === "string" && body.agentId.trim() && isRecord(body.quota)
      ? { [body.agentId]: body.quota }
      : null;
  if (!input) throw new ValidationError("Expected { quotas } or { agentId, quota }");
  const entries = Object.entries(input).map(([agentId, raw]) => {
    const quota = normalizeQuota(raw);
    if (!quota) {
      throw new ValidationError(
        `Invalid quota for ${agentId}: expected summary (string) and windows (array of { label, remainingPct })`,
      );
    }
    return [agentId, quota] as const;
  });
  return Object.fromEntries(entries);
}

/**
 * Repairs a task read from history.jsonl. Older versions saved API fields unchecked, and one
 * wrong type there breaks the dashboard on every start. Null when the task is unusable.
 */
export function normalizeStoredTask(value: unknown): DelegationTask | null {
  if (!isRecord(value)) return null;
  const { id, agentId, startedAt, status } = value;
  if (typeof id !== "string" || !id || typeof agentId !== "string" || !agentId) return null;
  if (typeof startedAt !== "string" || Number.isNaN(Date.parse(startedAt))) return null;
  if (!isOneOf(status, TASK_STATUSES)) return null;

  const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
  const num = (v: unknown): number | null => (isNumber(v) ? v : null);
  const strings = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  const usage = isRecord(value.tokenUsage) ? value.tokenUsage : null;
  const finishedAt = str(value.finishedAt);

  return {
    id,
    agentId,
    startedAt,
    status,
    source: isOneOf(value.source, TASK_SOURCES) ? value.source : "api",
    parentAgentId: str(value.parentAgentId),
    lane: str(value.lane),
    model: str(value.model),
    effort: str(value.effort),
    activity: isOneOf(value.activity, ACTIVITIES) ? value.activity : "idle",
    workdir: str(value.workdir),
    repoName: str(value.repoName),
    briefSummary: str(value.briefSummary) ?? "Delegated task",
    briefFull: str(value.briefFull),
    finishedAt: finishedAt && !Number.isNaN(Date.parse(finishedAt)) ? finishedAt : null,
    durationMs: num(value.durationMs),
    exitCode: num(value.exitCode),
    touchedFiles: strings(value.touchedFiles),
    finalMessage: str(value.finalMessage),
    errorMessage: str(value.errorMessage),
    recentLogs: strings(value.recentLogs),
    // Left undefined when missing: the store rebuilds the transcript from the other fields.
    chatTurns: (Array.isArray(value.chatTurns)
      ? value.chatTurns.filter(
          (t) =>
            isRecord(t) &&
            typeof t.id === "string" &&
            typeof t.content === "string" &&
            isOneOf(t.role, CHAT_ROLES) &&
            (t.title == null || typeof t.title === "string") &&
            (t.toolName == null || typeof t.toolName === "string"),
        )
      : undefined) as ChatTurn[],
    tokenUsage: usage
      ? {
          inputTokens: num(usage.inputTokens) ?? 0,
          outputTokens: num(usage.outputTokens) ?? 0,
          cacheReadTokens: num(usage.cacheReadTokens) ?? undefined,
          costUsd: num(usage.costUsd),
        }
      : null,
    pid: num(value.pid),
    artifactDir: str(value.artifactDir),
  };
}
