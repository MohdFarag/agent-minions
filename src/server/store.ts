import { EventEmitter } from "node:events";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import type {
  AgentInfo,
  AgentQuota,
  AgentState,
  DelegationEdge,
  DelegationTask,
  FleetLane,
  MonitorEvent,
  MonitorSnapshot,
  NotificationAlert,
  TaskActivity,
  TaskStatus,
} from "../shared/types.js";
import { parseChatTurns, type ParsedRelayArtifact } from "./artifactWatcher.js";
import type { DetectedRelay, ProcessScanResult } from "./processScanner.js";
import { normalizeStoredTask } from "./validation.js";
import { computeProgression, pickEmployeeOfTheDay, taskXpFor } from "./progression.js";

const MAX_HISTORY_TASKS = 150;
const MAX_EVENTS = 120;
const ERROR_ALERT_WINDOW_MS = 90_000;
/** How long to wait for a vanished relay/process to reappear under its artifact ID before alerting. */
const EXIT_GRACE_MS = 10_000;
const RELAY_MATCH_WINDOW_MS = 30_000;
/** A run with no result.json, no live relay process, and no file changes for this long is dead. */
const DEAD_RUN_IDLE_MS = 10 * 60_000;

function persistSignature(task: DelegationTask): string {
  return JSON.stringify([
    task.status,
    task.finishedAt,
    task.exitCode,
    task.errorMessage,
    task.finalMessage,
    task.touchedFiles.length,
    task.parentAgentId,
  ]);
}

export interface StarStatusPayload {
  agent?: string;
  state: string;
  detail?: string;
  task?: string;
  workdir?: string;
}

export interface StructuredEventPayload {
  type: "dispatch_start" | "dispatch_progress" | "dispatch_end" | "agent_state";
  taskId?: string;
  agentId: string;
  parentAgentId?: string | null;
  lane?: string | null;
  model?: string | null;
  effort?: string | null;
  workdir?: string | null;
  brief?: string | null;
  activity?: TaskActivity;
  status?: TaskStatus;
  exitCode?: number | null;
  touchedFiles?: string[];
  finalMessage?: string | null;
  errorMessage?: string | null;
  logLine?: string | null;
  state?: AgentState;
  detail?: string;
}

/** Totals from tasks trimmed out of history, so XP and stats never go down. */
interface RetiredTotals {
  xp: number;
  completed: number;
  failed: number;
  timedOut: number;
}

interface ApiAgentOverride {
  state: AgentState;
  activity: TaskActivity;
  statusText: string;
  updatedAt: number;
  expiresAt: number;
}

export class MonitorStore extends EventEmitter {
  private readonly startedAt = new Date().toISOString();
  private readonly dataDir: string;
  private readonly historyPath: string;
  private readonly retiredPath: string;
  private retired = new Map<string, RetiredTotals>();

  private demoMode = false;
  private fleetAgents: AgentInfo[] = [];
  private lanes: FleetLane[] = [];
  private quotas = new Map<string, AgentQuota>();
  private pushedQuotas = new Map<string, AgentQuota>();

  private processResult: ProcessScanResult = { relays: [], standalone: [], workspaceDirs: [] };
  private artifacts: ParsedRelayArtifact[] = [];

  private persistedTasks = new Map<string, DelegationTask>();
  private apiTasks = new Map<string, DelegationTask>();
  private demoTasks = new Map<string, DelegationTask>();
  private apiAgentOverrides = new Map<string, ApiAgentOverride>();
  private knownParentsByDir = new Map<string, string>();
  private previousRunningTasks = new Map<string, DelegationTask>();

  private events: MonitorEvent[] = [];
  private lastRelayKeys = new Set<string>();
  private lastPersistedIds = new Set<string>();
  private persistedSignatures = new Map<string, string>();
  private historyLineCount = 0;
  private pendingExits = new Map<string, { task: DelegationTask; since: number }>();
  private emitTimer: NodeJS.Timeout | null = null;

  constructor(options: { dataDir?: string; demoMode?: boolean } = {}) {
    super();
    this.dataDir =
      options.dataDir ||
      process.env.AGENT_MINIONS_DATA_DIR ||
      join(homedir(), ".local", "share", "agent-minions");
    this.historyPath = join(this.dataDir, "history.jsonl");
    this.retiredPath = join(this.dataDir, "retired-stats.json");
    this.loadRetired();
    this.demoMode = Boolean(options.demoMode);
    this.loadHistory();
  }

  private ensureDataDir(): void {
    if (!existsSync(this.dataDir)) {
      mkdirSync(this.dataDir, { recursive: true });
    }
  }

  private loadHistory(): void {
    if (!existsSync(this.historyPath)) return;
    try {
      const lines = readFileSync(this.historyPath, "utf8")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      this.historyLineCount = lines.length;
      // Later lines are newer versions of the same task, so read them all and keep the last.
      for (const line of lines) {
        try {
          const task = normalizeStoredTask(JSON.parse(line));
          if (task) {
            if (!Array.isArray(task.chatTurns)) {
              task.chatTurns = parseChatTurns({
                briefFull: task.briefFull,
                eventsRaw: task.recentLogs?.join("\n"),
                finalMessage: task.finalMessage,
                errorMessage: task.errorMessage,
                agentId: task.agentId,
                parentAgentId: task.parentAgentId,
                status: task.status,
              });
            }
            this.persistedTasks.delete(task.id);
            this.persistedTasks.set(task.id, task);
            this.lastPersistedIds.add(task.id);
            this.persistedSignatures.set(task.id, persistSignature(task));
          }
        } catch {
          // ignore malformed line
        }
      }
      const loadedCount = this.persistedTasks.size;
      this.trimPersisted();
      // Rewrite the file whenever tasks were retired, so they are not counted again next start.
      if (this.persistedTasks.size < loadedCount || this.historyLineCount > MAX_HISTORY_TASKS * 2) {
        this.compactHistory();
      }
    } catch {
      // ignore unreadable history
    }
  }

