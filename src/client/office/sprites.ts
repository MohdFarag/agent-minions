import type { AgentState, TaskActivity } from "../../shared/types";

export const SCENE_W = 960;
export const SCENE_H = 600;

export function drawPixelRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
): void {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

export function drawDeskUnit(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  options: {
    label: string;
    color: string;
    state: AgentState;
    activity: TaskActivity;
    selected: boolean;
    hovered: boolean;
    lanes: string[];
    tick: number;
  },
): void {
  const { label, color, state, activity, selected, hovered, lanes, tick } = options;

  // Selection / hover halo
  if (selected || hovered) {
    ctx.save();
    ctx.strokeStyle = selected ? "#38bdf8" : "rgba(148, 163, 184, 0.55)";
    ctx.lineWidth = selected ? 2.5 : 1.5;
    ctx.setLineDash(selected ? [] : [4, 4]);
    ctx.strokeRect(Math.round(x - 56), Math.round(y - 44), 112, 92);
    ctx.restore();
  }

  // Floor shadow
  drawPixelRect(ctx, x - 46, y + 26, 92, 10, "rgba(0,0,0,0.35)");

  // Desk top (pixel wood / dark slate desk)
  drawPixelRect(ctx, x - 44, y - 4, 88, 28, "#334155");
  drawPixelRect(ctx, x - 42, y - 2, 84, 22, "#475569");
  drawPixelRect(ctx, x - 44, y + 20, 88, 6, "#1e293b");
  // Desk legs
  drawPixelRect(ctx, x - 40, y + 24, 6, 12, "#0f172a");
  drawPixelRect(ctx, x + 34, y + 24, 6, 12, "#0f172a");

  // Dual monitors
  const drawMonitor = (mx: number, my: number, mw: number, mh: number) => {
    drawPixelRect(ctx, mx, my, mw, mh, "#0f172a");
    let screenColor = "#1e293b";
    if (state === "working") {
      screenColor = activity === "shell" ? "#064e3b" : "#0c4a6e";
    } else if (state === "reading") {
      screenColor = "#451a03";
    } else if (state === "delegating") {
      screenColor = "#3b0764";
    } else if (state === "error") {
      screenColor = tick % 20 < 10 ? "#7f1d1d" : "#450a0a";
    } else if (state === "waiting_input") {
      screenColor = "#713f12";
    }
    drawPixelRect(ctx, mx + 2, my + 2, mw - 4, mh - 4, screenColor);

    // Animated code / terminal scanlines on active screens
    if (state === "working" || state === "reading" || state === "delegating") {
      const lineCol =
        state === "delegating"
          ? "#d8b4fe"
          : state === "reading"
            ? "#fcd34d"
            : activity === "shell"
              ? "#4ade80"
              : "#7dd3fc";
      const offset = (Math.floor(tick / 8) % 3) * 3;
      drawPixelRect(ctx, mx + 4, my + 4, mw - 10, 2, lineCol);
      drawPixelRect(ctx, mx + 4, my + 8, Math.max(6, mw - 14 - offset), 2, lineCol);
      drawPixelRect(ctx, mx + 4, my + 12, Math.max(4, mw - 12 + (offset % 4)), 2, "rgba(255,255,255,0.4)");
    } else if (state === "error") {
      drawPixelRect(ctx, mx + 4, my + 5, mw - 8, 2, "#fca5a5");
      drawPixelRect(ctx, mx + 7, my + 9, mw - 14, 2, "#ef4444");
    }
    // Monitor stand
    drawPixelRect(ctx, mx + mw / 2 - 2, my + mh, 4, 4, "#1e293b");
  };

  drawMonitor(x - 28, y - 22, 26, 18);
  drawMonitor(x + 2, y - 22, 26, 18);

  // Keyboard & coffee mug on desk
  drawPixelRect(ctx, x - 14, y + 6, 24, 5, "#1e293b");
  drawPixelRect(ctx, x - 12, y + 7, 20, 3, "#94a3b8");
  drawPixelRect(ctx, x + 22, y + 5, 7, 8, color);
  drawPixelRect(ctx, x + 23, y + 5, 5, 2, "#f8fafc");

  // Chair tucked in front of desk
  drawPixelRect(ctx, x - 11, y + 26, 22, 10, "#1e293b");
  drawPixelRect(ctx, x - 9, y + 28, 18, 6, "#334155");

  // Desk Nameplate
  ctx.font = "bold 11px ui-monospace, monospace";
  const plateW = Math.max(66, ctx.measureText(label).width + 18);
  drawPixelRect(ctx, x - plateW / 2, y + 40, plateW, 17, "#0f172a");
  ctx.strokeStyle = state === "offline" ? "#334155" : color;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(Math.round(x - plateW / 2) + 0.5, Math.round(y + 40) + 0.5, Math.round(plateW), 17);

  ctx.fillStyle = state === "offline" ? "#64748b" : "#f8fafc";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, x, y + 49);

  // Tiny lane pills underneath nameplate
  if (lanes.length > 0) {
    const laneStr = lanes.slice(0, 2).join(" · ");
    ctx.font = "10px ui-monospace, monospace";
    ctx.fillStyle = "#64748b";
    ctx.fillText(laneStr, x, y + 65);
  }
}

