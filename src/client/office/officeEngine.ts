import type { AgentInfo, DelegationEdge, DelegationTask } from "../../shared/types";
import {
  drawDeskUnit,
  drawEnvironment,
  drawMinionSprite,
  drawPixelRect,
  drawStrokeRect,
  SCENE_W,
} from "./sprites";

interface AgentVisualActor {
  id: string;
  x: number;
  y: number;
  deskX: number;
  deskY: number;
  loungeX: number;
  loungeY: number;
}

interface FloatingXpPopup {
  id: string;
  x: number;
  y: number;
  text: string;
  ageMs: number;
}

const LOUNGE_SPOTS = [
  { x: 380, y: 706 },
  { x: 520, y: 700 },
  { x: 606, y: 700 },
  { x: 256, y: 716 },
  { x: 702, y: 712 },
  { x: 444, y: 718 },
  { x: 742, y: 696 },
  { x: 185, y: 752 },
  { x: 820, y: 718 },
];

export class OfficeSceneController {
  private actors = new Map<string, AgentVisualActor>();
  private lastXpByAgent = new Map<string, number>();
  private popups: FloatingXpPopup[] = [];
  private tick = 0;

  public computeSlots(
    agents: AgentInfo[],
  ): Map<string, { deskX: number; deskY: number; loungeX: number; loungeY: number }> {
    const slots = new Map<string, { deskX: number; deskY: number; loungeX: number; loungeY: number }>();
    const count = Math.max(1, agents.length);
    const cols = count <= 3 ? count : Math.min(3, Math.ceil(count / 2));
    const rows = Math.ceil(count / cols);

    const xs =
      cols === 1
        ? [SCENE_W / 2]
        : cols === 2
          ? [320, 760]
          : [185, 520, 855];

    const topY = rows === 1 ? 290 : 204;
    const stepY = rows > 1 ? Math.min(208, 350 / (rows - 1)) : 0;

    agents.forEach((agent, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const deskX = xs[col] ?? 185 + col * 335;
      const deskY = topY + row * stepY;
      const lounge = LOUNGE_SPOTS[idx % LOUNGE_SPOTS.length];
      slots.set(agent.id, {
        deskX,
        deskY,
        loungeX: lounge.x,
        loungeY: lounge.y,
      });
    });

    return slots;
  }

  public hitTestAgent(agents: AgentInfo[], sceneX: number, sceneY: number): string | null {
    for (const agent of agents) {
      const actor = this.actors.get(agent.id);
      if (!actor) continue;
      const nearMinion =
        Math.abs(sceneX - actor.x) <= 28 && Math.abs(sceneY - actor.y) <= 32;
      const nearDesk =
        Math.abs(sceneX - actor.deskX) <= 70 && Math.abs(sceneY - (actor.deskY + 20)) <= 58;
      if (nearMinion || nearDesk) {
        return agent.id;
      }
    }
    return null;
  }

  public render(
    ctx: CanvasRenderingContext2D,
    params: {
      agents: AgentInfo[];
      edges: DelegationEdge[];
      tasks: DelegationTask[];
      employeeOfTheDayId: string | null;
      selectedAgentId: string | null;
      hoveredAgentId: string | null;
      dtMs: number;
    },
  ): void {
    this.tick += Math.max(1, Math.round(params.dtMs / 16));
    const slots = this.computeSlots(params.agents);
    const dtSec = Math.min(0.05, params.dtMs / 1000);

    // Sync actors, movement, and XP popups
    for (const agent of params.agents) {
      const slot = slots.get(agent.id)!;
      let actor = this.actors.get(agent.id);
      if (!actor) {
        const atDesk = agent.state !== "idle" && agent.state !== "offline";
        actor = {
          id: agent.id,
          x: atDesk ? slot.deskX : slot.loungeX,
          y: atDesk ? slot.deskY + 28 : slot.loungeY,
          deskX: slot.deskX,
          deskY: slot.deskY,
          loungeX: slot.loungeX,
          loungeY: slot.loungeY,
        };
        this.actors.set(agent.id, actor);
      } else {
        actor.deskX = slot.deskX;
        actor.deskY = slot.deskY;
        actor.loungeX = slot.loungeX;
        actor.loungeY = slot.loungeY;
      }

      const xp = agent.progression?.xp ?? 0;
      const prevXp = this.lastXpByAgent.get(agent.id);
      if (prevXp === undefined) {
        this.lastXpByAgent.set(agent.id, xp);
      } else if (xp > prevXp) {
        const delta = xp - prevXp;
        this.lastXpByAgent.set(agent.id, xp);
        this.popups.push({
          id: `${agent.id}-${this.tick}-${Math.random()}`,
          x: slot.deskX,
          y: slot.deskY - 28,
          text: `+${delta} XP`,
          ageMs: 0,
        });
      } else if (xp < prevXp) {
        // e.g. Demo mode turned off
        this.lastXpByAgent.set(agent.id, xp);
      }

      const goDesk = agent.state !== "idle";
      const targetX = goDesk ? actor.deskX : actor.loungeX;
      const targetY = goDesk ? actor.deskY + 28 : actor.loungeY;

      const dx = targetX - actor.x;
      const dy = targetY - actor.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 1.5) {
        const speed = 165;
        const step = Math.min(dist, speed * dtSec);
        actor.x += (dx / dist) * step;
        actor.y += (dy / dist) * step;
      } else {
        actor.x = targetX;
        actor.y = targetY;
      }
    }

