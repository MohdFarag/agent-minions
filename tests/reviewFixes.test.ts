import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { NotificationAlert } from "../src/shared/types.js";
import { parseRelayArtifactDir, type ParsedRelayArtifact } from "../src/server/artifactWatcher.js";
import { DemoSimulator } from "../src/server/demoSimulator.js";
import { startHttpServer, type ServerHandle } from "../src/server/httpServer.js";
import type { DetectedRelay } from "../src/server/processScanner.js";
import { MonitorStore } from "../src/server/store.js";

const tempDirs: string[] = [];
const servers: ServerHandle[] = [];

afterEach(async () => {
  vi.useRealTimers();
  while (servers.length > 0) await servers.pop()!.close();
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function relay(partial: Partial<DetectedRelay>): DetectedRelay {
  return {
    pid: 4242,
    ppid: 1,
    elapsedSec: 5,
    agentId: "codex",
    parentAgentId: "claude",
    lane: "feature",
    workdir: "/repos/api",
    model: null,
    effort: null,
    outDir: null,
    briefPath: null,
    readOnly: false,
    childPids: [],
    args: "node relay.mjs",
    ...partial,
  };
}

function artifact(dir: string, status: ParsedRelayArtifact["status"], extra: Partial<ParsedRelayArtifact> = {}): ParsedRelayArtifact {
  const now = new Date().toISOString();
  return {
    artifactDir: dir,
    agentId: "codex",
    parentHint: null,
    lane: "feature",
    model: null,
    effort: null,
    workdir: "/repos/api",
    status,
    activity: "idle",
    briefSummary: "Fix bug",
    briefFull: "Fix bug",
    startedAt: now,
    finishedAt: status === "running" ? null : now,
    durationMs: null,
    exitCode: status === "completed" ? 0 : 1,
    touchedFiles: [],
    finalMessage: null,
    errorMessage: status === "completed" ? null : "boom",
    recentLogs: [],
    chatTurns: [],
    tokenUsage: null,
    ...extra,
  } as ParsedRelayArtifact;
}

describe("HTTP API hardening", () => {
  it("rejects cross-site origins and non-JSON bodies, and keeps CLI requests working", async () => {
    const store = new MonitorStore({ dataDir: tempDir("am-fix-srv-") });
    const handle = await startHttpServer({
      store,
      demo: new DemoSimulator(store),
      onRefreshFleet: async () => {
        throw new Error("discovery broke");
      },
      port: 0,
    });
    servers.push(handle);
    const base = `http://127.0.0.1:${handle.port}`;
    const body = JSON.stringify({ agent: "agy", state: "working", task: "x" });

    const evil = await fetch(`${base}/api/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://evil.example" },
      body,
    });
    expect(evil.status).toBe(403);
    expect(evil.headers.get("access-control-allow-origin")).toBeNull();

    const plain = await fetch(`${base}/api/status`, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body,
    });
    expect(plain.status).toBe(415);

    const cli = await fetch(`${base}/api/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });
    expect(cli.status).toBe(200);

    const devServer = await fetch(`${base}/api/snapshot`, {
      headers: { Origin: "http://localhost:5173" },
    });
    expect(devServer.status).toBe(200);

    const refresh = await fetch(`${base}/api/fleet/refresh`, { method: "POST" });
    expect(refresh.status).toBe(500);
  });
});

describe("MonitorStore alerts and history", () => {
  it("alerts once when a relay:<pid> task reappears as a finished artifact, linking the old ID", () => {
    const store = new MonitorStore({ dataDir: tempDir("am-fix-store-") });
    const alerts: NotificationAlert[] = [];
    store.on("notification", (a: NotificationAlert) => alerts.push(a));

    store.updateProcessesAndArtifacts({ relays: [relay({})], standalone: [], workspaceDirs: [] }, []);
    store.emitNow();
    expect(store.getSnapshot().tasks.some((t) => t.id === "relay:4242")).toBe(true);

    store.updateProcessesAndArtifacts(
      { relays: [], standalone: [], workspaceDirs: [] },
      [artifact("/tmp/delegate-relay/run-1", "completed")],
    );
    store.emitNow();

    expect(alerts).toHaveLength(1);
    expect(alerts[0].taskId).toBe("artifact:/tmp/delegate-relay/run-1");
    expect(alerts[0].relatedTaskIds).toEqual(["relay:4242"]);
  });

  it("records unknown exits as activity without a failure or completion notification", () => {
    vi.useFakeTimers();
    const store = new MonitorStore({ dataDir: tempDir("am-fix-proc-") });
    const alerts: NotificationAlert[] = [];
    store.on("notification", (a: NotificationAlert) => alerts.push(a));

    store.updateProcessesAndArtifacts(
      {
        relays: [],
        standalone: [{ pid: 77, agentId: "claude", workdir: "/repos/x", elapsedSec: 3, args: "claude" }],
        workspaceDirs: [],
      } as never,
      [],
    );
    store.emitNow();
    store.updateProcessesAndArtifacts({ relays: [], standalone: [], workspaceDirs: [] }, []);
    store.emitNow();
    expect(alerts).toHaveLength(0);

    vi.advanceTimersByTime(11_000);
    store.emitNow();
    store.emitNow();
    expect(alerts).toHaveLength(0);
    const snap = store.getSnapshot();
    expect(snap.events.filter(e => e.type === "process_exit")).toEqual([
      expect.objectContaining({level: "info", agentId: "claude"}),
    ]);
    expect(snap.summary.failedTasks).toBe(0);
    expect(snap.summary.completedTasks).toBe(0);
  });

  it("alerts when /api/status goes idle and links the running task ID", () => {
    const store = new MonitorStore({ dataDir: tempDir("am-fix-idle-") });
    const alerts: NotificationAlert[] = [];
    store.on("notification", (a: NotificationAlert) => alerts.push(a));

    store.applyStarStatus({ agent: "agy", state: "working", task: "Refactor" });
    store.applyStarStatus({ agent: "agy", state: "idle" });

    expect(alerts).toHaveLength(1);
    expect(alerts[0].relatedTaskIds).toEqual(["api-status:agy"]);
  });

  it("saves and alerts a dispatch_end even when its task ID was used before", () => {
    const dataDir = tempDir("am-fix-reuse-");
    const store = new MonitorStore({ dataDir });
    const alerts: NotificationAlert[] = [];
    store.on("notification", (a: NotificationAlert) => alerts.push(a));

    for (const status of ["failed", "completed"] as const) {
      store.applyStructuredEvent({ type: "dispatch_start", taskId: "t-1", agentId: "codex", brief: "x" });
      store.emitNow();
      store.applyStructuredEvent({ type: "dispatch_end", taskId: "t-1", agentId: "codex", status });
      store.emitNow();
    }

    expect(alerts.map((a) => a.status)).toEqual(["failed", "completed"]);
    expect(new MonitorStore({ dataDir }).getSnapshot().tasks.find((t) => t.id === "t-1")?.status).toBe(
      "completed",
    );
  });

  it("updates a finished artifact whose result changes, and keeps history.jsonl bounded", () => {
    const dataDir = tempDir("am-fix-hist-");
    const store = new MonitorStore({ dataDir });
    const dir = "/tmp/delegate-relay/run-2";
    const empty = { relays: [], standalone: [], workspaceDirs: [] };

    store.updateProcessesAndArtifacts(empty, [artifact(dir, "stalled")]);
    store.updateProcessesAndArtifacts(empty, [artifact(dir, "completed")]);
    expect(store.getSnapshot().tasks.find((t) => t.id === `artifact:${dir}`)?.status).toBe("completed");

    for (let i = 0; i < 400; i++) {
      store.updateProcessesAndArtifacts(empty, [
        artifact(`/tmp/delegate-relay/bulk-${i}`, "completed", {
          startedAt: new Date(Date.now() + i).toISOString(),
        }),
      ]);
    }
    const lines = readFileSync(join(dataDir, "history.jsonl"), "utf8").trim().split("\n");
    expect(lines.length).toBeLessThanOrEqual(300);
  });
});

describe("artifact reading", () => {
  it("summarises a large brief from its first line", () => {
    const dir = tempDir("am-fix-brief-");
    const run = join(dir, "run");
    mkdirSync(run);
    writeFileSync(join(run, "brief.txt"), `# Real title\n${"filler line\n".repeat(5000)}`, "utf8");
    writeFileSync(join(run, "events.jsonl"), `${"x".repeat(200_000)}\n{"type":"assistant"}\n`, "utf8");
    writeFileSync(
      join(run, "result.json"),
      JSON.stringify({ status: "completed", agent: "codex", startedAt: "2026-12-07T10:00:00Z" }),
      "utf8",
    );
    const parsed = parseRelayArtifactDir(run);
    expect(parsed?.briefSummary).toBe("Real title");
  });
});

describe("retired history", () => {
  it("keeps XP and stats when old tasks are trimmed, without double counting after restart", () => {
    const dataDir = tempDir("am-fix-retire-");
    const store = new MonitorStore({ dataDir });
    const empty = { relays: [], standalone: [], workspaceDirs: [] };
    const base = Date.parse("2026-12-01T00:00:00Z");
    for (let i = 0; i < 160; i++) {
      store.updateProcessesAndArtifacts(empty, [
        artifact(`/tmp/delegate-relay/r-${i}`, "completed", {
          startedAt: new Date(base + i * 60_000).toISOString(),
          finishedAt: new Date(base + i * 60_000).toISOString(),
        }),
      ]);
    }
    const before = store.getSnapshot().agents.find((a) => a.id === "codex")!;
    expect(before.stats.completed).toBe(160);
    expect(before.progression?.xp).toBe(160 * 100);

    const reloaded = new MonitorStore({ dataDir }).getSnapshot().agents.find((a) => a.id === "codex")!;
    expect(reloaded.stats.completed).toBe(160);
    expect(reloaded.progression?.xp).toBe(160 * 100);
    const again = new MonitorStore({ dataDir }).getSnapshot().agents.find((a) => a.id === "codex")!;
    expect(again.progression?.xp).toBe(160 * 100);
  });
});

describe("third review fixes", () => {
  it("does not alert when a task misses one scan and comes back running", () => {
    vi.useFakeTimers();
    const store = new MonitorStore({ dataDir: tempDir("am-fix-blip-") });
    const alerts: NotificationAlert[] = [];
    store.on("notification", (a: NotificationAlert) => alerts.push(a));
    const withRelay = { relays: [relay({})], standalone: [], workspaceDirs: [] };

    store.updateProcessesAndArtifacts(withRelay, []);
    store.emitNow();
    store.updateProcessesAndArtifacts({ relays: [], standalone: [], workspaceDirs: [] }, []);
    store.emitNow();
    store.updateProcessesAndArtifacts(withRelay, []);
    store.emitNow();
    vi.advanceTimersByTime(15_000);
    store.emitNow();

    expect(alerts).toHaveLength(0);
  });

  it("marks a run with no result.json, no relay, and no recent writes as stalled", () => {
    const store = new MonitorStore({ dataDir: tempDir("am-fix-dead-") });
    const empty = { relays: [], standalone: [], workspaceDirs: [] };
    const old = Date.now() - 30 * 60_000;
    const dead = artifact("/tmp/kiro-delegate-dead", "running", {
      agentId: "kiro",
      startedAt: new Date(old).toISOString(),
      finishedAt: null,
      lastActivityMs: old,
    });
    const live = artifact("/tmp/kiro-delegate-live", "running", {
      agentId: "kiro",
      finishedAt: null,
      lastActivityMs: Date.now(),
    });

    store.updateProcessesAndArtifacts(empty, [dead, live]);
    const tasks = store.getSnapshot().tasks;
    expect(tasks.find((t) => t.id === "artifact:/tmp/kiro-delegate-dead")?.status).toBe("stalled");
    expect(tasks.find((t) => t.id === "artifact:/tmp/kiro-delegate-live")?.status).toBe("running");

    // A quiet run that still has its relay process stays running.
    store.updateProcessesAndArtifacts(
      { relays: [relay({ agentId: "kiro", outDir: "/tmp/kiro-delegate-dead" })], standalone: [], workspaceDirs: [] },
      [dead],
    );
    expect(
      store.getSnapshot().tasks.find((t) => t.id === "artifact:/tmp/kiro-delegate-dead")?.status,
    ).toBe("running");
  });
});
