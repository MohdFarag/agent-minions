import type { AgentInfo, DelegationEdge, DelegationTask } from "../../shared/types";
import {
  drawDeskUnit,
  drawEnvironment,
  drawMinionSprite,
  drawPixelRect,
  SCENE_H,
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

const LOUNGE_SPOTS = [
  { x: 376, y: 486 },
  { x: 422, y: 486 },
  { x: 462, y: 486 },
  { x: 112, y: 506 },
  { x: 545, y: 500 },
  { x: 615, y: 492 },
  { x: 660, y: 522 },
  { x: 292, y: 516 },
  { x: 710, y: 495 },
];

export class OfficeSceneController {
  private actors = new Map<string, AgentVisualActor>();
  private tick = 0;

  public computeSlots(agents: AgentInfo[]): Map<string, { deskX: number; deskY: number; loungeX: number; loungeY: number }> {
    const slots = new Map<string, { deskX: number; deskY: number; loungeX: number; loungeY: number }>();
    const count = Math.max(1, agents.length);
    const cols = count <= 4 ? count : Math.min(4, Math.ceil(count / 2));
    const rows = Math.ceil(count / cols);

    const gridW = SCENE_W - 140;
    const colSpacing = cols > 1 ? gridW / (cols - 1) : 0;
    const startX = cols === 1 ? SCENE_W / 2 : 70 + 60;
    const usableW = SCENE_W - startX * 2;
    const stepX = cols > 1 ? usableW / (cols - 1) : 0;

    const topY = rows === 1 ? 220 : 155;
    const stepY = rows > 1 ? Math.min(148, 220 / (rows - 1)) : 0;

    agents.forEach((agent, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const deskX = cols === 1 ? SCENE_W / 2 : startX + col * stepX;
      const deskY = topY + row * stepY;
      const lounge = LOUNGE_SPOTS[idx % LOUNGE_SPOTS.length];
      slots.set(agent.id, {
        deskX,
        deskY,
        loungeX: lounge.x,
        loungeY: lounge.y,
      });
    });

    void colSpacing;
    return slots;
  }

  public hitTestAgent(
    agents: AgentInfo[],
    sceneX: number,
    sceneY: number,
  ): string | null {
    for (const agent of agents) {
      const actor = this.actors.get(agent.id);
      if (!actor) continue;
      // Check minion body OR desk rectangle
      const nearMinion =
        Math.abs(sceneX - actor.x) <= 24 && Math.abs(sceneY - actor.y) <= 28;
      const nearDesk =
        Math.abs(sceneX - actor.deskX) <= 54 && Math.abs(sceneY - actor.deskY) <= 44;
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
      selectedAgentId: string | null;
      hoveredAgentId: string | null;
      dtMs: number;
    },
  ): void {
    this.tick += Math.max(1, Math.round(params.dtMs / 16));
    const slots = this.computeSlots(params.agents);
    const dtSec = Math.min(0.05, params.dtMs / 1000);

    // Sync actors & step movement
    for (const agent of params.agents) {
      const slot = slots.get(agent.id)!;
      let actor = this.actors.get(agent.id);
      if (!actor) {
        const atDesk = agent.state !== "idle" && agent.state !== "offline";
        actor = {
          id: agent.id,
          x: atDesk ? slot.deskX : slot.loungeX,
          y: atDesk ? slot.deskY + 18 : slot.loungeY,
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

      const goDesk = agent.state !== "idle";
      const targetX = goDesk ? actor.deskX : actor.loungeX;
      const targetY = goDesk ? actor.deskY + 20 : actor.loungeY;

      const dx = targetX - actor.x;
      const dy = targetY - actor.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 1.5) {
        const speed = 135;
        const step = Math.min(dist, speed * dtSec);
        actor.x += (dx / dist) * step;
        actor.y += (dy / dist) * step;
      } else {
        actor.x = targetX;
        actor.y = targetY;
      }
    }

    ctx.imageSmoothingEnabled = false;
    drawEnvironment(ctx, this.tick);

    // 1. Draw all desks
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
      });
    }

    // 2. Draw active delegation arcs + flying pixel packets between desks
    const activeDelegations = params.edges.filter((e) => e.status === "running");
    for (const edge of activeDelegations) {
      const fromSlot = slots.get(edge.fromAgentId);
      const toSlot = slots.get(edge.toAgentId);
      if (!fromSlot || !toSlot || edge.fromAgentId === edge.toAgentId) continue;

      const x1 = fromSlot.deskX;
      const y1 = fromSlot.deskY - 10;
      const x2 = toSlot.deskX;
      const y2 = toSlot.deskY - 10;
      const cx = (x1 + x2) / 2;
      const cy = Math.min(y1, y2) - 46;

      ctx.save();
      ctx.strokeStyle = "rgba(168, 85, 247, 0.75)";
      ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 6]);
      ctx.lineDashOffset = -(this.tick * 0.7);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo(cx, cy, x2, y2);
      ctx.stroke();
      ctx.restore();

      // Flying envelope/packet along curve
      const t = ((this.tick * 0.015) % 1);
      const inv = 1 - t;
      const px = inv * inv * x1 + 2 * inv * t * cx + t * t * x2;
      const py = inv * inv * y1 + 2 * inv * t * cy + t * t * y2;
      drawPixelRect(ctx, px - 5, py - 4, 10, 8, "#f8fafc");
      drawPixelRect(ctx, px - 4, py - 3, 8, 2, "#a855f7");

      // Lane pill at apex
      const label = edge.lane || edge.label;
      ctx.font = "bold 10px ui-monospace, monospace";
      const tw = ctx.measureText(label).width + 12;
      const lx = (x1 + 2 * cx + x2) / 4;
      const ly = (y1 + 2 * cy + y2) / 4 - 8;
      drawPixelRect(ctx, lx - tw / 2, ly - 8, tw, 15, "#2e1065");
      ctx.strokeStyle = "#a855f7";
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(lx - tw / 2) + 0.5, Math.round(ly - 8) + 0.5, Math.round(tw), 15);
      ctx.fillStyle = "#e9d5ff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, lx, ly);
    }

    // 3. Draw minions sorted by Y for proper depth overlap
    const sortedAgents = [...params.agents].sort((a, b) => {
      const ay = this.actors.get(a.id)?.y ?? 0;
      const by = this.actors.get(b.id)?.y ?? 0;
      return ay - by;
    });

    for (const agent of sortedAgents) {
      const actor = this.actors.get(agent.id)!;
      const goDesk = agent.state !== "idle";
      const targetX = goDesk ? actor.deskX : actor.loungeX;
      const targetY = goDesk ? actor.deskY + 20 : actor.loungeY;
      const moving = Math.hypot(targetX - actor.x, targetY - actor.y) > 2;

      if (agent.state === "offline") {
        // Dimmed sleepy desk ghost Zzz
        ctx.font = "bold 11px monospace";
        ctx.fillStyle = "#475569";
        ctx.textAlign = "center";
        const floatY = (this.tick % 40) * 0.25;
        ctx.fillText("zZz", actor.deskX + 18, actor.deskY - 26 - floatY);
        continue;
      }

      drawMinionSprite(ctx, actor.x, actor.y, {
        color: agent.color,
        accentColor: agent.accentColor,
        state: agent.state,
        activity: agent.activity,
        moving,
        facing: "down",
        tick: this.tick,
      });

      // Speech bubble for active or error states
      if (agent.state !== "idle") {
        const bubbleText =
          agent.statusText.length > 26
            ? `${agent.statusText.slice(0, 24)}..`
            : agent.statusText;
        ctx.font = "10px ui-monospace, monospace";
        const bw = Math.min(176, Math.max(58, ctx.measureText(bubbleText).width + 14));
        const bx = Math.max(12, Math.min(SCENE_W - bw - 12, actor.x - bw / 2));
        const by = actor.y - 54;

        const bg =
          agent.state === "error"
            ? "#450a0a"
            : agent.state === "delegating"
              ? "#2e1065"
              : "#0f172a";
        const border =
          agent.state === "error"
            ? "#ef4444"
            : agent.state === "delegating"
              ? "#a855f7"
              : agent.color;

        drawPixelRect(ctx, bx, by, bw, 18, bg);
        ctx.strokeStyle = border;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(Math.round(bx) + 0.5, Math.round(by) + 0.5, Math.round(bw), 18);

        ctx.fillStyle = "#f1f5f9";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(bubbleText, bx + bw / 2, by + 9.5);
      }
    }
  }
}