    const mvpAgent = params.employeeOfTheDayId
      ? params.agents.find((a) => a.id === params.employeeOfTheDayId) || null
      : null;

    ctx.imageSmoothingEnabled = false;
    drawEnvironment(
      ctx,
      this.tick,
      mvpAgent ? { id: mvpAgent.id, name: mvpAgent.name, color: mvpAgent.color } : null,
    );

    // 1. Draw all wooden desks (tiered by level + caffeine mug state)
    for (const agent of params.agents) {
      const slot = slots.get(agent.id)!;
      drawDeskUnit(ctx, slot.deskX, slot.deskY, {
        label: agent.name,
        color: agent.color,
        state: agent.state,
        activity: agent.activity,
        selected: params.selectedAgentId === agent.id,
        hovered: params.hoveredAgentId === agent.id,
        lanes: agent.lanes,
        tick: this.tick,
        deskTier: agent.progression?.deskTier ?? 1,
        quotaPct: agent.quota?.primaryRemainingPct ?? null,
      });
    }

    // 2. Draw active delegation arcs + flying cream envelopes between desks
    const activeDelegations = params.edges.filter((e) => e.status === "running");
    for (const edge of activeDelegations) {
      const fromSlot = slots.get(edge.fromAgentId);
      const toSlot = slots.get(edge.toAgentId);
      if (!fromSlot || !toSlot || edge.fromAgentId === edge.toAgentId) continue;

      const x1 = fromSlot.deskX + (toSlot.deskX > fromSlot.deskX ? 66 : -66);
      const y1 = fromSlot.deskY + 4;
      const x2 = toSlot.deskX + (toSlot.deskX > fromSlot.deskX ? -66 : 66);
      const y2 = toSlot.deskY + 12;
      const cx = (x1 + x2) / 2;
      const cy = Math.min(y1, y2) - 52;

      ctx.save();
      ctx.strokeStyle = "#D99B38";
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 6]);
      ctx.lineDashOffset = -(this.tick * 0.7);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo(cx, cy, x2, y2);
      ctx.stroke();
      ctx.restore();

      const ang = Math.atan2(y2 - cy, x2 - cx);
      ctx.save();
      ctx.fillStyle = "#D99B38";
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - 11 * Math.cos(ang - 0.4), y2 - 11 * Math.sin(ang - 0.4));
      ctx.lineTo(x2 - 11 * Math.cos(ang + 0.4), y2 - 11 * Math.sin(ang + 0.4));
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      const t = (this.tick * 0.012) % 1;
      const inv = 1 - t;
      const px = inv * inv * x1 + 2 * inv * t * cx + t * t * x2;
      const py = inv * inv * y1 + 2 * inv * t * cy + t * t * y2;
      drawPixelRect(ctx, px - 9, py - 5, 22, 15, "#23201C");
      drawPixelRect(ctx, px - 11, py - 7, 22, 15, "#FBF7EE");
      drawStrokeRect(ctx, px - 11, py - 7, 22, 15, "#23201C", 2);
      drawPixelRect(ctx, px - 4, py - 1, 8, 4, "#E87A35");

      const lt = 0.28;
      const linv = 1 - lt;
      const lx = linv * linv * x1 + 2 * linv * lt * cx + lt * lt * x2;
      const ly = linv * linv * y1 + 2 * linv * lt * cy + lt * lt * y2 - 18;
      const label = `${edge.lane || edge.label} · ${edge.toAgentId}`;
      ctx.font = "700 10px 'JetBrains Mono', ui-monospace, monospace";
      const tw = ctx.measureText(label).width + 18;
      drawPixelRect(ctx, lx - tw / 2, ly - 10, tw, 20, "#23201C");
      ctx.fillStyle = "#FBF7EE";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, lx, ly);
    }

    // 3. Draw minions sorted by Y
    const sortedAgents = [...params.agents].sort((a, b) => {
      const ay = this.actors.get(a.id)?.y ?? 0;
      const by = this.actors.get(b.id)?.y ?? 0;
      return ay - by;
    });

    for (const agent of sortedAgents) {
      const actor = this.actors.get(agent.id)!;
      const goDesk = agent.state !== "idle";
      const targetX = goDesk ? actor.deskX : actor.loungeX;
      const targetY = goDesk ? actor.deskY + 28 : actor.loungeY;
      const moving = Math.hypot(targetX - actor.x, targetY - actor.y) > 2;

      if (agent.state === "offline") {
        ctx.font = "700 11px 'JetBrains Mono', monospace";
        ctx.fillStyle = "#787166";
        ctx.textAlign = "center";
        const floatY = (this.tick % 44) * 0.25;
        ctx.fillText("zZz", actor.deskX + 20, actor.deskY - 26 - floatY);
        continue;
      }

      drawMinionSprite(ctx, actor.x, actor.y, {
        agentId: agent.id,
        color: agent.color,
        accentColor: agent.accentColor,
        state: agent.state,
        activity: agent.activity,
        moving,
        tick: this.tick,
        quotaPct: agent.quota?.primaryRemainingPct ?? null,
      });

      // RPG Cream Speech Tag above active / error / delegating minions
      if (agent.state !== "idle") {
        const raw = agent.statusText;
        const bubbleText = raw.length > 26 ? `${raw.slice(0, 24)}..` : raw;
        ctx.font = "700 10px 'JetBrains Mono', ui-monospace, monospace";
        const bw = Math.min(204, Math.max(92, ctx.measureText(bubbleText).width + 36));
        const bx = Math.max(12, Math.min(SCENE_W - bw - 12, actor.x - bw / 2));
        const by = actor.deskY - 62;

        drawPixelRect(ctx, bx + 3, by + 3, bw, 25, "#23201C");
        drawPixelRect(ctx, bx, by, bw, 25, "#FBF7EE");
        drawStrokeRect(ctx, bx, by, bw, 25, "#23201C", 2);

        if (agent.state === "error") {
          drawPixelRect(ctx, bx + 6, by + 5, 15, 15, "#D94B43");
          ctx.fillStyle = "#FBF7EE";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("!", bx + 13.5, by + 13);
        } else {
          const led =
            agent.state === "delegating"
              ? "#D99B38"
              : agent.state === "reading"
                ? "#5BA36C"
                : "#E87A35";
          drawPixelRect(ctx, bx + 8, by + 8, 9, 9, led);
        }

        ctx.fillStyle = "#1C1B18";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(bubbleText, bx + 26, by + 13);
      }
    }

    // 4. Draw floating +XP popups
    const nextPopups: FloatingXpPopup[] = [];
    for (const pop of this.popups) {
      const age = pop.ageMs + params.dtMs;
      if (age >= 1800) continue;
      nextPopups.push({ ...pop, ageMs: age });

      const progress = age / 1800;
      const py = pop.y - progress * 36;
      const alpha = progress > 0.65 ? Math.max(0, 1 - (progress - 0.65) / 0.35) : 1;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = "700 12px 'JetBrains Mono', ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#1C1B18";
      ctx.strokeText(pop.text, pop.x, py);
      ctx.fillStyle = "#F6E27F";
      ctx.fillText(pop.text, pop.x, py);
      ctx.restore();
    }
    this.popups = nextPopups;
  }
}
