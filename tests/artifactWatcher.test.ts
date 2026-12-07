import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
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
