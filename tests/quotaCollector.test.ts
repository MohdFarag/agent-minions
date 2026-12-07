import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildClaudeQuota,
  parseAgyUsage,
  readCodexQuota,
} from "../src/server/quotaCollector.js";
import type { DelegationTask } from "../src/shared/types.js";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("quotaCollector", () => {
  it("parses `agy usage` tab-separated quota output", () => {
    const sample = [
      "Gemini Models\tWeekly Limit Remaining\t29%\t2026-12-13T19:05:06Z",
      "Gemini Models\tFive Hour Limit Remaining\t96%\t2026-12-07T19:39:41Z",
      "Claude and GPT models\tWeekly Limit Remaining\t50%\t2026-12-08T19:18:38Z",
      "Claude and GPT models\tFive Hour Limit Remaining\t100%\t1970-01-01T00:00:00Z",
    ].join("\n");

    const quota = parseAgyUsage(sample);
    expect(quota).not.toBeNull();
    expect(quota?.source).toBe("cli");
    expect(quota?.primaryRemainingPct).toBe(29);
    expect(quota?.windows).toHaveLength(4);
    expect(quota?.windows[0].label).toBe("Gemini · Weekly");
    expect(quota?.windows[0].remainingPct).toBe(29);
    expect(quota?.windows[3].resetsAt).toBeNull();
  });

  it("extracts Codex rate_limits from the newest rollout JSONL file", () => {
    const fakeHome = mkdtempSync(join(tmpdir(), "am-codex-q-"));
    tempDirs.push(fakeHome);

    const sessionDir = join(fakeHome, ".codex", "sessions", "2026", "12", "07");
    mkdirSync(sessionDir, { recursive: true });
    writeFileSync(
      join(sessionDir, "rollout-2026-12-07T10-00-00.jsonl"),
      [
        JSON.stringify({ type: "session_meta", id: "1" }),
        JSON.stringify({
          type: "event_msg",
          payload: {
            type: "token_count",
            rate_limits: {
              limit_id: "codex",
              primary: { used_percent: 35.0, window_minutes: 300, resets_at: 1796517203 },
              secondary: null,
            },
          },
        }),
      ].join("\n") + "\n",
      "utf8",
    );

    const quota = readCodexQuota(fakeHome);
    expect(quota).not.toBeNull();
    expect(quota?.source).toBe("session");
    expect(quota?.primaryRemainingPct).toBe(65);
    expect(quota?.windows[0].label).toBe("5h Window");
    expect(quota?.windows[0].usedPct).toBe(35);
    expect(quota?.windows[0].resetsAt).toMatch(/^2026-/);
  });

  it("summarizes tracked Claude token usage and cost", () => {
    const tasks: DelegationTask[] = [
      {
        id: "t1",
        source: "relay",
        parentAgentId: "kiro",
        agentId: "claude",
        lane: "review",
        model: "opus",
        effort: "high",
        status: "completed",
        activity: "idle",
        workdir: "/repo",
        repoName: "repo",
        briefSummary: "Review plan",
        briefFull: null,
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        durationMs: 1000,
        exitCode: 0,
        touchedFiles: [],
        finalMessage: null,
        errorMessage: null,
        recentLogs: [],
        chatTurns: [],
        tokenUsage: { inputTokens: 12000, outputTokens: 3000, costUsd: 0.45 },
        pid: null,
        artifactDir: null,
      },
    ];

    const quota = buildClaudeQuota(tasks);
    expect(quota.source).toBe("runs");
    expect(quota.primaryRemainingPct).toBeNull();
    expect(quota.summary).toContain("15.0k tok");
    expect(quota.summary).toContain("$0.45");
  });
});
