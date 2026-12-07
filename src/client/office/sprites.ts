import type { AgentState, TaskActivity } from "../../shared/types";

export const SCENE_W = 1080;
export const SCENE_H = 854;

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

export function drawStrokeRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  lineWidth = 2,
): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.strokeRect(
    Math.round(x) + 0.5,
    Math.round(y) + 0.5,
    Math.round(w) - 1,
    Math.round(h) - 1,
  );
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
    deskTier?: 1 | 2 | 3 | 4;
    quotaPct?: number | null;
  },
): void {
  const {
    label,
    color,
    state,
    activity,
    selected,
    hovered,
    lanes,
    tick,
    deskTier = 1,
    quotaPct = null,
  } = options;

  // Subtle architectural selection/hover frame
  if (selected || hovered) {
    ctx.save();
    ctx.strokeStyle = selected ? "#E87A35" : "rgba(35, 32, 28, 0.5)";
    ctx.lineWidth = selected ? 2.5 : 1.5;
    ctx.setLineDash(selected ? [] : [5, 4]);
    ctx.strokeRect(Math.round(x - 74), Math.round(y - 34), 148, 118);
    ctx.restore();
  }

  // Floor shadow on warm oak
  drawPixelRect(ctx, x - 66, y + 40, 132, 12, "#B58D5B");

  // Warm wooden desk
  drawPixelRect(ctx, x - 64, y, 128, 36, "#A87344");
  drawStrokeRect(ctx, x - 64, y, 128, 36, "#6E4726", 2);
  drawPixelRect(ctx, x - 64, y + 32, 128, 10, "#85572F");

  // Tier 3+ warm brass lamp light cone on desk
  if (deskTier >= 3 && state !== "offline") {
    drawPixelRect(ctx, x - 58, y + 4, 24, 18, "rgba(246, 226, 127, 0.16)");
  }

  // Monitor helper
  const drawMonitor = (mx: number, my: number, mw: number, mh: number) => {
    drawPixelRect(ctx, mx, my, mw, mh, "#23201C");
    let screenColor = "#2B2E33";
    if (state === "working") {
      screenColor = activity === "shell" ? "#264032" : "#22384A";
    } else if (state === "reading" || state === "delegating") {
      screenColor = "#4F3E1E";
    } else if (state === "error") {
      screenColor = tick % 24 < 12 ? "#5E2321" : "#441918";
    } else if (state === "waiting_input") {
      screenColor = "#59411D";
    }
    drawPixelRect(ctx, mx + 3, my + 3, mw - 6, mh - 6, screenColor);

    if (state === "working" || state === "reading" || state === "delegating") {
      const lineCol =
        state === "delegating"
          ? "#F1CA83"
          : state === "reading"
            ? "#E5B567"
            : activity === "shell"
              ? "#8CC89A"
              : "#9AD0F5";
      const offset = (Math.floor(tick / 9) % 3) * 3;
      drawPixelRect(ctx, mx + 5, my + 6, mw - 14, 2, lineCol);
      drawPixelRect(ctx, mx + 5, my + 10, Math.max(8, mw - 18 - offset), 2, lineCol);
      drawPixelRect(ctx, mx + 5, my + 14, Math.max(6, mw - 16), 2, "rgba(251, 247, 238, 0.35)");
    } else if (state === "error") {
      drawPixelRect(ctx, mx + 6, my + 7, mw - 12, 2, "#F3A39E");
      drawPixelRect(ctx, mx + 9, my + 12, mw - 18, 2, "#D94B43");
    }
  };

  // Monitors scale with Desk Tier (1: single, 2-3: dual, 4: triple rig)
  if (deskTier === 1) {
    drawMonitor(x - 22, y - 24, 44, 24);
  } else if (deskTier >= 4) {
    drawMonitor(x - 48, y - 23, 30, 23);
    drawMonitor(x - 16, y - 26, 32, 26);
    drawMonitor(x + 18, y - 23, 30, 23);
  } else {
    drawMonitor(x - 42, y - 24, 38, 24);
    drawMonitor(x + 4, y - 24, 38, 24);
  }

  // Tier 2+: tiny desk succulent + yellow sticky note on left monitor
  if (deskTier >= 2) {
    drawPixelRect(ctx, x - 58, y + 6, 10, 8, "#B85D3B");
    drawPixelRect(ctx, x - 57, y + 1, 8, 6, "#4A7C59");
    drawPixelRect(ctx, x - 55, y - 1, 4, 3, "#5BA36C");
    drawPixelRect(ctx, x - 40, y - 21, 7, 7, "#F6E27F");
  }

  // Tier 3+: warm brass lamp (left) + golden mini trophy (right)
  if (deskTier >= 3) {
    drawPixelRect(ctx, x - 56, y - 10, 4, 14, "#9E6A1E");
    drawPixelRect(ctx, x - 60, y - 14, 12, 6, "#D99B38");
    drawPixelRect(ctx, x + 36, y - 9, 6, 7, "#F6E27F");
    drawPixelRect(ctx, x + 37, y - 2, 4, 4, "#9E6A1E");
  }

  // Keyboard
  drawPixelRect(ctx, x - 20, y + 8, 36, 6, "#2E2B26");
  drawPixelRect(ctx, x - 18, y + 9, 32, 3, "#787166");

  // Coffee Mug / Caffeine Stamina State
  if (quotaPct !== null && quotaPct <= 20) {
    // Low stamina: empty tipped mug + pulsing vermilion pip
    drawPixelRect(ctx, x + 44, y + 13, 12, 7, "#5C5346");
    drawPixelRect(ctx, x + 46, y + 14, 4, 5, "#23201C");
    if (tick % 24 < 14) {
      drawPixelRect(ctx, x + 56, y + 4, 5, 5, "#D94B43");
    }
  } else {
    drawPixelRect(ctx, x + 46, y + 8, 10, 12, color);
    drawPixelRect(ctx, x + 47, y + 8, 8, 2, "#FBF7EE");
    if (quotaPct === null || quotaPct > 50) {
      // Fresh coffee steam
      const steamStep = Math.floor(tick / 14) % 5;
      drawPixelRect(ctx, x + 49, y + 2 - steamStep, 2, 4, "rgba(251, 247, 238, 0.7)");
      drawPixelRect(ctx, x + 53, y + 4 - ((steamStep + 2) % 5), 2, 3, "rgba(251, 247, 238, 0.5)");
    } else {
      // Medium stamina ochre pip
      drawPixelRect(ctx, x + 56, y + 4, 5, 5, "#D99B38");
    }
  }

  // Dark wooden nameplate (gold trim for Tier 4 Principal+)
  const plateBorder =
    state === "error"
      ? "#D94B43"
      : state === "delegating"
        ? "#D99B38"
        : state === "working" || state === "reading"
          ? "#E87A35"
          : deskTier >= 4
            ? "#D99B38"
            : state === "offline"
              ? "#4A453D"
              : "#5C5346";

  ctx.font = "700 11px 'JetBrains Mono', ui-monospace, monospace";
  const plateW = Math.max(100, ctx.measureText(label).width + 22);
  drawPixelRect(ctx, x - plateW / 2, y + 52, plateW, 22, "#23201C");
  drawStrokeRect(ctx, x - plateW / 2, y + 52, plateW, 22, plateBorder, 2);

  ctx.fillStyle = state === "offline" ? "#787166" : "#FBF7EE";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, x, y + 63);

  // Subtle lane label below plate
  if (lanes.length > 0) {
    ctx.font = "600 10px 'JetBrains Mono', ui-monospace, monospace";
    ctx.fillStyle = "#6E5338";
    ctx.fillText(lanes.slice(0, 2).join(" · "), x, y + 84);
  }
}

