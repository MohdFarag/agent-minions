#!/usr/bin/env node
/**
 * Optional non-blocking Claude Code hook adapter for Agent Minions.
 * Reads Claude Code hook JSON from stdin and forwards activity to localhost:4747.
 * Never throws or blocks Claude if Agent Minions is not running.
 */
import { readFileSync } from "node:fs";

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
let detail = toolName ? `Tool: ${toolName}` : eventName || "Claude active";

if (eventName === "Stop" || eventName === "SessionEnd") {
  state = "idle";
  detail = "Session idle";
} else if (/^(Read|Glob|Grep)$/i.test(toolName)) {
  state = "reading";
} else if (/^(Bash)$/i.test(toolName)) {
  state = "executing";
} else if (/^(Edit|Write)$/i.test(toolName)) {
  state = "writing";
}

try {
  await fetch(`${baseUrl}/api/status`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      agent: "claude",
      state,
      detail,
      workdir: cwd,
    }),
    signal: AbortSignal.timeout(250),
  });
} catch {
  // Fire-and-forget: never disrupt Claude Code if dashboard is offline
}
