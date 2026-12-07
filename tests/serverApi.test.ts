import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { DemoSimulator } from "../src/server/demoSimulator.js";
import { startHttpServer, type ServerHandle } from "../src/server/httpServer.js";
import { MonitorStore } from "../src/server/store.js";

const tempDirs: string[] = [];
const servers: ServerHandle[] = [];

afterEach(async () => {
  while (servers.length > 0) {
    await servers.pop()!.close();
  }
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("httpServer + MonitorStore API", () => {
  it("handles Star-Office status pushes, structured delegation events, and WebSocket broadcasts", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "am-srv-test-"));
    tempDirs.push(dataDir);

    const store = new MonitorStore({ dataDir });
    store.setFleet(
      [
        {
          id: "agy",
          name: "Antigravity",
          binary: "agy",
          installed: true,
          authenticated: null,
          version: "1.5.25",
          path: "/usr/bin/agy",
          color: "#38bdf8",
          accentColor: "#bae6fd",
          role: "Orchestrator",
          lanes: ["ui"],
          state: "idle",
          activity: "idle",
          statusText: "Standing by",
          currentTaskId: null,
          activePids: [],
          lastSeenAt: null,
          stats: { completed: 0, failed: 0, timedOut: 0, active: 0 },
        },
        {
          id: "codex",
          name: "Codex CLI",
          binary: "codex",
          installed: true,
          authenticated: true,
          version: "0.172.0",
          path: "/usr/bin/codex",
          color: "#22c55e",
          accentColor: "#86efac",
          role: "Worker",
          lanes: ["feature"],
          state: "idle",
          activity: "idle",
          statusText: "Standing by",
          currentTaskId: null,
          activePids: [],
          lastSeenAt: null,
          stats: { completed: 0, failed: 0, timedOut: 0, active: 0 },
        },
      ],
      [{ name: "feature", implementer: "codex", source: "global" }],
    );

    const demo = new DemoSimulator(store);
    const handle = await startHttpServer({
      store,
      demo,
      onRefreshFleet: async () => {},
      port: 0,
    });
    servers.push(handle);

    const base = `http://127.0.0.1:${handle.port}`;

    // Connect WebSocket and verify initial snapshot arrives
    const wsMessages: unknown[] = [];
    const ws = new WebSocket(`ws://127.0.0.1:${handle.port}/ws`);
    await new Promise<void>((resolve, reject) => {
      ws.once("message", (raw) => {
        wsMessages.push(JSON.parse(raw.toString()));
        resolve();
      });
      ws.once("error", reject);
    });
    expect(wsMessages).toHaveLength(1);

    // Test Star-Office-compatible /api/status
    const starRes = await fetch(`${base}/api/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ agent: "agy", state: "researching", detail: "Reading docs" }),
    });
    expect(starRes.status).toBe(200);

    // Test structured delegation start -> end
    const startRes = await fetch(`${base}/api/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "dispatch_start",
        taskId: "t-100",
        parentAgentId: "agy",
        agentId: "codex",
        lane: "feature",
        brief: "Implement login endpoint",
      }),
    });
    expect(startRes.status).toBe(200);

    let snap = await (await fetch(`${base}/api/snapshot`)).json();
    expect(snap.summary.activeDelegations).toBe(1);
    const agyRunning = snap.agents.find((a: { id: string }) => a.id === "agy");
    expect(agyRunning.state).toBe("delegating");

    const endRes = await fetch(`${base}/api/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "dispatch_end",
        taskId: "t-100",
        agentId: "codex",
        status: "completed",
        exitCode: 0,
        touchedFiles: ["src/login.ts"],
      }),
    });
    expect(endRes.status).toBe(200);

    snap = await (await fetch(`${base}/api/snapshot`)).json();
    expect(snap.summary.completedTasks).toBe(1);
    expect(snap.edges.some((e: { taskId: string }) => e.taskId === "t-100")).toBe(true);

    // Verify persistence across new store instance
    const reloaded = new MonitorStore({ dataDir });
    expect(reloaded.getSnapshot().tasks.some((t) => t.id === "t-100")).toBe(true);

    ws.close();
  });
});