export function drawMinionSprite(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  options: {
    color: string;
    accentColor: string;
    state: AgentState;
    activity: TaskActivity;
    moving: boolean;
    facing: "up" | "down" | "left" | "right";
    tick: number;
  },
): void {
  const { color, accentColor, state, activity, moving, tick } = options;
  const p = 2; // 2x2 pixel grid size -> sprite ~24x32 px

  let bobY = 0;
  if (moving) {
    bobY = (Math.floor(tick / 6) % 2) * -2;
  } else if (state === "working") {
    bobY = Math.floor(tick / 5) % 2;
  } else if (state === "idle") {
    bobY = Math.sin(tick * 0.08) > 0.4 ? -1 : 0;
  }

  const sx = Math.round(x - 6 * p);
  const sy = Math.round(y - 12 * p + bobY);

  // Shadow
  drawPixelRect(ctx, x - 8, y + 6, 16, 4, "rgba(0,0,0,0.4)");

  const skin = "#fde68a";
  const hair = "#1e293b";
  const pants = "#1e293b";
  const shoe = "#0f172a";

  // Head / hood
  drawPixelRect(ctx, sx + 2 * p, sy + 0 * p, 8 * p, 6 * p, hair);
  drawPixelRect(ctx, sx + 3 * p, sy + 2 * p, 6 * p, 4 * p, skin);

  // Visor / eyes
  const blink = tick % 140 > 134 && state !== "error";
  if (!blink) {
    const eyeColor = state === "error" ? "#ef4444" : "#0f172a";
    drawPixelRect(ctx, sx + 4 * p, sy + 3 * p, 1 * p, 1 * p, eyeColor);
    drawPixelRect(ctx, sx + 7 * p, sy + 3 * p, 1 * p, 1 * p, eyeColor);
  }

  // Headphones / antenna accent unique to AI minions
  drawPixelRect(ctx, sx + 1 * p, sy + 2 * p, 1 * p, 3 * p, accentColor);
  drawPixelRect(ctx, sx + 10 * p, sy + 2 * p, 1 * p, 3 * p, accentColor);
  drawPixelRect(ctx, sx + 5 * p, sy - 1 * p, 2 * p, 1 * p, accentColor);

  // Hoodie Torso
  drawPixelRect(ctx, sx + 2 * p, sy + 6 * p, 8 * p, 5 * p, color);
  drawPixelRect(ctx, sx + 4 * p, sy + 6 * p, 4 * p, 2 * p, accentColor);

  // Arms (animated typing / waving / pointing)
  const armBounce =
    !moving && (state === "working" || activity === "typing")
      ? (Math.floor(tick / 4) % 2) * p
      : 0;
  const leftArmY = sy + 6 * p - armBounce;
  const rightArmY = sy + 6 * p - (state === "working" ? p - armBounce : 0);

  if (state === "delegating") {
    // Pointing arm raised
    drawPixelRect(ctx, sx + 0 * p, sy + 6 * p, 2 * p, 4 * p, color);
    drawPixelRect(ctx, sx + 10 * p, sy + 5 * p, 3 * p, 2 * p, accentColor);
  } else {
    drawPixelRect(ctx, sx + 0 * p, leftArmY, 2 * p, 4 * p, color);
    drawPixelRect(ctx, sx + 10 * p, rightArmY, 2 * p, 4 * p, color);
  }

  // Legs
  const stride = moving ? (Math.floor(tick / 6) % 2 === 0 ? 1 : -1) * p : 0;
  drawPixelRect(ctx, sx + 3 * p, sy + 11 * p, 2 * p, 3 * p + Math.max(0, stride), pants);
  drawPixelRect(ctx, sx + 7 * p, sy + 11 * p, 2 * p, 3 * p + Math.max(0, -stride), pants);
  drawPixelRect(ctx, sx + 3 * p, sy + 14 * p, 2 * p, 1 * p, shoe);
  drawPixelRect(ctx, sx + 7 * p, sy + 14 * p, 2 * p, 1 * p, shoe);

  // Status badge / floating icon above head
  if (state === "error") {
    const pulse = tick % 24 < 12 ? 0 : -2;
    drawPixelRect(ctx, x - 7, sy - 16 + pulse, 14, 14, "#dc2626");
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 11px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("!", x, sy - 9 + pulse);
  } else if (state === "waiting_input") {
    drawPixelRect(ctx, x - 7, sy - 16, 14, 14, "#d97706");
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 11px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("?", x, sy - 9);
  }
}

