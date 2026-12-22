import { describe, expect, it } from "vitest";
import {
  detectRunningAgents,
  isAgentWorkSession,
  parseProcessTable,
} from "../src/server/processScanner.js";

describe("processScanner", () => {
  it("detects nested cross-AI delegations and avoids double-counting relay child CLIs", () => {
    const samplePs = [
      "100 1 1200 agy agy --chat",
      "101 100 15 node node /home/user/.agents/skills/codex-delegate/scripts/relay.mjs --lane feature --cd /repo/api --model gpt-6.2-sol --effort high",
      "102 101 14 codex codex exec --model gpt-6.2-sol",
      "200 1 800 claude claude --model opus",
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

    const standaloneIds = result.standalone.map((s) => s.agentId).sort();
    expect(standaloneIds).toEqual(["agy", "claude", "opencode"]);
  });

  it("filters out IDE background daemons, tsserver, app-server, and pgrep polling wrappers", () => {
    const samplePs = [
      "183573 1 45000 kiro /opt/kiro-ide/kiro",
      "184725 183573 45000 kiro /opt/kiro-ide/kiro --type=utility",
      "184865 183573 45000 kiro /opt/kiro-ide/kiro --type=utility --utility-sub-type=node.mojom",
      "185109 184725 45000 codex /home/user/.kiro/extensions/openai.chatgpt/codex -c features.code_mode_host=true app-server --analytics-default-enabled",
      "186078 184725 45000 agy /home/user/.gemini/bin/agy --hub --hub-port=34871 --app_data_dir=antigravity --add-dir=/work/kiro-wt",
      "2453785 184725 15000 kiro /opt/kiro-ide/kiro /opt/kiro-ide/resources/app/extensions/node_modules/typescript/lib/tsserver.js",
      "187181 184725 45000 kiro /opt/kiro-ide/kiro /opt/kiro-ide/resources/app/extensions/json-language-features/server/dist/node/jsonServerMain --node-ipc --clientProcessId=184725",
      "725127 1 23000 opencode-cli /home/user/.config/ai.opencode.desktop/cli/2.4.3/opencode-cli serve --service",
      "3357277 3357276 3700 claude /home/user/.config/Claude/claude-code/2.1.335/claude --output-format stream-json --verbose --input-format stream-json --permission-prompt-tool=stdio",
      '3533607 3404785 1600 timeout timeout 1700 bash -c while pgrep -f "relay.mjs --brief .agents/tasks/impl/slice-1f.txt" >/dev/null; do sleep 15; done',
    ].join("\n");

    const entries = parseProcessTable(samplePs);
    const result = detectRunningAgents(entries);

    expect(result.relays).toHaveLength(0);
    expect(result.standalone).toHaveLength(0);
    expect(result.workspaceDirs).toContain("/work/kiro-wt");
  });

  it("attributes a relay spawned inside Kiro IDE integrated terminal to parentAgentId=kiro", () => {
    const samplePs = [
      "183573 1 45000 kiro /opt/kiro-ide/kiro",
      "184865 183573 45000 kiro /opt/kiro-ide/kiro --type=utility",
      "3404785 184865 3300 zsh /usr/bin/zsh -i",
      "3600001 3404785 12 node node /home/user/.agents/skills/agy-delegate/scripts/relay.mjs --brief .agents/tasks/impl/slice-1f.txt --cd /work/kiro-wt --out-dir /work/kiro-wt/.agents/tasks/impl/slice-1f-run",
      "3600002 3600001 11 agy /home/user/.gemini/bin/agy --print --dangerously-skip-permissions",
    ].join("\n");

    const entries = parseProcessTable(samplePs);
    const result = detectRunningAgents(entries);

    expect(result.relays).toHaveLength(1);
    expect(result.relays[0].agentId).toBe("agy");
    expect(result.relays[0].parentAgentId).toBe("kiro");
    expect(result.relays[0].workdir).toBe("/work/kiro-wt");
    expect(result.relays[0].outDir).toBe("/work/kiro-wt/.agents/tasks/impl/slice-1f-run");
    expect(result.standalone).toHaveLength(0);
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

  it("counts only real work sessions as standalone, not helpers or one-off commands", () => {
    const samplePs = [
      '10 1 571 codex /usr/lib/chatgpt/resources/codex -c forced_login_method="chatgpt" exec-server --concurrent-requests 32 --remote https://example.invalid/api',
      "11 1 300 node node /home/u/.bun/bin/copilot version",
      "12 1 300 agy /home/u/.gemini/bin/agy usage",
      "13 1 300 opencode opencode serve --port 4096",
      "14 1 300 codex codex mcp-server",
      "20 1 300 codex codex -c model=x exec --json fix",
      "21 1 300 agy agy",
      '22 1 300 claude claude "fix the login bug"',
      "23 1 300 opencode opencode /repos/api",
      "24 1 300 node node /home/u/.bun/bin/copilot --model gpt-5",
      "25 1 300 kiro-cli kiro-cli chat",
    ].join("\n");

    const result = detectRunningAgents(parseProcessTable(samplePs));
    expect(result.standalone.map((s) => s.pid).sort((a, b) => a - b)).toEqual([20, 21, 22, 23, 24, 25]);
  });

  it("treats unknown subcommands as non-work by default", () => {
    expect(isAgentWorkSession("codex", "codex", "codex some-new-daemon")).toBe(false);
    expect(isAgentWorkSession("codex", "codex", "codex --model gpt-5 review")).toBe(true);
  });

  it("ignores processes with no command line yet and ones younger than a scan", () => {
    const samplePs = [
      "30 1 300 agy [agy]",
      "31 1 0 agy /home/u/.gemini/bin/agy",
      "32 1 300 agy /home/u/.gemini/bin/agy",
    ].join("\n");
    const result = detectRunningAgents(parseProcessTable(samplePs));
    expect(result.standalone.map((s) => s.pid)).toEqual([32]);
  });
});

it("ignores Remember summarizers but still tracks ordinary Claude print sessions", () => {
  const rows = parseProcessTable([
    "81 1 9 claude claude -p --output-format json --no-session-persistence",
    "82 1 9 claude claude -p --output-format json --no-session-persistence",
  ].join("\n"));
  const result = detectRunningAgents(rows, {
    resolveCwd: pid => pid === 81 ? "/tmp/remember-summarizer-cwd-gkq442s7" : "/work/api",
  });
  expect(result.standalone.map(p => p.pid)).toEqual([82]);
  expect(result.workspaceDirs).not.toContain("/tmp/remember-summarizer-cwd-gkq442s7");
});
