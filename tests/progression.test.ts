import { describe, expect, it } from "vitest";
import { computeProgression, pickEmployeeOfTheDay } from "../src/server/progression.js";
import type { AgentInfo, DelegationTask } from "../src/shared/types.js";

function makeTask(overrides: Partial<DelegationTask>): DelegationTask {
  return {
    id: `t-${Math.random().toString(36).slice(2)}`,
    source: "relay",
    parentAgentId: null,
    agentId: "agy",
    lane: null,
    model: null,
    effort: null,
    status: "completed",
    activity: "idle",
    workdir: null,
    repoName: null,
    briefSummary: "task",
    briefFull: null,
    startedAt: "2026-12-07T10:00:00.000Z",
    finishedAt: "2026-12-07T10:05:00.000Z",
    durationMs: 300_000,
    exitCode: 0,
    touchedFiles: [],
    finalMessage: null,
    errorMessage: null,
    recentLogs: [],
    chatTurns: [],
    pid: null,
    artifactDir: null,
    ...overrides,
  };
}

describe("progression", () => {
  it("computes XP, levels, desk tiers, orchestrator bonus, and streaks", () => {
    const tasks: DelegationTask[] = [
      // Completed delegated task with 5 touched files: 100 + 50 + 40 = 190 XP -> Lv.2 (needs 150)
      makeTask({
        agentId: "agy",
        parentAgentId: "kiro",
        startedAt: "2026-12-07T08:00:00.000Z",
        touchedFiles: ["a", "b", "c", "d", "e"],
      }),
      // Failed task resets streak and grants 15 debugging XP -> total 205 XP
      makeTask({
        agentId: "agy",
        parentAgentId: "kiro",
        status: "failed",
        startedAt: "2026-12-07T09:00:00.000Z",
      }),
      // Two more wins -> streak 2, +280 XP -> total 485 XP -> Lv.3 Builder (150 + 250 = 400 needed for Lv.3)
      makeTask({
        agentId: "agy",
        parentAgentId: "kiro",
        startedAt: "2026-12-07T10:00:00.000Z",
      }),
      makeTask({
        agentId: "agy",
        parentAgentId: "kiro",
        startedAt: "2026-12-07T11:00:00.000Z",
      }),
    ];

    const agyProg = computeProgression(tasks, "agy");
    expect(agyProg.xp).toBe(485);
    expect(agyProg.level).toBe(3);
    expect(agyProg.title).toBe("Builder");
    expect(agyProg.deskTier).toBe(2);
    expect(agyProg.streak).toBe(2);

    // Kiro gets 35 XP per completed orchestrated task (3 completed = 105 XP)
    const kiroProg = computeProgression(tasks, "kiro");
    expect(kiroProg.xp).toBe(105);
    expect(kiroProg.level).toBe(1);
    expect(kiroProg.deskTier).toBe(1);
  });

  it("picks the installed agent with highest completed runs / XP as Employee of the Day", () => {
    const baseAgent = (id: string, completed: number, xp: number, installed = true): AgentInfo => ({
      id,
      name: id,
      binary: id,
      installed,
      authenticated: true,
      version: "1.0",
      path: `/usr/bin/${id}`,
      color: "#C95D3A",
      accentColor: "#E49576",
      role: "Worker",
      lanes: [],
      state: "idle",
      activity: "idle",
      statusText: "idle",
      currentTaskId: null,
      activePids: [],
      lastSeenAt: null,
      stats: { completed, failed: 0, timedOut: 0, active: 0 },
      quota: null,
      progression: {
        xp,
        level: 1,
        title: "Intern",
        deskTier: 1,
        xpInLevel: xp,
        xpForNextLevel: 150,
        streak: completed,
      },
    });

    expect(pickEmployeeOfTheDay([baseAgent("claude", 0, 0), baseAgent("agy", 0, 0)])).toBeNull();
    expect(
      pickEmployeeOfTheDay([
        baseAgent("claude", 2, 300),
        baseAgent("agy", 5, 900),
        baseAgent("codex", 9, 1200, false),
      ]),
    ).toBe("agy");
  });
});