export function drawEnvironment(ctx: CanvasRenderingContext2D, tick: number): void {
  // Base background
  drawPixelRect(ctx, 0, 0, SCENE_W, SCENE_H, "#0d1320");

  // Checkerboard pixel office floor
  const tile = 32;
  for (let gx = 16; gx < SCENE_W - 16; gx += tile) {
    for (let gy = 56; gy < SCENE_H - 16; gy += tile) {
      const isLounge = gy > 410;
      const even = ((gx / tile + gy / tile) | 0) % 2 === 0;
      if (isLounge) {
        drawPixelRect(ctx, gx, gy, tile, tile, even ? "#172033" : "#141c2d");
      } else {
        drawPixelRect(ctx, gx, gy, tile, tile, even ? "#131b2b" : "#101725");
      }
    }
  }

  // Top Wall & Windows
  drawPixelRect(ctx, 16, 12, SCENE_W - 32, 46, "#1e293b");
  drawPixelRect(ctx, 16, 54, SCENE_W - 32, 4, "#334155");

  for (let wx = 64; wx <= 760; wx += 170) {
    drawPixelRect(ctx, wx, 18, 92, 30, "#0f172a");
    drawPixelRect(ctx, wx + 3, 21, 86, 24, "#0b2545");
    // Stars / distant lights in night skyline
    drawPixelRect(ctx, wx + 12, 26, 2, 2, "#bae6fd");
    drawPixelRect(ctx, wx + 48, 24, 2, 2, "#fde68a");
    drawPixelRect(ctx, wx + 72, 29, 2, 2, "#7dd3fc");
    // Window frame divider
    drawPixelRect(ctx, wx + 45, 21, 2, 24, "#1e293b");
  }

  // Whiteboard (top-left)
  drawPixelRect(ctx, 26, 16, 28, 34, "#e2e8f0");
  drawPixelRect(ctx, 29, 20, 14, 3, "#38bdf8");
  drawPixelRect(ctx, 29, 26, 20, 2, "#22c55e");
  drawPixelRect(ctx, 29, 31, 16, 2, "#f59e0b");

  // Server Rack (top-right)
  drawPixelRect(ctx, SCENE_W - 76, 18, 44, 48, "#0f172a");
  drawPixelRect(ctx, SCENE_W - 72, 22, 36, 12, "#1e293b");
  drawPixelRect(ctx, SCENE_W - 72, 37, 36, 12, "#1e293b");
  drawPixelRect(ctx, SCENE_W - 72, 52, 36, 10, "#1e293b");
  const led1 = tick % 30 < 15 ? "#22c55e" : "#14532d";
  const led2 = (tick + 10) % 24 < 12 ? "#38bdf8" : "#0c4a6e";
  drawPixelRect(ctx, SCENE_W - 68, 26, 4, 4, led1);
  drawPixelRect(ctx, SCENE_W - 60, 26, 4, 4, led2);
  drawPixelRect(ctx, SCENE_W - 68, 41, 4, 4, led2);
  drawPixelRect(ctx, SCENE_W - 60, 41, 4, 4, led1);

  // Break Lounge Zone Divider & Rug (bottom section)
  drawPixelRect(ctx, 16, 408, SCENE_W - 32, 3, "#26344e");
  ctx.fillStyle = "#64748b";
  ctx.font = "bold 10px ui-monospace, monospace";
  ctx.textAlign = "left";
  ctx.fillText("BREAK LOUNGE & COFFEE BAR", 28, 424);

  // Cozy Lounge Rug
  drawPixelRect(ctx, 250, 446, 440, 118, "#1e293b");
  drawPixelRect(ctx, 258, 454, 424, 102, "#253147");

  // Lounge Sofa
  drawPixelRect(ctx, 350, 466, 140, 36, "#312e81");
  drawPixelRect(ctx, 356, 474, 128, 24, "#4338ca");
  drawPixelRect(ctx, 350, 466, 12, 36, "#1e1b4b");
  drawPixelRect(ctx, 478, 466, 12, 36, "#1e1b4b");

  // Coffee Table
  drawPixelRect(ctx, 386, 514, 68, 24, "#78350f");
  drawPixelRect(ctx, 390, 517, 60, 16, "#92400e");

  // Coffee Bar (bottom-left)
  drawPixelRect(ctx, 46, 462, 92, 38, "#475569");
  drawPixelRect(ctx, 50, 466, 84, 16, "#64748b");
  drawPixelRect(ctx, 64, 446, 26, 22, "#0f172a");
  drawPixelRect(ctx, 68, 450, 18, 10, "#38bdf8");
  // Animated coffee steam
  const steamOffset = Math.floor(tick / 12) % 6;
  drawPixelRect(ctx, 74, 440 - steamOffset, 3, 4, "rgba(226, 232, 240, 0.5)");
  drawPixelRect(ctx, 80, 437 - ((steamOffset + 3) % 6), 3, 4, "rgba(226, 232, 240, 0.4)");

  // Potted Pixel Plants
  const drawPlant = (px: number, py: number) => {
    drawPixelRect(ctx, px, py + 12, 18, 12, "#9a3412");
    drawPixelRect(ctx, px + 2, py + 10, 14, 4, "#c2410c");
    drawPixelRect(ctx, px + 2, py, 14, 10, "#15803d");
    drawPixelRect(ctx, px + 5, py - 4, 8, 6, "#22c55e");
  };
  drawPlant(28, 80);
  drawPlant(SCENE_W - 52, 80);
  drawPlant(760, 470);
  drawPlant(175, 470);
}
