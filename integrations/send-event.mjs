#!/usr/bin/env node
/**
 * Push a status update or structured delegation event to Agent Minions.
 *
 * Examples:
 *   node integrations/send-event.mjs --agent claude --state working --detail "Refactoring auth"
 *   node integrations/send-event.mjs --type dispatch_start --from agy --agent codex --lane feature --brief "Add OAuth tests"
 *   node integrations/send-event.mjs --type dispatch_end --agent codex --status completed --task-id my-task-1
 */
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: {
    url: { type: "string", default: process.env.AGENT_MINIONS_URL || "http://127.0.0.1:4747" },
    agent: { type: "string", default: "claude" },
    from: { type: "string" },
    state: { type: "string" },
    detail: { type: "string" },
    type: { type: "string" },
    lane: { type: "string" },
    brief: { type: "string" },
    status: { type: "string" },
    "task-id": { type: "string" },
    error: { type: "string" },
    workdir: { type: "string" },
    help: { type: "boolean", short: "h" },
  },
});

if (values.help) {
  console.log(`Usage:
  send-event.mjs --agent claude --state working --detail "Editing files"
  send-event.mjs --type dispatch_start --from agy --agent codex --lane feature --brief "Build API"
  send-event.mjs --type dispatch_end --agent codex --status completed --task-id <id>
`);
  process.exit(0);
}

const baseUrl = values.url.replace(/\/+$/, "");

if (values.type) {
  const res = await fetch(`${baseUrl}/api/events`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      type: values.type,
      agentId: values.agent,
      parentAgentId: values.from ?? null,
      taskId: values["task-id"],
      lane: values.lane ?? null,
      brief: values.brief ?? values.detail ?? null,
      status: values.status,
      errorMessage: values.error ?? null,
      workdir: values.workdir ?? process.cwd(),
      detail: values.detail,
      state: values.state,
    }),
    signal: AbortSignal.timeout(1500),
  });
  console.log(await res.text());
} else {
  const res = await fetch(`${baseUrl}/api/status`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      agent: values.agent,
      state: values.state || "working",
      detail: values.detail || "",
      task: values.brief || values.detail || undefined,
      workdir: values.workdir || process.cwd(),
    }),
    signal: AbortSignal.timeout(1500),
  });
  console.log(await res.text());
}
