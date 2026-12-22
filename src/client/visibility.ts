import type { MonitorSnapshot } from "../shared/types";
export const preference = "agent-minions.hidden";
export function readHidden(): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(preference) ?? "[]");
    if (Array.isArray(ids)) return ids.filter((id) => typeof id === "string");
  } catch {}
  return [];
}
export function visibleFleet(data: MonitorSnapshot, hidden: string[]) {
  const excluded = new Set(hidden);
  const agents = data.agents.filter((a) => !excluded.has(a.id));
  const tasks = data.tasks.filter((t) => !excluded.has(t.agentId));
  return {
    ...data,
    agents,
    tasks,
    lanes: data.lanes.filter((l) => !excluded.has(l.implementer)),
    events: data.events.filter((e) => !excluded.has(e.agentId)),
    edges: data.edges.filter(
      (e) => !excluded.has(e.fromAgentId) && !excluded.has(e.toAgentId),
    ),
    summary: {
      ...data.summary,
      totalAgents: agents.length,
      readyAgents: agents.filter((a) => a.installed).length,
      activeTasks: tasks.filter((t) => t.status === "running").length,
      activeDelegations: tasks.filter(
        (t) => t.status === "running" && t.parentAgentId,
      ).length,
      completedTasks: tasks.filter((t) => t.status === "completed").length,
      failedTasks: tasks.filter((t) =>
        ["failed", "timeout", "stalled"].includes(t.status),
      ).length,
    },
  };
}
