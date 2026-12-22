import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MonitorStore } from "../src/server/store";
import { DemoSimulator } from "../src/server/demoSimulator";

import { it, expect, vi } from "vitest";
import { slots, hit } from "../src/client/office/officeEngine";
import { sceneHeight } from "../src/client/office/sprites";
import { visibleFleet } from "../src/client/visibility";
import {
  detectRunningAgents,
  parseProcessTable,
} from "../src/server/processScanner";
import type { AgentInfo, MonitorSnapshot } from "../src/shared/types";

it("keeps every desk selectable and clear of the lounge as fleet size changes", () => {
  for (let n = 0; n <= 18; n++) {
    const agents = Array.from(
      { length: n },
      (_, i) => ({ id: String(i) }) as AgentInfo,
    );
    expect(hit(agents, 0, 0)).toBeNull();
    slots(n).forEach(({ x, y }, i) => {
      expect(y + 40).toBeLessThan(sceneHeight(n) - 64);
      for (const dx of [-55, 0, 55])
        for (const dy of [-36, 0, 36])
          expect(hit(agents, x + dx, y + dy)).toBe(String(i));
    });
  }
});

it("filters views and totals without deleting history", () => {
  const data = {
    agents: [
      { id: "agy", installed: true },
      { id: "codex", installed: true },
    ],
    tasks: [
      { agentId: "agy", status: "completed" },
      { agentId: "codex", status: "running" },
    ],
    lanes: [{ implementer: "codex" }],
    events: [{ agentId: "codex" }],
    edges: [{ fromAgentId: "agy", toAgentId: "codex" }],
  } as MonitorSnapshot;
  const filtered = visibleFleet(data, ["codex"]);
  expect(filtered.summary).toMatchObject({
    activeTasks: 0,
    completedTasks: 1,
    readyAgents: 1,
  });
  expect([...filtered.edges, ...filtered.events, ...filtered.lanes]).toEqual(
    [],
  );
  expect(visibleFleet(data, []).tasks).toHaveLength(2);
  expect(visibleFleet(data, ["codex", "agy"]).agents).toEqual([]);
});

it("recognizes short direct prompts and model flags while ignoring probes", () => {
  const rows = [
    "claude claude --model haiku -p say hello",
    "agy agy --model=fast --print say hello",
    "node node /bin/copilot --model small -p say hello",
    "codex codex exec -m luna hello",
    "opencode opencode run -m free hello",
    "kiro-cli kiro-cli chat --no-interactive --model qwen hello",
    "agy agy models",
    "kiro-cli kiro-cli whoami",
    "codex codex login status",
  ];
  const { standalone } = detectRunningAgents(
    parseProcessTable(
      rows.map((row, i) => String(i + 10) + " 1 1 " + row).join("\n"),
    ),
  );
  expect(standalone.map((p) => p.model)).toEqual([
    "haiku",
    "fast",
    "small",
    "luna",
    "free",
    "qwen",
  ]);
});

it("shows live handoffs, completed work and errors without polluting real run history", () => {
  vi.useFakeTimers();
  const dataDir = mkdtempSync(join(tmpdir(), "studio-test-"));
  const store = new MonitorStore({ dataDir });
  const demo = new DemoSimulator(store);
  try {
    demo.triggerScenario("failure");
    demo.triggerScenario("chain");
    expect(store.getSnapshot().summary.activeDelegations).toBeGreaterThan(2);
    vi.advanceTimersByTime(11200);
    const snap = store.getSnapshot();
    expect(snap.tasks.some((t) => t.status === "completed")).toBe(true);
    expect(snap.tasks.some((t) => t.status === "failed")).toBe(true);
    store.setDemoMode(false);
    expect(store.getSnapshot().tasks).toHaveLength(0);
    expect(new MonitorStore({ dataDir }).getSnapshot().tasks).toHaveLength(0);
  } finally {
    demo.stop();
    vi.useRealTimers();
  }
});
