import type { AgentInfo, AgentProgression, DelegationTask } from "../shared/types.js";

export function xpNeededForLevel(level: number): number {
  return 150 + (level - 1) * 100;
}

export function titleForLevel(level: number): string {
  if (level >= 15) return "Wizard";
  if (level >= 10) return "Principal";
  if (level >= 6) return "Staff";
  if (level >= 3) return "Builder";
  if (level >= 2) return "Junior";
  return "Intern";
}

export function deskTierForLevel(level: number): 1 | 2 | 3 | 4 {
  if (level >= 10) return 4;
  if (level >= 5) return 3;
  if (level >= 3) return 2;
  return 1;
}

/** XP a finished task earns for one agent, as the worker and/or as the delegating parent. */
export function taskXpFor(task: DelegationTask, agentId: string): number {
  if (task.status === "running" || task.source === "demo") return 0;
  let xp = 0;
  if (task.agentId === agentId) {
    if (task.status === "completed") {
      const filesBonus = Math.min(150, task.touchedFiles.length * 10);
      const delegationBonus = task.parentAgentId ? 40 : 0;
      xp += 100 + filesBonus + delegationBonus;
    } else if (task.status === "failed" || task.status === "timeout" || task.status === "stalled") {
      xp += 15;
    }
  }
  if (task.parentAgentId === agentId && task.status === "completed") {
    xp += 35;
  }
  return xp;
}

/**
 * Demo tasks never count. baseXp is XP earned by tasks already trimmed from history,
 * so levels never go down when old runs are dropped.
 */
export function computeProgression(
  tasks: DelegationTask[],
  agentId: string,
  baseXp = 0,
): AgentProgression {
  const chronological = [...tasks]
    .filter(
      (t) =>
        t.status !== "running" &&
        t.source !== "demo" &&
        (t.agentId === agentId || t.parentAgentId === agentId),
    )
    .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));

  let xp = baseXp;
  let streak = 0;

  for (const task of chronological) {
    xp += taskXpFor(task, agentId);
    if (task.agentId === agentId) {
      if (task.status === "completed") streak += 1;
      else if (task.status === "failed" || task.status === "timeout" || task.status === "stalled") {
        streak = 0;
      }
    }
  }

  let level = 1;
  let remaining = xp;
  while (remaining >= xpNeededForLevel(level)) {
    remaining -= xpNeededForLevel(level);
    level += 1;
  }

  return {
    xp,
    level,
    title: titleForLevel(level),
    deskTier: deskTierForLevel(level),
    xpInLevel: remaining,
    xpForNextLevel: xpNeededForLevel(level),
    streak,
  };
}

/**
 * The installed agent with the most real (non-demo) tasks completed today, in the server's
 * local day; ties go to the higher XP. Null when nobody finished anything today.
 */
export function pickEmployeeOfTheDay(
  agents: AgentInfo[],
  tasks: DelegationTask[],
  now: Date = new Date(),
): string | null {
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const completedToday = new Map<string, number>();
  for (const t of tasks) {
    if (t.status !== "completed" || t.source === "demo") continue;
    const at = Date.parse(t.finishedAt || t.startedAt);
    if (!(at >= dayStart)) continue;
    completedToday.set(t.agentId, (completedToday.get(t.agentId) ?? 0) + 1);
  }

  const eligible = agents.filter((a) => a.installed && (completedToday.get(a.id) ?? 0) > 0);
  if (eligible.length === 0) return null;

  eligible.sort((a, b) => {
    const diff = (completedToday.get(b.id) ?? 0) - (completedToday.get(a.id) ?? 0);
    if (diff !== 0) return diff;
    return (b.progression?.xp ?? 0) - (a.progression?.xp ?? 0);
  });

  return eligible[0].id;
}
