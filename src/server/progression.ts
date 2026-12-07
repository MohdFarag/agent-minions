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

export function computeProgression(tasks: DelegationTask[], agentId: string): AgentProgression {
  const chronological = [...tasks]
    .filter(
      (t) =>
        t.status !== "running" &&
        (t.agentId === agentId || t.parentAgentId === agentId),
    )
    .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));

  let xp = 0;
  let streak = 0;

  for (const task of chronological) {
    if (task.agentId === agentId) {
      if (task.status === "completed") {
        const filesBonus = Math.min(150, task.touchedFiles.length * 10);
        const delegationBonus = task.parentAgentId ? 40 : 0;
        xp += 100 + filesBonus + delegationBonus;
        streak += 1;
      } else if (
        task.status === "failed" ||
        task.status === "timeout" ||
        task.status === "stalled"
      ) {
        xp += 15;
        streak = 0;
      }
    }
    if (task.parentAgentId === agentId && task.status === "completed") {
      xp += 35;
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

export function pickEmployeeOfTheDay(agents: AgentInfo[]): string | null {
  const eligible = agents.filter(
    (a) => a.installed && (a.stats.completed > 0 || (a.progression?.xp ?? 0) >= 100),
  );
  if (eligible.length === 0) return null;

  eligible.sort((a, b) => {
    if (b.stats.completed !== a.stats.completed) {
      return b.stats.completed - a.stats.completed;
    }
    return (b.progression?.xp ?? 0) - (a.progression?.xp ?? 0);
  });

  return eligible[0].id;
}
