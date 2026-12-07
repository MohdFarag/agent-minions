import { describe, expect, it } from "vitest";
import { detectRunningAgents, parseProcessTable } from "../src/server/processScanner.js";

describe("processScanner", () => {
  it("detects nested cross-AI delegations and avoids double-counting relay child CLIs", () => {
    const samplePs = [
      "100 1 1200 agy agy --chat",
      "101 100 15 node node /home/user/.agents/skills/codex-delegate/scripts/relay.mjs --lane feature --cd /repo/api --model gpt-6.2-sol --effort high",
      "102 101 14 codex codex exec --model gpt-6.2-sol",
      "200 1 800 claude claude --dangerously-skip-permissions",
      "201 200 10 node node /home/user/.agents/skills/kiro-delegate/scripts/relay.mjs --brief /tmp/b.txt --cd /repo/web --edit",
      "202 201 9 kiro-cli kiro-cli chat --v3 --no-interactive",
      "300 1 400 opencode opencode",
      "400 1 50 node node /home/user/agent-minions/dist/server/index.js",
    ].join("\n");

    const entries = parseProcessTable(samplePs);
    const result = detectRunningAgents(entries, { selfPid: 400 });

    expect(result.relays).toHaveLength(2);

    const codexRelay = result.relays.find((r) => r.agentId === "codex");
    expect(codexRelay).toBeDefined();
    expect(codexRelay?.parentAgentId).toBe("agy");
    expect(codexRelay?.lane).toBe("feature");
    expect(codexRelay?.workdir).toBe("/repo/api");
    expect(codexRelay?.model).toBe("gpt-6.2-sol");
    expect(codexRelay?.effort).toBe("high");
    expect(codexRelay?.childPids).toContain(102);

    const kiroRelay = result.relays.find((r) => r.agentId === "kiro");
    expect(kiroRelay).toBeDefined();
    expect(kiroRelay?.parentAgentId).toBe("claude");
    expect(kiroRelay?.workdir).toBe("/repo/web");
    expect(kiroRelay?.childPids).toContain(202);

    // agy (100), claude (200), opencode (300) are standalone; 102 and 202 are owned by relays; 400 is selfPid
    const standaloneIds = result.standalone.map((s) => s.agentId).sort();
    expect(standaloneIds).toEqual(["agy", "claude", "opencode"]);
  });

  it("ignores version and auth probe commands", () => {
    const samplePs = [
      "501 1 1 claude claude --version",
      "502 1 1 codex codex login status",
      "503 1 1 opencode opencode auth list",
    ].join("\n");

    const entries = parseProcessTable(samplePs);
    const result = detectRunningAgents(entries);
    expect(result.relays).toHaveLength(0);
    expect(result.standalone).toHaveLength(0);
  });
});
