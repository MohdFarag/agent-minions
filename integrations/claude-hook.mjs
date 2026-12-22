#!/usr/bin/env node
/**
 * Optional non-blocking hook adapter for Agent Minions.
 * Reads Claude Code-style hook JSON from stdin and forwards activity to localhost:4747.
 * Works for any agent that sends this payload (Claude Code, Kiro IDE): pass `--agent <id>`
 * (default "claude").
 * Never throws or blocks Claude if Agent Minions is not running.
 */
import { readFileSync } from "node:fs";

const agentArgIdx = process.argv.indexOf("--agent");
const agentId = (agentArgIdx > 0 && process.argv[agentArgIdx + 1]) || "claude";

const baseUrl = (process.env.AGENT_MINIONS_URL || "http://127.0.0.1:4747").replace(/\/+$/, "");

let raw = "";
try {
  raw = readFileSync(0, "utf8");
} catch {
  process.exit(0);
}

let hook = {};
try {
  hook = raw.trim() ? JSON.parse(raw) : {};
} catch {
  process.exit(0);
}

const eventName = String(hook.hook_event_name || "");
const toolName = String(hook.tool_name || "");
const cwd = typeof hook.cwd === "string" ? hook.cwd : null;

let state = "working";
let detail = toolName ? `Tool: ${toolName}` : eventName || `${agentId} active`;

if (eventName === "Stop" || eventName === "SessionEnd") {
  state = "idle";
  detail = "Session idle";
} else if (/^(Read|Glob|Grep)$|read|grep|search|list|glob|find/i.test(toolName)) {
  // Claude: Read/Glob/Grep. Kiro: readFile, readMultipleFiles, grepSearch, fileSearch, listDirectory...
  state = "reading";
} else if (/^(Bash)$|bash|shell|execute|command/i.test(toolName)) {
  // Claude: Bash. Kiro: execute_bash, control_bash_process...
  state = "executing";
} else if (/^(Edit|Write)$|write|edit|replace|create|delete|append/i.test(toolName)) {
  // Claude: Edit/Write. Kiro: fsWrite, strReplace, fsAppend, deleteFile...
  state = "writing";
}

try {
  await fetch(`${baseUrl}/api/status`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      agent: agentId,
      state,
      detail,
      workdir: cwd,
    }),
    signal: AbortSignal.timeout(250),
  });
} catch {
  // Fire-and-forget: never disrupt Claude Code if dashboard is offline
}
