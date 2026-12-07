import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseEventsJsonlTail, scanRelayArtifacts } from "../src/server/artifactWatcher.js";

const tempRoots: string[] = [];

afterEach(() => {
  while (tempRoots.length > 0) {
    const dir = tempRoots.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("artifactWatcher", () => {
  it("parses completed, failed, timeout, and Kiro relay artifact directories", () => {
    const root = mkdtempSync(join(tmpdir(), "am-art-test-"));
    tempRoots.push(root);

    const relayRoot = join(root, "delegate-relay");
    const runCompleted = join(relayRoot, "api-2026-12-07T10-00-00");
    const runTimeout = join(relayRoot, "web-2026-12-07T10-05-00");
    const kiroRun = join(root, "kiro-delegate-abc123");

    mkdirSync(runCompleted, { recursive: true });
    mkdirSync(runTimeout, { recursive: true });
    mkdirSync(kiroRun, { recursive: true });

    writeFileSync(join(runCompleted, "brief.txt"), "# Fix auth bug\nUpdate JWT validation", "utf8");
    writeFileSync(
      join(runCompleted, "events.jsonl"),
      JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "Edit" }] } }) + "\n",
      "utf8",
    );
    writeFileSync(
      join(runCompleted, "result.json"),
      JSON.stringify({
        schema: "delegate-relay.result.v1",
        lane: "feature",
        workdir: "/repos/api",
        model: "gpt-6.2-sol",
        effort: "high",
        codexVersion: "codex-cli 0.172.0",
        startedAt: "2026-12-07T10:00:00.000Z",
        finishedAt: "2026-12-07T10:00:12.000Z",
        status: "completed",
        exitCode: 0,
        touchedFiles: ["src/auth.ts"],
        finalMessage: "All tests pass",
      }),
      "utf8",
    );

    writeFileSync(join(runTimeout, "brief.txt"), "Run full regression suite", "utf8");
    writeFileSync(
      join(runTimeout, "result.json"),
      JSON.stringify({
        schema: "delegate-relay.result.v1",
        lane: "tests",
        workdir: "/repos/web",
        claudeVersion: "2.1.332",
        startedAt: "2026-12-07T10:05:00.000Z",
        finishedAt: "2026-12-07T10:10:00.000Z",
        status: "timeout",
        exitCode: 124,
        error: "Watchdog expired after 300s",
      }),
      "utf8",
    );

    writeFileSync(
      join(kiroRun, "result.json"),
      JSON.stringify({
        status: "completed",
        exitCode: 0,
        finalMessage: "Refactored header",
        gitStatusBefore: " M package.json\n",
        gitStatusAfter: " M package.json\n M src/Header.tsx\n",
      }),
      "utf8",
    );

    const parsed = scanRelayArtifacts(root);
    expect(parsed).toHaveLength(3);

    const codexArt = parsed.find((p) => p.agentId === "codex");
    expect(codexArt?.status).toBe("completed");
    expect(codexArt?.briefSummary).toBe("Fix auth bug");
    expect(codexArt?.touchedFiles).toEqual(["src/auth.ts"]);
    expect(codexArt?.durationMs).toBe(12000);

    const claudeArt = parsed.find((p) => p.agentId === "claude");
    expect(claudeArt?.status).toBe("timeout");
    expect(claudeArt?.errorMessage).toContain("Watchdog expired");

    const kiroArt = parsed.find((p) => p.agentId === "kiro");
    expect(kiroArt?.status).toBe("completed");
    expect(kiroArt?.touchedFiles).toEqual(["src/Header.tsx"]);
  });

  it("discovers workspace .agents/tasks runs with tool & parentHint attribution", () => {
    const root = mkdtempSync(join(tmpdir(), "am-ws-test-"));
    tempRoots.push(root);

    const worktree = join(root, "erpoida-worktrees", "kiro");
    const sliceDir = join(worktree, ".agents", "tasks", "impl", "slice-1f-run");
    const reviewDir = join(worktree, ".agents", "tasks", "plan-review", "round3");
    mkdirSync(sliceDir, { recursive: true });
    mkdirSync(reviewDir, { recursive: true });

    writeFileSync(join(sliceDir, "brief.txt"), "Implement slice 1f-a and run verification gates", "utf8");
    writeFileSync(
      join(sliceDir, "agy.log"),
      [
        "I1207 10:28:47.080353       1 resolver.go:85] Model ID resolved",
        "I1207 10:28:47.081329      23 server.go:2994] Starting language server",
        "[tool] Edit apps/api/src/flows/flows.service.ts",
      ].join("\n") + "\n",
      "utf8",
    );
    writeFileSync(
      join(sliceDir, "result.json"),
      JSON.stringify({
        schema: "delegate-relay.result.v1",
        tool: "agy",
        workdir: worktree,
        model: "gemini-4-neon-xhigh",
        agyVersion: "1.5.21",
        startedAt: "2026-12-07T08:28:45.537Z",
        finishedAt: "2026-12-07T08:58:56.223Z",
        status: "failed",
        exitCode: 3,
        finalMessage: "Caught scope-guard.spec.ts failure.",
        touchedFiles: [" M apps/api/src/flows/flows.service.ts", "?? apps/api/src/packs/new.ts"],
      }),
      "utf8",
    );

    writeFileSync(join(reviewDir, "brief.txt"), "Review plan round 3", "utf8");
    writeFileSync(
      join(reviewDir, "result.json"),
      JSON.stringify({
        schema: "delegate-relay.result.v1",
        tool: "claude",
        workdir: worktree,
        model: "opus",
        claudeVersion: "2.1.332",
        startedAt: "2026-12-07T07:00:00.000Z",
        finishedAt: "2026-12-07T07:05:00.000Z",
        status: "completed",
        exitCode: 0,
        total_cost_usd: 0.72,
        usage: { input_tokens: 8000, output_tokens: 2000 },
      }),
      "utf8",
    );

    const parsed = scanRelayArtifacts(root, [], 48 * 60 * 60 * 1000, [worktree]);
    expect(parsed).toHaveLength(2);

    const agyTask = parsed.find((p) => p.artifactDir === realpathSync(sliceDir));
    expect(agyTask).toBeDefined();
    expect(agyTask?.agentId).toBe("agy");
    expect(agyTask?.parentHint).toBe("kiro");
    expect(agyTask?.status).toBe("failed");
    expect(agyTask?.exitCode).toBe(3);
    expect(agyTask?.touchedFiles).toEqual([
      "apps/api/src/flows/flows.service.ts",
      "apps/api/src/packs/new.ts",
    ]);
    // Verify Go glog boilerplate is filtered and prompt/tool/assistant/error turns are built
    expect(agyTask?.chatTurns.some((t) => t.role === "prompt")).toBe(true);
    expect(agyTask?.chatTurns.some((t) => t.role === "tool" && t.toolName === "Edit")).toBe(true);
    expect(agyTask?.chatTurns.some((t) => t.role === "error")).toBe(true);
    expect(agyTask?.chatTurns.some((t) => t.content.includes("resolver.go"))).toBe(false);

    const claudeTask = parsed.find((p) => p.artifactDir === realpathSync(reviewDir));
    expect(claudeTask?.agentId).toBe("claude");
    expect(claudeTask?.parentHint).toBe("kiro");
    expect(claudeTask?.status).toBe("completed");
    expect(claudeTask?.tokenUsage).toEqual({
      inputTokens: 8000,
      outputTokens: 2000,
      cacheReadTokens: undefined,
      costUsd: 0.72,
    });
  });

  it("infers activity from JSONL stream tail", () => {
    const reading = parseEventsJsonlTail(
      JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "Grep" }] } }),
    );
    expect(reading.activity).toBe("reading");

    const typing = parseEventsJsonlTail(
      JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "Write" }] } }),
    );
    expect(typing.activity).toBe("typing");
  });
});