export function drawMinionSprite(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  options: {
    agentId: string;
    color: string;
    accentColor: string;
    state: AgentState;
    activity: TaskActivity;
    moving: boolean;
    tick: number;
    quotaPct?: number | null;
  },
): void {
  const { agentId, color, accentColor, state, activity, moving, tick, quotaPct = null } = options;
  const lowStamina = quotaPct !== null && quotaPct <= 20;

  let bobY = 0;
  if (moving) {
    bobY = (Math.floor(tick / 6) % 2) * -2;
  } else if (state === "working") {
    bobY = Math.floor(tick / 5) % 2;
  } else if (state === "idle") {
    bobY = Math.sin(tick * 0.07) > 0.4 ? -1 : 0;
  }
  if (lowStamina && !moving) {
    bobY += 1;
  }

  const headX = Math.round(x - 10);
  const headY = Math.round(y - 24 + bobY);

  // Shadow
  drawPixelRect(ctx, x - 11, y + 10, 22, 4, "rgba(35, 32, 28, 0.25)");

  // Legs
  const stride = moving ? (Math.floor(tick / 6) % 2 === 0 ? 2 : -2) : 0;
  drawPixelRect(ctx, x - 8, y + 4, 5, 6 + Math.max(0, stride), "#23201C");
  drawPixelRect(ctx, x + 3, y + 4, 5, 6 + Math.max(0, -stride), "#23201C");

  // Torso / outfit
  drawPixelRect(ctx, x - 12, headY + 16, 24, 18, color);
  drawStrokeRect(ctx, x - 12, headY + 16, 24, 18, "#23201C", 1);
  drawPixelRect(ctx, x - 4, headY + 17, 8, 5, accentColor);

  // Arms
  const armBounce =
    !moving && (state === "working" || activity === "typing")
      ? (Math.floor(tick / 4) % 2) * 2
      : 0;
  drawPixelRect(ctx, x - 15, headY + 17 - armBounce, 3, 12, color);
  if (state === "delegating") {
    drawPixelRect(ctx, x + 12, headY + 15, 6, 4, accentColor);
  } else {
    drawPixelRect(
      ctx,
      x + 12,
      headY + 17 - (state === "working" ? 2 - armBounce : 0),
      3,
      12,
      color,
    );
  }

  // Head
  drawPixelRect(ctx, headX, headY, 20, 16, "#F3D3A8");
  drawStrokeRect(ctx, headX, headY, 20, 16, "#23201C", 1);

  // Eyes (half-lidded when low stamina)
  const blink = tick % 150 > 144 && state !== "error";
  if (!blink) {
    const eyeColor = state === "error" ? "#D94B43" : "#1C1B18";
    const eyeH = lowStamina ? 2 : 3;
    const eyeOff = lowStamina ? 7 : 6;
    drawPixelRect(ctx, x - 6, headY + eyeOff, 3, eyeH, eyeColor);
    drawPixelRect(ctx, x + 3, headY + eyeOff, 3, eyeH, eyeColor);
  }

  // Sweat drop when low stamina (<= 20% quota remaining)
  if (lowStamina) {
    const dropBob = Math.floor(tick / 10) % 3;
    drawPixelRect(ctx, x + 11, headY + 1 + dropBob, 3, 5, "#7AB0E2");
    drawPixelRect(ctx, x + 12, headY + dropBob, 1, 2, "#FBF7EE");
  }

  // Character-specific signature props
  if (agentId === "claude") {
    drawStrokeRect(ctx, x - 8, headY + 5, 6, 5, "#23201C", 1);
    drawStrokeRect(ctx, x + 2, headY + 5, 6, 5, "#23201C", 1);
    drawPixelRect(ctx, x - 2, headY + 7, 4, 1, "#23201C");
  } else if (agentId === "codex") {
    drawPixelRect(ctx, x - 11, headY - 5, 24, 6, "#2D5D3E");
    drawStrokeRect(ctx, x - 11, headY - 5, 24, 6, "#23201C", 1);
  } else if (agentId === "agy") {
    drawPixelRect(ctx, x - 8, headY + 5, 16, 5, "#60B8E8");
    drawStrokeRect(ctx, x - 8, headY + 5, 16, 5, "#23201C", 1);
  } else if (agentId === "opencode") {
    drawPixelRect(ctx, x - 13, headY + 3, 4, 10, "#23201C");
    drawPixelRect(ctx, x + 9, headY + 3, 4, 10, "#23201C");
    drawPixelRect(ctx, x - 9, headY - 2, 18, 2, "#23201C");
  } else if (agentId === "kiro") {
    drawPixelRect(ctx, x - 10, headY - 5, 20, 7, "#C7882A");
    drawStrokeRect(ctx, x - 10, headY - 5, 20, 7, "#23201C", 1);
    drawPixelRect(ctx, x - 11, headY, 22, 3, "#9E6A1E");
  } else if (agentId === "copilot") {
    drawPixelRect(ctx, x - 9, headY + 3, 18, 5, "#8AB4DF");
    drawStrokeRect(ctx, x - 9, headY + 3, 18, 5, "#23201C", 1);
  }
}

