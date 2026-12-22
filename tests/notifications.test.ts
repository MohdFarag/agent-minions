import { expect, it } from "vitest";
import {
  shouldNotify,
  type NotificationMode,
} from "../src/client/hooks/useNotifications";
import type { NotificationAlert } from "../src/shared/types";

const alert: NotificationAlert = {
  id: "1",
  agentId: "claude",
  taskId: "proc:77",
  parentAgentId: null,
  status: "running",
  title: "claude exited",
  body: "Process exited (exit status unknown)",
  timestamp: new Date().toISOString(),
};
const preferences = {
  enabled: true,
  mode: "failures" as NotificationMode,
  watchedTaskIds: [],
  watchedAgents: [],
};

it("ignores legacy unknown exit messages even for watched agents, tasks and all runs", () => {
  for (const mode of ["watched", "failures", "all"] as const) {
    expect(
      shouldNotify(
        {
          ...preferences,
          mode,
          watchedAgents: ["claude"],
          watchedTaskIds: ["proc:77"],
        },
        alert,
      ),
    ).toBe(false);
  }
});

it("reports actual problems and honors the notification preferences", () => {
  for (const status of [
    "failed",
    "timeout",
    "stalled",
    "unavailable",
  ] as const) {
    const error = { ...alert, status };
    expect(shouldNotify(preferences, error)).toBe(true);
    expect(shouldNotify({ ...preferences, enabled: false }, error)).toBe(false);
    expect(shouldNotify({ ...preferences, mode: "watched" }, error)).toBe(
      false,
    );
  }
  const done = {
    ...alert,
    status: "completed" as const,
    relatedTaskIds: ["relay:23"],
  };
  expect(shouldNotify(preferences, done)).toBe(false);
  expect(
    shouldNotify({ ...preferences, watchedTaskIds: ["relay:23"] }, done),
  ).toBe(true);
  expect(shouldNotify({ ...preferences, mode: "all" }, done)).toBe(true);
});
