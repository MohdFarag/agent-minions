import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { DemoSimulator } from "../src/server/demoSimulator.js";
import { startHttpServer, type ServerHandle } from "../src/server/httpServer.js";
import { readQuotaCacheFile } from "../src/server/quotaCollector.js";
import { MonitorStore } from "../src/server/store.js";

let dataDir: string;
let store: MonitorStore;
let handle: ServerHandle;

const start = () =>
  startHttpServer({ store, demo: new DemoSimulator(store), onRefreshFleet: async () => {}, port: 0 });

beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "am-hard-test-"));
  store = new MonitorStore({ dataDir });
  handle = await start();
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await handle.close();
  rmSync(dataDir, { recursive: true, force: true });
});

/** fetch() normalizes the URL and refuses to set Host, so send raw requests. */
function raw(path: string, headers: Record<string, string> = {}): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port: handle.port, path, headers, agent: false }, (res) => {
      res.resume();
      res.on("end", () => resolve(res.statusCode ?? 0));
    });
    req.on("error", reject);
    req.end();
  });
}

const post = (path: string, body: unknown) =>
  fetch(`http://127.0.0.1:${handle.port}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

function wsOpens(host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${handle.port}/ws`, {
      headers: { Host: host, Origin: `http://${host}` },
    });
    ws.once("open", () => {
      ws.close();
      resolve(true);
    });
    ws.once("error", () => resolve(false));
  });
}

describe("request hardening", () => {
  it("answers 400 to an unparsable URL and keeps running", async () => {
    expect(await raw("//")).toBe(400);
    expect(await raw("/api/health")).toBe(200);
  });

  it("refuses rebound host names over HTTP and WebSocket", async () => {
    const evil = `evil.example:${handle.port}`;
    expect(await raw("/api/snapshot", { Host: evil })).toBe(403);
    expect(await raw("/api/snapshot", { Host: evil, Origin: `http://${evil}` })).toBe(403);
    expect(await wsOpens(evil)).toBe(false);

    for (const name of ["localhost", "127.0.0.1", "[::1]", "192.168.1.20", "minions.localhost"]) {
      expect(await raw("/api/health", { Host: `${name}:4747` }), name).toBe(200);
    }
    expect(await wsOpens(`localhost:${handle.port}`)).toBe(true);
  });

  it("serves names listed in AGENT_MINIONS_ALLOWED_HOSTS", async () => {
    await handle.close();
    vi.stubEnv("AGENT_MINIONS_ALLOWED_HOSTS", "studio.lan, other.lan");
    handle = await start();
    expect(await raw("/api/health", { Host: "studio.lan:4747" })).toBe(200);
    expect(await raw("/api/health", { Host: "evil.example" })).toBe(403);
  });
});

describe("payload validation", () => {
  it.each([
    ["/api/events", { type: "dispatch_end", agentId: "codex", touchedFiles: "oops" }],
    ["/api/events", { type: "dispatch_start", agentId: "codex", brief: 5 }],
    ["/api/events", { type: "nope", agentId: "codex" }],
    ["/api/events", { type: "dispatch_end", agentId: "codex", status: "great" }],
    ["/api/events", []],
    ["/api/status", { state: "working", detail: {} }],
    ["/api/quota", { agentId: "codex", quota: { summary: "x" } }],
    ["/api/quota", { quotas: { codex: { summary: "x", windows: [null] } } }],
  ])("rejects a malformed %s body: %j", async (path, body) => {
    expect((await post(path, body)).status).toBe(400);
    expect(store.getSnapshot().tasks).toEqual([]);
    expect(store.getPushedQuotas().size).toBe(0);
  });

  it("still accepts null optional fields, as send-event.mjs sends them", async () => {
    const res = await post("/api/events", {
      type: "dispatch_start", agentId: "codex", parentAgentId: null, lane: null, errorMessage: null,
    });
    expect(res.status).toBe(200);
  });

  it("repairs bad tasks already saved in history and drops unusable ones", () => {
    const good = { id: "a", agentId: "codex", status: "completed", startedAt: new Date().toISOString() };
    writeFileSync(
      join(dataDir, "history.jsonl"),
      [{ ...good, touchedFiles: "oops", briefFull: "Do it" }, { ...good, id: "b", startedAt: "never" }]
        .map((t) => JSON.stringify(t))
        .join("\n"),
    );
    const { tasks } = new MonitorStore({ dataDir }).getSnapshot();
    expect(tasks.map((t) => t.id)).toEqual(["a"]);
    expect(tasks[0]).toMatchObject({ touchedFiles: [], recentLogs: [], briefSummary: "Delegated task" });
    expect(tasks[0].chatTurns[0].content).toBe("Do it");
  });

  it("skips malformed entries in quota-cache.json", () => {
    vi.stubEnv("AGENT_MINIONS_DATA_DIR", dataDir);
    writeFileSync(
      join(dataDir, "quota-cache.json"),
      JSON.stringify({ agy: { summary: "ok", windows: [] }, codex: { summary: "x" } }),
    );
    expect(Object.keys(readQuotaCacheFile(dataDir))).toEqual(["agy"]);
  });
});
