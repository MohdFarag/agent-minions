import type { DelegationTask, TaskActivity, TaskStatus } from "../shared/types.js";
import { parseChatTurns } from "./artifactWatcher.js";
import type { MonitorStore } from "./store.js";

interface ScenarioSpec {
  parentAgentId: string;
  agentId: string;
  lane: string;
  model: string;
  effort: string;
  repoName: string;
  workdir: string;
  briefSummary: string;
  briefFull: string;
  durationTicks: number;
  outcome: TaskStatus;
  touchedFiles: string[];
  finalMessage: string | null;
  errorMessage: string | null;
  logs: string[];
}

const SCENARIOS: ScenarioSpec[] = [
  {
    parentAgentId: "agy",
    agentId: "codex",
    lane: "feature",
    model: "gpt-6.2-sol",
    effort: "high",
    repoName: "billing-api",
    workdir: "/home/dev/projects/billing-api",
    briefSummary: "Implement Stripe webhook signature verification & idempotency store",
    briefFull:
      "Add HMAC verification middleware for /webhooks/stripe, persist processed event IDs, and add unit tests for replay attacks.",
    durationTicks: 6,
    outcome: "completed",
    touchedFiles: ["src/webhooks/stripe.ts", "src/db/idempotency.ts", "tests/stripe.test.ts"],
    finalMessage: "Implemented webhook verification + idempotency table. All 14 tests passing.",
    errorMessage: null,
    logs: [
      "[tool] Read src/webhooks/stripe.ts",
      "[tool] Edit src/webhooks/stripe.ts",
      "[tool] Write tests/stripe.test.ts",
      "[tool] Bash npm test -- stripe.test.ts (14 passed)",
    ],
  },
  {
    parentAgentId: "claude",
    agentId: "opencode",
    lane: "tests",
    model: "openai/gpt-6-astra",
    effort: "medium",
    repoName: "auth-gateway",
    workdir: "/home/dev/projects/auth-gateway",
    briefSummary: "Add integration tests for OAuth2 PKCE refresh token rotation",
    briefFull:
      "Write integration tests covering token rotation, expired refresh token rejection, and concurrent refresh race conditions.",
    durationTicks: 5,
    outcome: "completed",
    touchedFiles: ["tests/pkce-rotation.spec.ts"],
    finalMessage: "Added 8 PKCE rotation tests; coverage increased from 72% to 91%.",
    errorMessage: null,
    logs: [
      "[tool] Grep refresh_token src/",
      "[tool] Write tests/pkce-rotation.spec.ts",
      "[tool] Bash vitest run tests/pkce-rotation.spec.ts",
    ],
  },
  {
    parentAgentId: "codex",
    agentId: "kiro",
    lane: "review",
    model: "claude-sonnet",
    effort: "medium",
    repoName: "checkout-ui",
    workdir: "/home/dev/projects/checkout-ui",
    briefSummary: "Audit CartDrawer accessibility and keyboard trap regressions",
    briefFull:
      "Review CartDrawer.tsx for WCAG 2.1 AA compliance, Escape handling, and focus restoration on close.",
    durationTicks: 5,
    outcome: "failed",
    touchedFiles: [],
    finalMessage: null,
    errorMessage: "kiro-cli exited 1: OAuth session expired. Run `kiro-cli login` to re-authenticate.",
    logs: [
      "[tool] read_file src/components/CartDrawer.tsx",
      "[stderr] Error: token expired while calling Kiro upstream",
    ],
  },
  {
    parentAgentId: "agy",
    agentId: "claude",
    lane: "architecture",
    model: "opus",
    effort: "high",
    repoName: "agent-minions",
    workdir: "/home/dev/projects/agent-minions",
    briefSummary: "Design lock-free event compaction pipeline for WebSocket snapshots",
    briefFull:
      "Analyze memory footprint of long-running event buffers and propose ring-buffer compaction.",
    durationTicks: 7,
    outcome: "completed",
    touchedFiles: ["src/server/store.ts"],
    finalMessage: "Replaced unbounded arrays with bounded ring buffers; RSS stabilized at 42MB.",
    errorMessage: null,
    logs: [
      "[tool] Read src/server/store.ts",
      "[tool] Edit src/server/store.ts",
      "[tool] Bash npm run typecheck",
    ],
  },
  {
    parentAgentId: "claude",
    agentId: "copilot",
    lane: "docs",
    model: "gpt-5.4",
    effort: "low",
    repoName: "sdk-core",
    workdir: "/home/dev/projects/sdk-core",
    briefSummary: "Update OpenAPI examples and CLI migration guide",
    briefFull: "Sync README migration snippet with v2.4 breaking config flags.",
    durationTicks: 6,
    outcome: "timeout",
    touchedFiles: ["README.md"],
    finalMessage: null,
    errorMessage: "Watchdog timeout after 300s waiting on interactive credential prompt.",
    logs: [
      "[tool] Read README.md",
      "[tool] Edit README.md",
      "[watchdog] Killed after 300s timeout",
    ],
  },
];

const ACTIVITIES: TaskActivity[] = ["reading", "typing", "shell", "typing"];

export class DemoSimulator {
  private timer: NodeJS.Timeout | null = null;
  private tickCount = 0;
  private scenarioIndex = 0;
  private activeMeta = new Map<string, { spec: ScenarioSpec; ticksLeft: number; logIdx: number }>();

