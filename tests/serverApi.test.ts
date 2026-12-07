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
  it("handles status pushes, structured delegation events, quotas, and WS notifications", async () => {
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
          color: "#3A6EA5",
          accentColor: "#7AB0E2",
          role: "Orchestrator",
          lanes: ["ui"],
          state: "idle",
          activity: "idle",
          statusText: "Standing by",
          currentTaskId: null,
          activePids: [],
          lastSeenAt: null,
          stats: { completed: 0, failed: 0, timedOut: 0, active: 0 },
          quota: null,
        },
        {
          id: "codex",
          name: "Codex CLI",
          binary: "codex",
          installed: true,
          authenticated: true,
          version: "0.172.0",
          path: "/usr/bin/codex",
          color: "#3D7A52",
          accentColor: "#72B086",
          role: "Worker",
          lanes: ["feature"],
          state: "idle",
          activity: "idle",
          statusText: "Standing by",
          currentTaskId: null,
          activePids: [],
          lastSeenAt: null,
          stats: { completed: 0, failed: 0, timedOut: 0, active: 0 },
          quota: null,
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

    const wsMessages: Array<{ type: string; payload: Record<string, unknown> }> = [];
    const ws = new WebSocket(`ws://127.0.0.1:${handle.port}/ws`);
    await new Promise<void>((resolve, reject) => {
      ws.once("message", (raw) => {
        wsMessages.push(JSON.parse(raw.toString()));
        resolve();
      });
      ws.once("error", reject);
    });
    expect(wsMessages).toHaveLength(1);

    ws.on("message", (raw) => {
      wsMessages.push(JSON.parse(raw.toString()));
    });

    // Test POST /api/quota
    const quotaRes = await fetch(`${base}/api/quota`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        quotas: {
          agy: {
            source: "cli",
            updatedAt: new Date().toISOString(),
            primaryRemainingPct: 42,
            summary: "42% Weekly",
            windows: [{ label: "Gemini · Weekly", remainingPct: 42 }],
          },
        },
      }),
    });
    expect(quotaRes.status).toBe(200);

    // Test Star-Office-compatible /api/status
    const starRes = await fetch(`${base}/api/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ agent: "agy", state: "researching", detail: "Reading docs" }),
    });
    expect(starRes.status).toBe(200);

    // Test structured delegation start -> end + notification emission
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
    expect(agyRunning.quota.primaryRemainingPct).toBe(42);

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

    // Trigger explicit test notification endpoint
    const testNotifRes = await fetch(`${base}/api/notifications/test`, { method: "POST" });
    expect(testNotifRes.status).toBe(200);

    await new Promise((r) => setTimeout(r, 80));

    snap = await (await fetch(`${base}/api/snapshot`)).json();
    expect(snap.summary.completedTasks).toBe(1);
    expect(snap.edges.some((e: { taskId: string }) => e.taskId === "t-100")).toBe(true);

    const notifMessages = wsMessages.filter((m) => m.type === "notification");
    expect(notifMessages.length).toBeGreaterThanOrEqual(2);
    expect(notifMessages.some((m) => m.payload.taskId === "t-100")).toBe(true);

    const reloaded = new MonitorStore({ dataDir });
    expect(reloaded.getSnapshot().tasks.some((t) => t.id === "t-100")).toBe(true);

    ws.close();
  });
});