  /** Rewrites history.jsonl with only the tasks still kept in memory, so the file stays bounded. */
  private compactHistory(): void {
    try {
      this.ensureDataDir();
      const tasks = Array.from(this.persistedTasks.values()).sort(
        (a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt),
      );
      writeFileSync(
        this.historyPath,
        tasks.map((t) => `${JSON.stringify(t)}\n`).join(""),
        "utf8",
      );
      this.historyLineCount = tasks.length;
    } catch {
      // non-fatal
    }
  }

  /**
   * Saves a finished task. A task already saved is re-saved only when its outcome changed
   * (e.g. result.json rewritten after a retry). Returns true when something was written.
   */
  private persistTask(task: DelegationTask): boolean {
    if (task.source === "demo") return false;
    if (task.status === "running") return false;
    const sig = persistSignature(task);
    if (this.persistedSignatures.get(task.id) === sig) return false;
    // A task older than everything kept would be trimmed straight away (and its XP retired
    // again), e.g. an old artifact still on disk after it was retired. Leave it out.
    if (!this.persistedTasks.has(task.id) && this.persistedTasks.size >= MAX_HISTORY_TASKS) {
      let oldest = Infinity;
      for (const t of this.persistedTasks.values()) oldest = Math.min(oldest, Date.parse(t.startedAt));
      if (Date.parse(task.startedAt) <= oldest) return false;
    }
    this.persistedSignatures.set(task.id, sig);
    this.lastPersistedIds.add(task.id);
    this.persistedTasks.delete(task.id);
    this.persistedTasks.set(task.id, task);
    const retiredAny = this.trimPersisted();

    try {
      this.ensureDataDir();
      if (retiredAny) {
        // Drop retired tasks from the file too, so a restart does not count them twice.
        this.compactHistory();
      } else {
        appendFileSync(this.historyPath, `${JSON.stringify(task)}\n`, "utf8");
        this.historyLineCount += 1;
        if (this.historyLineCount > MAX_HISTORY_TASKS * 2) this.compactHistory();
      }
    } catch {
      // non-fatal
    }
    return true;
  }

  private loadRetired(): void {
    if (!existsSync(this.retiredPath)) return;
    try {
      const raw = JSON.parse(readFileSync(this.retiredPath, "utf8")) as Record<string, RetiredTotals>;
      for (const [id, t] of Object.entries(raw)) {
        if (t && typeof t.xp === "number") {
          this.retired.set(id, {
            xp: t.xp,
            completed: t.completed || 0,
            failed: t.failed || 0,
            timedOut: t.timedOut || 0,
          });
        }
      }
    } catch {
      // ignore malformed file
    }
  }

  private retiredFor(agentId: string): RetiredTotals {
    let r = this.retired.get(agentId);
    if (!r) {
      r = { xp: 0, completed: 0, failed: 0, timedOut: 0 };
      this.retired.set(agentId, r);
    }
    return r;
  }

  /** Keeps the newest saved tasks and folds the dropped ones into the retired totals. */
  private trimPersisted(): boolean {
    if (this.persistedTasks.size <= MAX_HISTORY_TASKS) return false;
    const sorted = Array.from(this.persistedTasks.values()).sort(
      (a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt),
    );
    for (const task of sorted.slice(MAX_HISTORY_TASKS)) {
      this.persistedTasks.delete(task.id);
      this.persistedSignatures.delete(task.id);
      if (task.source === "demo") continue;
      const worker = this.retiredFor(task.agentId);
      worker.xp += taskXpFor(task, task.agentId);
      if (task.status === "completed") worker.completed += 1;
      else if (task.status === "timeout" || task.status === "stalled") worker.timedOut += 1;
      else if (task.status === "failed") worker.failed += 1;
      if (task.parentAgentId && task.parentAgentId !== task.agentId) {
        this.retiredFor(task.parentAgentId).xp += taskXpFor(task, task.parentAgentId);
      }
    }
    try {
      this.ensureDataDir();
      writeFileSync(this.retiredPath, JSON.stringify(Object.fromEntries(this.retired)), "utf8");
    } catch {
      // non-fatal
    }
    return true;
  }

  private trimTaskMap(map: Map<string, DelegationTask>, limit: number): void {
    if (map.size <= limit) return;
    const sorted = Array.from(map.values()).sort(
      (a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt),
    );
    map.clear();
    for (const item of sorted.slice(0, limit)) {
      map.set(item.id, item);
    }
  }

