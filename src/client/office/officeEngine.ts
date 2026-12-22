import type { AgentInfo, DelegationEdge } from "../../shared/types";
import { cat, environment, SCENE_W, sceneHeight, station } from "./sprites";

export function slots(count: number) {
  const cols = count === 4 ? 2 : 3;
  return Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / cols);
    const n = Math.min(cols, count - row * cols);
    return {
      x: 240 + ((i % cols) - (n - 1) / 2) * 148,
      y: 131 + row * 98 + (count <= 3 ? 49 : 0),
    };
  });
}

export function hit(agents: AgentInfo[], x: number, y: number) {
  const index = slots(agents.length).findIndex(
    (s) => Math.abs(x - s.x) <= 60 && Math.abs(y - s.y) <= 40,
  );
  return agents[index]?.id ?? null;
}

export class OfficeSceneController {
  private room = document.createElement("canvas");
  private xp = new Map<string, { value: number; delta: number; at: number }>();

  render(
    c: CanvasRenderingContext2D,
    agents: AgentInfo[],
    edges: DelegationEdge[],
    selected: string | null,
    hover: string | null,
    mvp: string | null,
    time: number,
  ) {
    const h = sceneHeight(agents.length);
    if (this.room.height !== h) {
      this.room.width = SCENE_W;
      this.room.height = h;
      environment(this.room.getContext("2d")!, h);
    }
    c.drawImage(this.room, 0, 0, SCENE_W, h);
    const t = Math.floor(time / 65);
    cat(c, h, t);
    const positions = slots(agents.length);
    agents.forEach((a, i) => {
      const { x, y } = positions[i];
      c.save();
      c.translate(x, y);
      station(c, a, t, selected === a.id, hover === a.id, mvp === a.id);
      const value = a.progression?.xp ?? 0;
      const prev = this.xp.get(a.id);
      if (!prev || prev.value !== value)
        this.xp.set(a.id, {
          value,
          delta: value - (prev?.value ?? value),
          at: time,
        });
      const xp = this.xp.get(a.id)!;
      if (time > 0 && xp.delta > 0 && time - xp.at < 1700) {
        c.fillStyle = "#fff0a1";
        c.font = "bold 8px monospace";
        c.fillText("+" + xp.delta + " XP", 0, -32 - (time - xp.at) / 100);
      }
      c.restore();
    });
    for (const e of edges) {
      if (e.status !== "running" || e.fromAgentId === e.toAgentId) continue;
      const a = positions[agents.findIndex((v) => v.id === e.fromAgentId)];
      const b = positions[agents.findIndex((v) => v.id === e.toAgentId)];
      if (!a || !b) continue;
      const y = Math.min(a.y, b.y) - 47;
      const start = a.x + Math.sign(b.x - a.x) * 45,
        end = b.x - Math.sign(b.x - a.x) * 45;
      c.save();
      c.strokeStyle = "#ffdf8c";
      c.lineWidth = 1.5;
      c.setLineDash([4, 3]);
      c.lineDashOffset = -t % 7;
      c.beginPath();
      c.moveTo(start, a.y - 12);
      c.lineTo(start, y);
      c.lineTo(end, y);
      c.lineTo(end, b.y - 12);
      c.stroke();
      const f = (t % 36) / 36;
      const x =
        start + (end - start) * Math.max(0, Math.min(1, (f - 0.25) * 2));
      const py =
        y +
        Math.max(0, 1 - 4 * f) * (a.y - 12 - y) +
        Math.max(0, 4 * f - 3) * (b.y - 12 - y);
      c.fillStyle = "#241d35";
      c.fillRect(x - 6, py - 4, 12, 9);
      c.fillStyle = "#fff0cf";
      c.fillRect(x - 5, py - 3, 10, 7);
      c.fillStyle = "#ff8067";
      c.fillRect(x - 2, py - 1, 4, 3);
      c.restore();
    }
  }
}