export function drawEnvironment(
  ctx: CanvasRenderingContext2D,
  tick: number,
  mvpAgent?: { id: string; name: string; color: string } | null,
): void {
  // Warm Honey-Oak Floor (top studio zone)
  drawPixelRect(ctx, 0, 0, SCENE_W, 600, "#D8B485");
  for (let py = 120; py < 600; py += 44) {
    drawPixelRect(ctx, 0, py, SCENE_W, 2, "#CFA876");
  }

  // Top Architectural Plaster Wall & Wooden Baseboard
  drawPixelRect(ctx, 0, 0, SCENE_W, 106, "#E9E3D5");
  drawPixelRect(ctx, 0, 102, SCENE_W, 6, "#8C6239");

  // Cork Pinboard (top-left)
  drawPixelRect(ctx, 24, 16, 94, 68, "#8C6239");
  drawPixelRect(ctx, 29, 21, 84, 58, "#C6955E");
  drawPixelRect(ctx, 36, 28, 22, 20, "#F6E27F");
  drawPixelRect(ctx, 64, 30, 20, 18, "#F3A39E");
  drawPixelRect(ctx, 46, 52, 28, 18, "#B8E0D2");

  // 4 Sunlit Sky Windows with gently drifting clouds
  const cloudDrift = Math.sin(tick * 0.01) * 4;
  [150, 355, 560, 765].forEach((wx, idx) => {
    drawPixelRect(ctx, wx, 16, 118, 64, "#8C6239");
    drawPixelRect(ctx, wx + 5, 21, 108, 54, "#A8D0E6");
    drawPixelRect(ctx, wx + 18 + cloudDrift, 34, 28, 10, "#FBF7EE");
    drawPixelRect(ctx, wx + 66 - cloudDrift * 0.6, 46 + (idx % 2) * 3, 30, 8, "#FBF7EE");
    drawPixelRect(ctx, wx + 58, 21, 3, 54, "#8C6239");
  });

  // Employee of the Day Gold-Framed Portrait (x: 904, y: 16, w: 66, h: 74)
  if (mvpAgent) {
    drawPixelRect(ctx, 904, 16, 66, 74, "#D99B38");
    drawStrokeRect(ctx, 904, 16, 66, 74, "#8C6239", 2);
    drawPixelRect(ctx, 910, 22, 54, 48, "#FBF7EE");
    // Mini portrait inside frame
    drawPixelRect(ctx, 929, 29, 16, 13, "#F3D3A8");
    drawStrokeRect(ctx, 929, 29, 16, 13, "#23201C", 1);
    drawPixelRect(ctx, 933, 34, 2, 2, "#1C1B18");
    drawPixelRect(ctx, 939, 34, 2, 2, "#1C1B18");
    drawPixelRect(ctx, 927, 42, 20, 14, mvpAgent.color);
    drawStrokeRect(ctx, 927, 42, 20, 14, "#23201C", 1);
    // Tiny gold star corner + MVP plaque
    drawPixelRect(ctx, 954, 24, 6, 6, "#F6E27F");
    drawPixelRect(ctx, 910, 72, 54, 13, "#23201C");
    ctx.fillStyle = "#F6E27F";
    ctx.font = "700 8.5px 'JetBrains Mono', ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`★ ${mvpAgent.id.toUpperCase()}`, 937, 78.5);
  }

  // Retro Server Tower (top-right)
  drawPixelRect(ctx, 988, 18, 62, 84, "#3A3732");
  drawPixelRect(ctx, 996, 26, 46, 18, "#25231F");
  drawPixelRect(ctx, 996, 48, 46, 18, "#25231F");
  const ledGreen = tick % 36 < 22 ? "#5BA36C" : "#32583B";
  const ledAmber = (tick + 12) % 28 < 14 ? "#E87A35" : "#78411D";
  drawPixelRect(ctx, 1002, 32, 6, 6, ledGreen);
  drawPixelRect(ctx, 1012, 32, 6, 6, ledAmber);
  drawPixelRect(ctx, 1002, 54, 6, 6, ledGreen);

  // Potted Monstera Plants
  const drawPlant = (px: number, py: number) => {
    drawPixelRect(ctx, px + 6, py + 24, 24, 20, "#B85D3B");
    drawPixelRect(ctx, px, py + 6, 18, 18, "#4A7C59");
    drawPixelRect(ctx, px + 16, py, 18, 22, "#5BA36C");
  };
  drawPlant(28, 124);
  drawPlant(1008, 124);
  drawPlant(974, 682);

  // === ESPRESSO & BREAK NOOK (bottom zone y: 600..854) ===
  drawPixelRect(ctx, 0, 600, SCENE_W, 8, "#8C6239");
  drawPixelRect(ctx, 0, 608, SCENE_W, SCENE_H - 608, "#E5DCCB");

  ctx.fillStyle = "#7C705E";
  ctx.font = "700 10px 'JetBrains Mono', ui-monospace, monospace";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText("ESPRESSO & BREAK NOOK", 28, 624);

  // Espresso Bar (bottom-left)
  drawPixelRect(ctx, 42, 682, 174, 54, "#8C6239");
  drawStrokeRect(ctx, 42, 682, 174, 54, "#5C3D21", 2);
  drawPixelRect(ctx, 48, 688, 162, 18, "#B8895C");
  drawPixelRect(ctx, 72, 658, 42, 32, "#3A3732");
  drawStrokeRect(ctx, 72, 658, 42, 32, "#23201C", 1);
  drawPixelRect(ctx, 82, 665, 22, 10, "#E87A35");
  const steam = Math.floor(tick / 12) % 7;
  drawPixelRect(ctx, 86, 646 - steam, 5, 8, "rgba(251, 247, 238, 0.75)");
  drawPixelRect(ctx, 96, 642 - ((steam + 3) % 7), 5, 8, "rgba(251, 247, 238, 0.55)");
  drawPixelRect(ctx, 140, 664, 52, 26, "#D8EEF5");
  drawStrokeRect(ctx, 140, 664, 52, 26, "#5C3D21", 1);

  // Woven Rug + Mid-Century Olive Sofa + Coffee Table
  drawPixelRect(ctx, 340, 652, 430, 158, "#D2C5AE");
  drawStrokeRect(ctx, 340, 652, 430, 158, "#B8A98E", 1);

  drawPixelRect(ctx, 436, 674, 228, 54, "#4E6B50");
  drawStrokeRect(ctx, 436, 674, 228, 54, "#334735", 2);
  drawPixelRect(ctx, 448, 684, 204, 30, "#628264");

  drawPixelRect(ctx, 494, 746, 110, 34, "#8C6239");
  drawStrokeRect(ctx, 494, 746, 110, 34, "#5C3D21", 1);
  drawPixelRect(ctx, 542, 754, 12, 10, "#FBF7EE");
}