  public pushEvent(event: Omit<MonitorEvent, "id" | "timestamp"> & { timestamp?: string }): void {
    const entry: MonitorEvent = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: event.timestamp || new Date().toISOString(),
      type: event.type,
      agentId: event.agentId,
      parentAgentId: event.parentAgentId ?? null,
      taskId: event.taskId ?? null,
      message: event.message,
      level: event.level,
    };
    this.events.unshift(entry);
    if (this.events.length > MAX_EVENTS) {
      this.events.length = MAX_EVENTS;
    }
  }

  private checkCompletedTransitions(tasks: DelegationTask[]): void {
    const byId = new Map(tasks.map((t) => [t.id, t]));
    const nextRunning = new Map<string, DelegationTask>();

    for (const task of tasks) {
      if (task.status === "running") {
        nextRunning.set(task.id, task);
      }
    }

    const now = Date.now();
    for (const [id, prevTask] of this.previousRunningTasks) {
      const current = byId.get(id);
      if (current && current.status !== "running") {
        this.emitCompletionAlert(current);
      } else if (!current && (prevTask.source === "process" || prevTask.source === "relay")) {
        // Gone from the list: it may reappear under its artifact ID, so wait briefly.
        this.pendingExits.set(id, { task: prevTask, since: now });
      }
      // API tasks alert directly when they end (see applyStarStatus / applyStructuredEvent).
    }

    for (const [id, pending] of this.pendingExits) {
      if (byId.get(id)?.status === "running") {
        // It came back (e.g. one scan missed it), so it never exited.
        this.pendingExits.delete(id);
        continue;
      }
      const replacement = this.findFinishedReplacement(pending.task, tasks);
      if (replacement) {
        this.pendingExits.delete(id);
        this.emitCompletionAlert(replacement, [id]);
      } else if (now - pending.since >= EXIT_GRACE_MS) {
        this.pendingExits.delete(id);
        // ps can only tell us that the PID disappeared. No outcome is known.
        this.pushEvent({
          type: "process_exit",
          level: "info",
          agentId: pending.task.agentId,
          parentAgentId: pending.task.parentAgentId,
          message: pending.task.briefSummary + " ended without a reported result.",
        });
      }
    }

    this.previousRunningTasks = nextRunning;
  }

  private findFinishedReplacement(
    prev: DelegationTask,
    tasks: DelegationTask[],
  ): DelegationTask | null {
    const prevStart = Date.parse(prev.startedAt);
    return (
      tasks.find((t) => {
        if (t.id === prev.id || t.status === "running" || t.agentId !== prev.agentId) return false;
        if (prev.artifactDir && t.artifactDir === prev.artifactDir) return true;
        if (prev.pid && t.pid === prev.pid) return true;
        return (
          prev.source === "relay" &&
          t.source === "relay" &&
          (t.workdir ?? null) === (prev.workdir ?? null) &&
          Math.abs(Date.parse(t.startedAt) - prevStart) < RELAY_MATCH_WINDOW_MS
        );
      }) || null
    );
  }

  private emitCompletionAlert(
    task: DelegationTask,
    relatedTaskIds: string[] = [],
  ): void {
    if (task.status === "running") return;
    const flow = task.parentAgentId ? `${task.parentAgentId} → ${task.agentId}` : task.agentId;
    const statusLabel = {
      completed: "finished",
      timeout: "timed out",
      stalled: "stalled",
      unavailable: "unavailable",
      failed: "failed",
    }[task.status];
    const alert: NotificationAlert = {
      id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      taskId: task.id,
      agentId: task.agentId,
      parentAgentId: task.parentAgentId,
      status: task.status,
      title: `${flow} ${statusLabel}`,
      body: task.errorMessage || task.finalMessage?.split(/\r?\n/)[0] || task.briefSummary,
      timestamp: new Date().toISOString(),
      ...(relatedTaskIds.length > 0 ? { relatedTaskIds } : {}),
    };
    this.emit("notification", alert);
  }

  public emitTestNotification(): NotificationAlert {
    const alert: NotificationAlert = {
      id: `notif-test-${Date.now()}`,
      taskId: "test-notification",
      agentId: "agy",
      parentAgentId: "kiro",
      status: "completed",
      title: "kiro → agy test alert",
      body: "Notifications are active. You will be alerted when watched tasks finish.",
      timestamp: new Date().toISOString(),
    };
    this.emit("notification", alert);
    return alert;
  }

  private scheduleEmit(): void {
    if (this.emitTimer) return;
    this.emitTimer = setTimeout(() => {
      this.emitTimer = null;
      const snap = this.getSnapshot();
      this.checkCompletedTransitions(snap.tasks);
      this.emit("update", snap);
    }, 60);
  }

  public emitNow(): void {
    if (this.emitTimer) {
      clearTimeout(this.emitTimer);
      this.emitTimer = null;
    }
    const snap = this.getSnapshot();
    this.checkCompletedTransitions(snap.tasks);
    this.emit("update", snap);
  }

  public isDemoMode(): boolean {
    return this.demoMode;
  }

  public setDemoMode(enabled: boolean): void {
    if (this.demoMode === enabled) return;
    this.demoMode = enabled;
    if (!enabled) {
      this.demoTasks.clear();
      this.events = this.events.filter((e) => !e.type.startsWith("demo_"));
      this.pushEvent({
        type: "mode_change",
        agentId: "system",
        message: "Demo mode disabled — showing live fleet only",
        level: "info",
      });
    } else {
      this.pushEvent({
        type: "demo_mode",
        agentId: "system",
        message: "Demo mode enabled — simulating multi-AI delegations",
        level: "info",
      });
    }
    this.emitNow();
  }

  public setFleet(agents: AgentInfo[], lanes: FleetLane[]): void {
    this.fleetAgents = agents;
    this.lanes = lanes;
    this.scheduleEmit();
  }

  public setQuotas(quotas: Map<string, AgentQuota>): void {
    this.quotas = quotas;
    this.scheduleEmit();
  }

  public upsertPushedQuotas(record: Record<string, AgentQuota>): void {
    for (const [agentId, quota] of Object.entries(record)) {
      if (!quota || typeof quota !== "object") continue;
      const key = agentId.toLowerCase();
      const normalized: AgentQuota = {
        ...quota,
        source: quota.source || "push",
        updatedAt: quota.updatedAt || new Date().toISOString(),
      };
      this.pushedQuotas.set(key, normalized);
      this.quotas.set(key, normalized);
    }
    this.emitNow();
  }

  public getPushedQuotas(): Map<string, AgentQuota> {
    return this.pushedQuotas;
  }

  public getFleetAgents(): AgentInfo[] {
    return this.fleetAgents;
  }

  public getTasksForQuota(): DelegationTask[] {
    return this.buildTasks();
  }

  public updateProcessesAndArtifacts(
    processResult: ProcessScanResult,
    artifacts: ParsedRelayArtifact[],
  ): void {
    this.processResult = processResult;
    this.artifacts = artifacts;
    this.artifacts = this.markDeadRuns(artifacts, Date.now());

    const currentRelayKeys = new Set<string>();
    for (const relay of processResult.relays) {
      const key = `relay:${relay.pid}:${relay.agentId}`;
      currentRelayKeys.add(key);

      const matched = this.findMatchingArtifactForRelay(relay);
      if (relay.parentAgentId) {
        if (relay.outDir) this.knownParentsByDir.set(relay.outDir, relay.parentAgentId);
        if (matched) this.knownParentsByDir.set(matched.artifactDir, relay.parentAgentId);
      }

      if (!this.lastRelayKeys.has(key)) {
        const from = relay.parentAgentId || "user";
        this.pushEvent({
          type: "delegation_started",
          agentId: relay.agentId,
          parentAgentId: relay.parentAgentId,
          taskId: matched ? `artifact:${matched.artifactDir}` : key,
          message: `${from} delegated ${relay.lane ? `[${relay.lane}] ` : ""}to ${relay.agentId}`,
          level: "info",
        });
      }
    }
    this.lastRelayKeys = currentRelayKeys;

    for (const art of artifacts) {
      if (art.status === "running" || !art.agentId) continue;
      const id = `artifact:${art.artifactDir}`;
      const matchedRelay = this.findMatchingRelayForArtifact(art);
      const task = this.withPersistedParent(this.artifactToTask(id, art, matchedRelay));
      const changed = this.persistTask(task);
      if (changed) {
        const ok = task.status === "completed";
        this.pushEvent({
          type: ok ? "task_completed" : "task_failed",
          agentId: task.agentId,
          parentAgentId: task.parentAgentId,
          taskId: task.id,
          message: ok
            ? `${task.parentAgentId ? `${task.parentAgentId} → ` : ""}${task.agentId} finished ${task.lane ? `[${task.lane}] ` : ""}${task.briefSummary}`
            : `${task.parentAgentId ? `${task.parentAgentId} → ` : ""}${task.agentId} ${task.status}: ${task.errorMessage || task.briefSummary}`,
          level: ok ? "success" : "error",
        });
      }
    }

    this.scheduleEmit();
  }

  public applyStarStatus(payload: StarStatusPayload): { ok: true; agentId: string } {
    const agentId = (payload.agent || "claude").toLowerCase();
    const rawState = (payload.state || "idle").toLowerCase();

    let state: AgentState = "idle";
    let activity: TaskActivity = "idle";
    if (rawState === "writing" || rawState === "working" || rawState === "syncing") {
      state = "working";
      activity = "typing";
    } else if (rawState === "researching" || rawState === "reading") {
      state = "reading";
      activity = "reading";
    } else if (rawState === "executing") {
      state = "working";
      activity = "shell";
    } else if (rawState === "delegating") {
      state = "delegating";
      activity = "thinking";
    } else if (rawState === "error") {
      state = "error";
      activity = "idle";
    } else if (rawState === "waiting_input" || rawState === "waiting") {
      state = "waiting_input";
      activity = "waiting";
    }

    const detail = payload.detail || payload.task || `State: ${rawState}`;
    const now = Date.now();
    this.apiAgentOverrides.set(agentId, {
      state,
      activity,
      statusText: detail,
      updatedAt: now,
      expiresAt: now + 120_000,
    });

    if (payload.task && state !== "idle") {
      const taskId = `api-status:${agentId}`;
      const existing = this.apiTasks.get(taskId);
      if (state === "error") {
        const base = existing || this.makeBaseApiTask(taskId, agentId, null, payload.task, payload.workdir ?? null);
        const failedTask: DelegationTask = {
          ...base,
          status: "failed",
          activity: "idle",
          finishedAt: new Date().toISOString(),
          errorMessage: detail,
          chatTurns: parseChatTurns({
            briefFull: base.briefFull,
            errorMessage: detail,
            agentId,
            status: "failed",
          }),
        };
        this.apiTasks.delete(taskId);
        this.previousRunningTasks.delete(taskId);
        const savedId = `api-status:${agentId}:${now}`;
        this.persistTask({ ...failedTask, id: savedId });
        this.emitCompletionAlert({ ...failedTask, id: savedId }, [taskId]);
      } else {
        const base = existing || this.makeBaseApiTask(taskId, agentId, null, payload.task, payload.workdir ?? null);
        this.apiTasks.set(taskId, {
          ...base,
          status: "running",
          activity,
          briefSummary: detail,
        });
      }
    } else if (rawState === "idle") {
      const taskId = `api-status:${agentId}`;
      const existing = this.apiTasks.get(taskId);
      if (existing) {
        const finished: DelegationTask = {
          ...existing,
          id: `api-status:${agentId}:${now}`,
          status: "completed",
          activity: "idle",
          finishedAt: new Date().toISOString(),
          durationMs: Math.max(0, now - Date.parse(existing.startedAt)),
        };
        this.apiTasks.delete(taskId);
        this.previousRunningTasks.delete(taskId);
        this.persistTask(finished);
        this.emitCompletionAlert(finished, [taskId]);
      }
    }

    this.pushEvent({
      type: "status_push",
      agentId,
      message: `${agentId} → ${rawState}${payload.detail ? `: ${payload.detail}` : ""}`,
      level: state === "error" ? "error" : "info",
    });
    this.emitNow();
    return { ok: true, agentId };
  }

  public applyStructuredEvent(payload: StructuredEventPayload): DelegationTask | null {
    const agentId = payload.agentId.toLowerCase();
    const taskId = payload.taskId || `api:${agentId}:${Date.now()}`;
    const nowIso = new Date().toISOString();

    if (payload.type === "agent_state") {
      const state = payload.state || "idle";
      this.apiAgentOverrides.set(agentId, {
        state,
        activity: payload.activity || (state === "reading" ? "reading" : state === "working" ? "typing" : "idle"),
        statusText: payload.detail || state,
        updatedAt: Date.now(),
        expiresAt: Date.now() + 120_000,
      });
      this.pushEvent({
        type: "agent_state",
        agentId,
        message: `${agentId}: ${payload.detail || state}`,
        level: state === "error" ? "error" : "info",
      });
      this.emitNow();
      return null;
    }

    if (payload.type === "dispatch_start") {
      const brief = payload.brief || "API delegated task";
      const task: DelegationTask = {
        ...this.makeBaseApiTask(
          taskId,
          agentId,
          payload.parentAgentId ?? null,
          brief,
          payload.workdir ?? null,
        ),
        lane: payload.lane ?? null,
        model: payload.model ?? null,
        effort: payload.effort ?? null,
        activity: payload.activity || "thinking",
        recentLogs: payload.logLine ? [payload.logLine] : [],
        chatTurns: parseChatTurns({
          briefFull: brief,
          eventsRaw: payload.logLine || undefined,
          agentId,
          parentAgentId: payload.parentAgentId ?? null,
          status: "running",
        }),
      };
      this.apiTasks.set(taskId, task);
      this.pushEvent({
        type: "delegation_started",
        agentId,
        parentAgentId: task.parentAgentId,
        taskId,
        message: `${task.parentAgentId || "api"} delegated ${task.lane ? `[${task.lane}] ` : ""}to ${agentId}`,
        level: "info",
      });
      this.emitNow();
      return task;
    }

    if (payload.type === "dispatch_progress") {
      const existing = this.apiTasks.get(taskId);
      if (existing) {
        if (payload.activity) existing.activity = payload.activity;
        if (payload.logLine) {
          existing.recentLogs = [...existing.recentLogs.slice(-24), payload.logLine];
          existing.chatTurns = parseChatTurns({
            briefFull: existing.briefFull,
            eventsRaw: existing.recentLogs.join("\n"),
            agentId: existing.agentId,
            parentAgentId: existing.parentAgentId,
            status: "running",
          });
        }
        this.emitNow();
        return existing;
      }
      return null;
    }

    if (payload.type === "dispatch_end") {
      const existing =
        this.apiTasks.get(taskId) ||
        this.makeBaseApiTask(
          taskId,
          agentId,
          payload.parentAgentId ?? null,
          payload.brief || "API delegated task",
          payload.workdir ?? null,
        );
      const status: TaskStatus = payload.status || "completed";
      const recentLogs = payload.logLine
        ? [...existing.recentLogs.slice(-24), payload.logLine]
        : existing.recentLogs;
      const finalMessage = payload.finalMessage ?? existing.finalMessage;
      const errorMessage = payload.errorMessage ?? existing.errorMessage;
      const finished: DelegationTask = {
        ...existing,
        status,
        activity: "idle",
        finishedAt: nowIso,
        durationMs: Math.max(0, Date.parse(nowIso) - Date.parse(existing.startedAt)),
        exitCode: payload.exitCode ?? (status === "completed" ? 0 : 1),
        touchedFiles: payload.touchedFiles ?? existing.touchedFiles,
        finalMessage,
        errorMessage,
        recentLogs,
        chatTurns: parseChatTurns({
          briefFull: existing.briefFull,
          eventsRaw: recentLogs.join("\n"),
          finalMessage,
          errorMessage,
          agentId,
          parentAgentId: existing.parentAgentId,
          status,
        }),
      };
      this.apiTasks.delete(taskId);
      this.previousRunningTasks.delete(taskId);
      this.persistTask(finished);
      this.emitCompletionAlert(finished);
      this.pushEvent({
        type: status === "completed" ? "task_completed" : "task_failed",
        agentId,
        parentAgentId: finished.parentAgentId,
        taskId,
        message:
          status === "completed"
            ? `${agentId} completed ${finished.lane ? `[${finished.lane}] ` : ""}task`
            : `${agentId} ${status}: ${finished.errorMessage || finished.briefSummary}`,
        level: status === "completed" ? "success" : "error",
      });
      this.emitNow();
      return finished;
    }

    return null;
  }

  public upsertDemoTask(task: DelegationTask, eventMsg?: { message: string; level: MonitorEvent["level"] }): void {
    this.demoTasks.set(task.id, task);
    this.trimTaskMap(this.demoTasks, 40);
    if (eventMsg) {
      this.pushEvent({
        type: `demo_${task.status}`,
        agentId: task.agentId,
        parentAgentId: task.parentAgentId,
        taskId: task.id,
        message: eventMsg.message,
        level: eventMsg.level,
      });
    }
    this.scheduleEmit();
  }

  public getDemoTasks(): DelegationTask[] {
    return Array.from(this.demoTasks.values());
  }

  private makeBaseApiTask(
    id: string,
    agentId: string,
    parentAgentId: string | null,
    brief: string,
    workdir: string | null,
  ): DelegationTask {
    const firstLine = brief.split(/\r?\n/)[0]?.trim() || "API task";
    return {
      id,
      source: "api",
      parentAgentId,
      agentId,
      lane: null,
      model: null,
      effort: null,
      status: "running",
      activity: "thinking",
      workdir,
      repoName: workdir ? basename(workdir) : null,
      briefSummary: firstLine.length > 110 ? `${firstLine.slice(0, 107)}...` : firstLine,
      briefFull: brief,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      durationMs: null,
      exitCode: null,
      touchedFiles: [],
      finalMessage: null,
      errorMessage: null,
      recentLogs: [],
      chatTurns: parseChatTurns({
        briefFull: brief,
        agentId,
        parentAgentId,
        status: "running",
      }),
      tokenUsage: null,
      pid: null,
      artifactDir: null,
    };
  }

  /**
   * A run that crashed before writing result.json would otherwise look "running" until it ages
   * out of the scan (48h). Mark it stalled when no relay process owns it and it went quiet.
   */
  private markDeadRuns(artifacts: ParsedRelayArtifact[], now: number): ParsedRelayArtifact[] {
    const owned = new Set<string>();
    for (const relay of this.processResult.relays) {
      const match = this.findMatchingArtifactForRelay(relay);
      if (match) owned.add(match.artifactDir);
    }
    return artifacts.map((art) => {
      if (art.status !== "running" || owned.has(art.artifactDir)) return art;
      const last = art.lastActivityMs ?? Date.parse(art.startedAt);
      if (now - last < DEAD_RUN_IDLE_MS) return art;
      const finishedAt = new Date(last).toISOString();
      return {
        ...art,
        status: "stalled",
        activity: "idle",
        finishedAt,
        durationMs: Math.max(0, last - Date.parse(art.startedAt)),
        errorMessage: "No result.json and no live process: the run likely crashed",
      };
    });
  }

  /** Keeps a parent learned before a restart when the live data no longer knows it. */
  private withPersistedParent(task: DelegationTask): DelegationTask {
    if (task.parentAgentId) return task;
    const saved = this.persistedTasks.get(task.id);
    return saved?.parentAgentId ? { ...task, parentAgentId: saved.parentAgentId } : task;
  }

  private findMatchingArtifactForRelay(relay: DetectedRelay): ParsedRelayArtifact | null {
    if (relay.outDir) {
      const exact = this.artifacts.find((a) => a.artifactDir === relay.outDir);
      if (exact) return exact;
    }
    const relayStartMs = Date.now() - relay.elapsedSec * 1000;
    let best: ParsedRelayArtifact | null = null;
    let bestDelta = 30_000;
    for (const art of this.artifacts) {
      if (art.agentId && art.agentId !== relay.agentId) continue;
      if (art.workdir && relay.workdir && art.workdir !== relay.workdir) continue;
      const artStart = Date.parse(art.startedAt);
      const delta = Math.abs(artStart - relayStartMs);
      if (delta < bestDelta) {
        bestDelta = delta;
        best = art;
      }
    }
    return best;
  }

  private findMatchingRelayForArtifact(art: ParsedRelayArtifact): DetectedRelay | null {
    return (
      this.processResult.relays.find((r) => r.outDir && r.outDir === art.artifactDir) ||
      null
    );
  }

  private artifactToTask(
    id: string,
    art: ParsedRelayArtifact,
    relay: DetectedRelay | null,
  ): DelegationTask {
    const workdir = art.workdir ?? relay?.workdir ?? null;
    const parentAgentId =
      relay?.parentAgentId ??
      this.knownParentsByDir.get(art.artifactDir) ??
      art.parentHint ??
      null;

    return {
      id,
      source: "relay",
      parentAgentId,
      agentId: art.agentId || relay?.agentId || "unknown",
      lane: art.lane ?? relay?.lane ?? null,
      model: art.model ?? relay?.model ?? null,
      effort: art.effort ?? relay?.effort ?? null,
      status: art.status,
      activity: art.activity,
      workdir,
      repoName: workdir ? basename(workdir) : null,
      briefSummary: art.briefSummary,
      briefFull: art.briefFull,
      startedAt: art.startedAt,
      finishedAt: art.finishedAt,
      durationMs: art.durationMs,
      exitCode: art.exitCode,
      touchedFiles: art.touchedFiles,
      finalMessage: art.finalMessage,
      errorMessage: art.errorMessage,
      recentLogs: art.recentLogs,
      chatTurns: art.chatTurns,
      tokenUsage: art.tokenUsage,
      pid: relay?.pid ?? null,
      artifactDir: art.artifactDir,
    };
  }

  private buildTasks(): DelegationTask[] {
    const tasks = new Map<string, DelegationTask>();

    for (const [id, task] of this.persistedTasks) {
      tasks.set(id, task);
    }

    for (const art of this.artifacts) {
      if (!art.agentId) continue;
      const id = `artifact:${art.artifactDir}`;
      // The artifact on disk is fresher than the saved copy (result.json can be rewritten).
      const matchedRelay = this.findMatchingRelayForArtifact(art);
      tasks.set(id, this.withPersistedParent(this.artifactToTask(id, art, matchedRelay)));
    }

    for (const relay of this.processResult.relays) {
      const art = this.findMatchingArtifactForRelay(relay);
      const id = art ? `artifact:${art.artifactDir}` : `relay:${relay.pid}`;
      const startedAt =
        art?.startedAt || new Date(Date.now() - relay.elapsedSec * 1000).toISOString();
      const parentAgentId =
        relay.parentAgentId ??
        (art ? this.knownParentsByDir.get(art.artifactDir) ?? art.parentHint : null);
      const briefSummary = art?.briefSummary || `Running ${relay.lane || relay.agentId} delegation`;

      tasks.set(id, {
        id,
        source: "relay",
        parentAgentId,
        agentId: relay.agentId,
        lane: relay.lane ?? art?.lane ?? null,
        model: relay.model ?? art?.model ?? null,
        effort: relay.effort ?? art?.effort ?? null,
        status: "running",
        activity: art?.activity || "thinking",
        workdir: relay.workdir ?? art?.workdir ?? null,
        repoName: (relay.workdir ?? art?.workdir) ? basename((relay.workdir ?? art?.workdir)!) : null,
        briefSummary,
        briefFull: art?.briefFull ?? null,
        startedAt,
        finishedAt: null,
        durationMs: relay.elapsedSec * 1000,
        exitCode: null,
        touchedFiles: art?.touchedFiles ?? [],
        finalMessage: null,
        errorMessage: null,
        recentLogs: art?.recentLogs ?? [],
        chatTurns:
          art?.chatTurns ??
          parseChatTurns({
            briefFull: briefSummary,
            agentId: relay.agentId,
            parentAgentId,
            status: "running",
          }),
        tokenUsage: art?.tokenUsage ?? null,
        pid: relay.pid,
        artifactDir: art?.artifactDir ?? relay.outDir ?? null,
      });
    }

    for (const proc of this.processResult.standalone) {
      const id = `proc:${proc.pid}`;
      const briefSummary = `${proc.agentId} session${proc.workdir ? ` in ${basename(proc.workdir)}` : ""}`;
      tasks.set(id, {
        id,
        source: "process",
        parentAgentId: null,
        agentId: proc.agentId,
        lane: null,
        model: proc.model ?? null,
        effort: null,
        status: "running",
        activity: "typing",
        workdir: proc.workdir,
        repoName: proc.workdir ? basename(proc.workdir) : null,
        briefSummary,
        briefFull: proc.args,
        startedAt: new Date(Date.now() - proc.elapsedSec * 1000).toISOString(),
        finishedAt: null,
        durationMs: proc.elapsedSec * 1000,
        exitCode: null,
        touchedFiles: [],
        finalMessage: null,
        errorMessage: null,
        recentLogs: [`PID ${proc.pid} · ${proc.args}`],
        chatTurns: [
          {
            id: "turn-1",
            role: "system",
            title: "Process Running",
            content: `PID ${proc.pid}${proc.workdir ? ` · ${proc.workdir}` : ""}`,
          },
        ],
        tokenUsage: null,
        pid: proc.pid,
        artifactDir: null,
      });
    }

    for (const [id, task] of this.apiTasks) {
      tasks.set(id, task);
    }

    if (this.demoMode) {
      for (const [id, task] of this.demoTasks) {
        tasks.set(id, task);
      }
    }

    return Array.from(tasks.values()).sort(
      (a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt),
    );
  }

  public getSnapshot(): MonitorSnapshot {
    const tasks = this.buildTasks();
    const now = Date.now();

    for (const [key, ov] of this.apiAgentOverrides) {
      if (ov.expiresAt < now) this.apiAgentOverrides.delete(key);
    }

    const agentsMap = new Map<string, AgentInfo>();
    const baseStats = (id: string) => {
      const r = this.retired.get(id);
      return {
        completed: r?.completed ?? 0,
        failed: r?.failed ?? 0,
        timedOut: r?.timedOut ?? 0,
        active: 0,
      };
    };
    for (const base of this.fleetAgents) {
      agentsMap.set(base.id, {
        ...base,
        activePids: [],
        stats: baseStats(base.id),
        quota: this.quotas.get(base.id) || base.quota || null,
      });
    }

    const ensureAgent = (id: string): AgentInfo => {
      let existing = agentsMap.get(id);
      if (!existing) {
        existing = {
          id,
          name: id,
          binary: id,
          installed: true,
          authenticated: null,
          version: null,
          path: null,
          color: "#64748b",
          accentColor: "#cbd5e1",
          role: "Custom Agent",
          lanes: [],
          state: "idle",
          activity: "idle",
          statusText: "Standing by",
          currentTaskId: null,
          activePids: [],
          lastSeenAt: null,
          stats: baseStats(id),
          quota: this.quotas.get(id) || null,
        };
        agentsMap.set(id, existing);
      }
      return existing;
    };

    const activeByAgent = new Map<string, DelegationTask[]>();
    const delegatingFrom = new Map<string, DelegationTask[]>();
    const latestErrorByAgent = new Map<string, DelegationTask>();

    for (const task of tasks) {
      const worker = ensureAgent(task.agentId);
      if (task.status === "running") {
        worker.stats.active += 1;
        if (task.pid) worker.activePids.push(task.pid);
        const list = activeByAgent.get(task.agentId) || [];
        list.push(task);
        activeByAgent.set(task.agentId, list);

        if (task.parentAgentId && task.parentAgentId !== "user") {
          ensureAgent(task.parentAgentId);
          const dList = delegatingFrom.get(task.parentAgentId) || [];
          dList.push(task);
          delegatingFrom.set(task.parentAgentId, dList);
        }
      } else if (task.status === "completed") {
        worker.stats.completed += 1;
      } else if (task.status === "timeout" || task.status === "stalled") {
        worker.stats.timedOut += 1;
        if (!latestErrorByAgent.has(task.agentId)) {
          latestErrorByAgent.set(task.agentId, task);
        }
      } else {
        worker.stats.failed += 1;
        if (!latestErrorByAgent.has(task.agentId)) {
          latestErrorByAgent.set(task.agentId, task);
        }
      }

      const seenAt =
        task.status === "running"
          ? new Date(now).toISOString()
          : task.finishedAt || task.startedAt;
      if (!worker.lastSeenAt || Date.parse(seenAt) > Date.parse(worker.lastSeenAt)) {
        worker.lastSeenAt = seenAt;
      }
    }

    for (const agent of agentsMap.values()) {
      const outgoing = delegatingFrom.get(agent.id);
      const running = activeByAgent.get(agent.id);
      const apiOverride = this.apiAgentOverrides.get(agent.id);
      const recentError = latestErrorByAgent.get(agent.id);

      if (outgoing && outgoing.length > 0) {
        const first = outgoing[0];
        agent.state = "delegating";
        agent.activity = "thinking";
        agent.currentTaskId = first.id;
        agent.statusText = `Delegating → ${first.agentId}${first.lane ? ` (${first.lane})` : ""}`;
      } else if (running && running.length > 0) {
        const current = running[0];
        agent.state = current.activity === "reading" ? "reading" : "working";
        agent.activity = current.activity;
        agent.currentTaskId = current.id;
        agent.statusText = current.briefSummary;
      } else if (apiOverride) {
        agent.state = apiOverride.state;
        agent.activity = apiOverride.activity;
        agent.statusText = apiOverride.statusText;
      } else if (
        recentError &&
        recentError.finishedAt &&
        now - Date.parse(recentError.finishedAt) < ERROR_ALERT_WINDOW_MS
      ) {
        agent.state = "error";
        agent.activity = "idle";
        agent.currentTaskId = recentError.id;
        agent.statusText = recentError.errorMessage || `Recent ${recentError.status}`;
      } else if (!agent.installed && !this.demoMode) {
        agent.state = "offline";
        agent.activity = "idle";
        agent.statusText = "Not installed";
      } else {
        agent.state = "idle";
        agent.activity = "idle";
        agent.statusText = agent.installed ? "Standing by" : "Simulated (demo)";
      }
    }

    const edges: DelegationEdge[] = tasks
      .filter((t) => Boolean(t.parentAgentId) || t.source === "relay")
      .slice(0, 80)
      .map((t) => {
        const from = t.parentAgentId || "user";
        return {
          id: `edge:${t.id}`,
          fromAgentId: from,
          toAgentId: t.agentId,
          taskId: t.id,
          lane: t.lane,
          label: t.lane ? `${t.lane}` : t.model || "task",
          status: t.status,
          createdAt: t.startedAt,
          updatedAt: t.finishedAt || t.startedAt,
        };
      });

    const agents = Array.from(agentsMap.values()).map((agent) => ({
      ...agent,
      progression: computeProgression(tasks, agent.id, this.retired.get(agent.id)?.xp ?? 0),
    }));
    const employeeOfTheDayId = pickEmployeeOfTheDay(agents, tasks);

    const summary = {
      totalAgents: agents.length,
      readyAgents: agents.filter((a) => a.installed).length,
      activeTasks: tasks.filter((t) => t.status === "running").length,
      activeDelegations: tasks.filter((t) => t.status === "running" && Boolean(t.parentAgentId)).length,
      completedTasks: tasks.filter((t) => t.status === "completed").length,
      failedTasks: tasks.filter(
        (t) => t.status === "failed" || t.status === "timeout" || t.status === "stalled",
      ).length,
    };

    return {
      startedAt: this.startedAt,
      demoMode: this.demoMode,
      agents,
      lanes: this.lanes,
      tasks,
      edges,
      events: this.events,
      summary,
      employeeOfTheDayId,
    };
  }
}