  constructor(private readonly store: MonitorStore) {}

  public start(): void {
    if (this.timer) return;
    this.seedInitial();
    this.timer = setInterval(() => this.tick(), 1600);
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.activeMeta.clear();
  }

  private seedInitial(): void {
    this.spawnScenario(SCENARIOS[0]);
    this.spawnScenario(SCENARIOS[1]);
  }

  public triggerScenario(kind: "success" | "failure" | "chain" = "success"): void {
    if (!this.store.isDemoMode()) {
      this.store.setDemoMode(true);
      this.start();
    }
    if (kind === "failure") {
      const failSpec = SCENARIOS.find((s) => s.outcome === "failed" || s.outcome === "timeout") || SCENARIOS[2];
      this.spawnScenario(failSpec);
      return;
    }
    if (kind === "chain") {
      this.spawnScenario(SCENARIOS[3]);
      this.spawnScenario(SCENARIOS[0]);
      return;
    }
    this.spawnScenario(SCENARIOS[this.scenarioIndex % SCENARIOS.length]);
    this.scenarioIndex += 1;
  }

  private spawnScenario(spec: ScenarioSpec): void {
    const id = `demo:${spec.agentId}:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`;
    const initialLogs = [spec.logs[0] || `[init] Starting ${spec.lane}`];
    const task: DelegationTask = {
      id,
      source: "demo",
      parentAgentId: spec.parentAgentId,
      agentId: spec.agentId,
      lane: spec.lane,
      model: spec.model,
      effort: spec.effort,
      status: "running",
      activity: "reading",
      workdir: spec.workdir,
      repoName: spec.repoName,
      briefSummary: spec.briefSummary,
      briefFull: spec.briefFull,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      durationMs: 0,
      exitCode: null,
      touchedFiles: [],
      finalMessage: null,
      errorMessage: null,
      recentLogs: initialLogs,
      chatTurns: parseChatTurns({
        briefFull: spec.briefFull,
        eventsRaw: initialLogs.join("\n"),
        agentId: spec.agentId,
        parentAgentId: spec.parentAgentId,
        status: "running",
      }),
      tokenUsage: null,
      pid: null,
      artifactDir: null,
    };
    this.activeMeta.set(id, { spec, ticksLeft: spec.durationTicks, logIdx: 1 });
    this.store.upsertDemoTask(task, {
      message: `${spec.parentAgentId} delegated [${spec.lane}] to ${spec.agentId}`,
      level: "info",
    });
  }

  private tick(): void {
    if (!this.store.isDemoMode()) {
      this.stop();
      return;
    }
    this.tickCount += 1;

    const currentTasks = new Map(this.store.getDemoTasks().map((t) => [t.id, t]));
    for (const [id, meta] of Array.from(this.activeMeta.entries())) {
      const task = currentTasks.get(id);
      if (!task) {
        this.activeMeta.delete(id);
        continue;
      }

      meta.ticksLeft -= 1;
      const elapsed = Math.max(0, Date.now() - Date.parse(task.startedAt));

      if (meta.ticksLeft <= 0) {
        const ok = meta.spec.outcome === "completed";
        const finished: DelegationTask = {
          ...task,
          status: meta.spec.outcome,
          activity: "idle",
          finishedAt: new Date().toISOString(),
          durationMs: elapsed,
          exitCode: ok ? 0 : meta.spec.outcome === "timeout" ? 124 : 1,
          touchedFiles: meta.spec.touchedFiles,
          finalMessage: meta.spec.finalMessage,
          errorMessage: meta.spec.errorMessage,
          recentLogs: meta.spec.logs,
          chatTurns: parseChatTurns({
            briefFull: task.briefFull,
            eventsRaw: meta.spec.logs.join("\n"),
            finalMessage: meta.spec.finalMessage,
            errorMessage: meta.spec.errorMessage,
            agentId: task.agentId,
            parentAgentId: task.parentAgentId,
            status: meta.spec.outcome,
          }),
        };
        this.activeMeta.delete(id);
        this.store.upsertDemoTask(finished, {
          message: ok
            ? `${task.agentId} completed [${task.lane}] in ${Math.round(elapsed / 1000)}s`
            : `${task.agentId} ${meta.spec.outcome} on [${task.lane}]: ${meta.spec.errorMessage}`,
          level: ok ? "success" : "error",
        });
      } else {
        const nextLog = meta.spec.logs[meta.logIdx % meta.spec.logs.length];
        meta.logIdx += 1;
        const recentLogs = nextLog
          ? [...task.recentLogs.slice(-15), nextLog]
          : task.recentLogs;
        const updated: DelegationTask = {
          ...task,
          activity: ACTIVITIES[this.tickCount % ACTIVITIES.length],
          durationMs: elapsed,
          recentLogs,
          chatTurns: parseChatTurns({
            briefFull: task.briefFull,
            eventsRaw: recentLogs.join("\n"),
            agentId: task.agentId,
            parentAgentId: task.parentAgentId,
            status: "running",
          }),
        };
        this.store.upsertDemoTask(updated);
      }
    }

    if (this.activeMeta.size < 2 && this.tickCount % 2 === 0) {
      this.spawnScenario(SCENARIOS[this.scenarioIndex % SCENARIOS.length]);
      this.scenarioIndex += 1;
    }
  }
}
