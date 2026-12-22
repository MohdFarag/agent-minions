import type { AgentInfo } from "../../shared/types";

export const SCENE_W = 480;
export const sceneHeight = (count: number) =>
  164 + Math.max(2, Math.ceil(count / 3)) * 98;
type Context = CanvasRenderingContext2D;
const ink = "#18182f",
  cream = "#fff3d7",
  mint = "#68e5bc";
const colors: Record<string, string> = {
  claude: "#ff865f",
  codex: "#58dfbc",
  agy: "#70beff",
  opencode: "#c493ff",
  kiro: "#ffc44e",
  copilot: "#ff8fb9",
  cursor: "#74e0ec",
  aider: "#fc9973",
  grok: "#c0daff",
};
export const tint = (a: AgentInfo) => colors[a.id] ?? a.accentColor;

// All furniture and characters share the same low-resolution pixel grid.
function brush(c: Context) {
  return (x: number, y: number, w: number, h: number, color: string) => {
    c.fillStyle = color;
    c.fillRect(Math.round(x), Math.round(y), w, h);
  };
}
function glow(c: Context, x: number, y: number, r: number, color: string) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, color.slice(0, 7) + "00");
  c.fillStyle = g;
  c.fillRect(x - r, y - r, r * 2, r * 2);
}
function plant(c: Context, x: number, y: number, s = 1) {
  c.save();
  c.translate(x, y);
  c.scale(s, s);
  const p = brush(c);
  p(-5, -8, 10, 8, ink);
  p(-4, -7, 8, 6, "#b96755");
  p(-4, -6, 3, 4, "#faac75");
  p(-6, -9, 12, 3, ink);
  p(-5, -8, 10, 2, "#ffbc85");
  for (const d of [-1, 1]) {
    p(d * 3 - 3, -14, 6, 5, "#236066");
    p(d * 5 - 2, -16, 5, 5, "#319782");
    p(d * 5 - 2, -16, 4, 2, "#6bd698");
  }
  p(-2, -20, 5, 10, "#298378");
  p(-2, -19, 2, 6, "#91e2a2");
  p(-1, -21, 3, 2, mint);
  c.restore();
}
function shelf(c: Context, x: number) {
  const p = brush(c);
  p(x, 9, 54, 66, ink);
  p(x + 2, 11, 50, 61, "#694151");
  p(x + 4, 13, 46, 57, "#30253e");
  for (let i = 0; i < 3; i++) {
    const y = 29 + i * 19;
    p(x + 3, y, 48, 3, "#985b58");
    p(x + 3, y, 48, 1, "#e6936b");
    for (let j = 0; j < 10; j++) {
      const h = 8 + ((j * 13 + i * 3) % 7);
      const bx = x + 6 + j * 4;
      p(
        bx,
        y - h,
        3,
        h,
        ["#437785", "#cd7163", "#8a5d91", "#e4ac6d", "#5685af"][(i + j) % 5],
      );
      p(bx, y - 4, 3, 1, "#ffe9aa90");
    }
  }
}
export function environment(c: Context, height: number) {
  const p = brush(c);
  p(0, 0, 480, height, "#473550");
  for (let y = 0; y < 76; y += 8)
    for (let x = -(y % 16); x < 480; x += 20)
      p(x, y, 19, 7, (x + y) % 3 ? "#593e58" : "#523954");
  // Sunset over three layers of high-rises.
  p(74, 4, 332, 66, ink);
  const sky = c.createLinearGradient(0, 6, 0, 60);
  ["#413c91", "#9263c8", "#f8879b", "#ffcb87"].forEach((v, i) =>
    sky.addColorStop(i / 3, v),
  );
  c.fillStyle = sky;
  c.fillRect(77, 7, 326, 59);
  for (let i = 0; i < 57; i++)
    p(78 + ((i * 47) % 320), 8 + ((i * 19) % 22), 1, 1, "#ffe4e2");
  glow(c, 279, 35, 36, "#ffd38098");
  for (let i = -13; i <= 13; i++) {
    const r = Math.round(Math.sqrt(175 - i * i));
    p(279 - r, 35 + i, 2 * r, 1, "#fff3bb");
  }
  for (let i = 0; i < 19; i++)
    p(
      78 + ((i * 51) % 285),
      25 + ((i * 7) % 21),
      9 + (i % 5) * 5,
      1,
      "#ffe1b870",
    );
  for (let layer = 0; layer < 3; layer++) {
    for (let i = 0; i < 24; i++) {
      const x = 77 + 14 * i,
        y =
          27 +
          layer * 11 +
          Math.floor(8 * Math.sin(i * 836 + layer * 5)) +
          (i % 7);
      const col = ["#925d93", "#54447d", "#282c54"][layer];
      p(x, y, Math.min(14, 403 - x), 66 - y, col);
      if (i % 4 === 2) {
        p(x + 2, y - 4, 7, 4, col);
        p(x + 5, y - 11, 1, 8, col);
        p(x + 5, y - 11, 1, 1, "#ff8e82");
      }
      for (let row = y + 2; row < 65; row += 4)
        for (let k = 2; k < 12 && x + k < 402; k += 4)
          if ((row * 3 + i * k) % 7 < 3)
            p(x + k, row, 2, 2, (row + k) % 3 ? "#ffbe85" : "#c999db");
    }
  }
  for (let x = 128; x < 403; x += 55) {
    p(x, 6, 5, 61, ink);
    p(x + 4, 6, 1, 60, "#b57185");
  }
  p(75, 17, 330, 2, ink);
  p(70, 67, 340, 5, ink);
  p(70, 67, 340, 2, "#ee9574");
  shelf(c, 11);
  shelf(c, 415);
  p(0, 74, 480, 6, ink);
  p(0, 74, 480, 2, "#b46863");
  for (let y = 80; y < height; y += 10) {
    p(0, y, 480, 10, "#513448");
    for (let x = -((y * 3) % 68); x < 480; x += 68) {
      p(
        x,
        y,
        67,
        9,
        ["#805059", "#895661", "#794d59", "#86525a"][(Math.abs(x + y) % 7) % 4],
      );
      p(x, y, 67, 1, "#a66463");
      p(x + 9, y + 4, 17, 1, "#693c4a66");
      p(x + 35, y + 6, 23, 1, "#ffb47120");
    }
  }
  for (const x of [96, 240, 384]) {
    p(x - 1, 0, 2, 21, ink);
    p(x - 4, 19, 8, 4, ink);
    p(x - 7, 22, 14, 4, ink);
    p(x - 10, 25, 20, 4, ink);
    p(x - 9, 28, 18, 2, "#ffbd58");
    p(x - 4, 30, 8, 2, cream);
    glow(c, x, 30, 23, "#ffb14877");
    glow(c, x, 95, 80, "#ff945038");
  }
  plant(c, 21, 102, 2);
  plant(c, 459, 102, 2);
  // Lounge, woven rug, sofa and record cabinet.
  c.save();
  c.translate(0, height - 64);
  p(4, 6, 472, 58, "#41294066");
  p(100, 9, 280, 55, "#332945");
  p(103, 11, 274, 52, "#475078");
  for (const y of [13, 58]) {
    p(106, y, 268, 1, "#edaa84");
    for (let x = 108; x < 374; x += 6)
      p(x, y === 13 ? 15 : 56, 3, 1, "#df8c85");
  }
  p(165, 8, 150, 40, ink);
  p(168, 10, 144, 24, "#246073");
  for (let x = 170; x < 305; x += 36) {
    p(x, 11, 35, 18, "#398392");
    p(x, 11, 35, 2, "#53b0a5");
    p(x, 29, 35, 8, "#57b8ab");
    p(x, 37, 35, 5, "#2b7480");
  }
  for (const x of [160, 306]) {
    p(x, 22, 14, 24, ink);
    p(x + 2, 24, 10, 20, "#348493");
    p(x + 2, 24, 10, 8, "#65c8af");
  }
  for (const x of [178, 284]) {
    p(x, 17, 16, 14, "#994957");
    p(x + 1, 16, 14, 12, "#ff9973");
    p(x + 4, 19, 8, 6, "#ffc582");
  }
  for (const x of [32, 388]) {
    p(x, 22, 61, 31, ink);
    p(x + 2, 24, 57, 24, "#8e5050");
    p(x, 22, 61, 3, "#ffc07e");
    for (const dx of [4, 31]) {
      p(x + dx, 28, 25, 18, "#bb7057");
      p(x + dx + 10, 31, 6, 2, ink);
    }
  }
  p(40, 2, 25, 20, ink);
  p(42, 4, 21, 5, "#b7a7ae");
  p(45, 11, 15, 9, "#51374a");
  p(49, 15, 7, 5, cream);
  p(392, 7, 52, 15, ink);
  p(396, 10, 20, 8, "#343955");
  for (let x = 398; x <= 414; x += 3) p(x, 12, 1, 4, mint);
  for (const x of [421, 431]) p(x, 11, 6, 6, "#f5ac73");
  plant(c, 79, 22);
  plant(c, 134, 42, 2);
  plant(c, 346, 42, 2);
  c.restore();
}

export function robot(c: Context, a: AgentInfo, t: number) {
  const p = brush(c),
    color = tint(a);
  const phase = t + a.id.charCodeAt(1) * 11;
  const off = a.state === "offline",
    busy = !off && a.state !== "idle";
  if (off) c.globalAlpha = 0.62;
  p(-12, -4, 24, 17, ink);
  p(-10, -3, 20, 14, color);
  p(-5, 4, 10, 5, ink);
  c.save();
  c.translate(0, Math.round(Math.sin(phase / 10) * (busy ? 1 : 0.6)));
  switch (a.id) {
    case "claude":
      for (const x of [-11, -3, 5]) {
        p(x, -20, 6, 7, ink);
        p(x + 1, -19, 4, 6, color);
      }
      break;
    case "codex":
      p(-1, -21, 2, 7, ink);
      p(-4, -23, 8, 5, ink);
      p(-3, -22, 6, 3, color);
      break;
    case "agy":
      for (const x of [-18, 12]) {
        p(x, -18, 6, 14, ink);
        p(x + 1, -17, 4, 12, color);
        p(x + 2, -15, 2, 6, cream);
      }
      break;
    case "opencode":
      for (const x of [-14, 5]) {
        p(x, -20, 9, 9, ink);
        p(x + 2, -18, 5, 6, color);
        p(x + 3, -16, 3, 3, "#ffacbe");
      }
      break;
    case "kiro":
      p(-10, -19, 20, 6, ink);
      p(-8, -18, 16, 5, color);
      p(-3, -21, 6, 8, ink);
      p(-2, -20, 4, 7, color);
      break;
    case "copilot":
      p(-12, -18, 24, 4, ink);
      p(-14, -16, 28, 5, ink);
      p(-10, -17, 20, 2, cream);
      break;
  }
  p(-15, -12, 30, 13, ink);
  p(-12, -15, 24, 19, ink);
  p(-13, -12, 26, 13, color);
  p(-11, -13, 22, 15, color);
  p(-10, -13, 19, 1, "#ffffff99");
  p(-13, -11, 2, 7, "#ffffff66");
  p(-11, -9, 22, 9, ink);
  p(-9, -10, 18, 11, ink);
  p(-8, -9, 16, 1, "#434263");
  for (const d of [-1, 1]) {
    const x = 5 * d - 1;
    p(d * 15 - 2, -9, 5, 9, ink);
    p(d * 15 - 1, -8, 3, 6, color);
    if (a.state === "error") {
      p(x - 1, -7, 4, 4, "#ff655d");
      p(x, -6, 2, 2, ink);
    } else if (off || phase % 87 < 3) p(x - 1, -4, 5, 1, color);
    else {
      p(x, -7, 3, 5, busy ? mint : cream);
      p(x, -7, 1, 2, "#fff");
    }
    p(d * 8 - 1, -3, 3, 1, "#ff9697");
  }
  if (a.id === "kiro") p(-17, -14, 34, 3, "#ffe188");
  if ((a.quota?.primaryRemainingPct ?? 100) <= 20) {
    p(12, -16, 3, 6, "#89e7ff");
    p(13, -18, 1, 4, cream);
  }
  c.restore();
  c.globalAlpha = 1;
}

export function station(
  c: Context,
  a: AgentInfo,
  t: number,
  selected: boolean,
  hover: boolean,
  mvp: boolean,
) {
  const p = brush(c),
    color = tint(a),
    idle = a.state === "idle",
    off = a.state === "offline";
  const led = off
    ? "#a79db5"
    : a.state === "error"
      ? "#ff676d"
      : idle
        ? mint
        : a.state === "delegating"
          ? "#c69aff"
          : "#ffc960";
  const tier = a.progression?.deskTier ?? 1;
  p(-55, 26, 112, 11, "#40283f80");
  p(-46, 34, 92, 6, "#40283f80");
  if (selected || hover) {
    glow(c, 0, 2, 58, color + "5f");
    for (const d of [-1, 1])
      for (const v of [-1, 1]) {
        const x = 58 * d,
          y = 38 * v;
        p(x - (d > 0 ? 9 : 0), y, 11, 2, selected ? cream : color);
        p(x, y - (v > 0 ? 7 : 0), 2, 9, selected ? cream : color);
      }
  }
  p(-26, -16, 33, 33, ink);
  p(-24, -14, 29, 26, "#444360");
  p(-21, -12, 23, 4, "#676384");
  p(-51, 0, 102, 21, ink);
  p(-49, 2, 98, 17, "#d6865e");
  p(-49, 3, 98, 12, "#f8b574");
  for (const x of [-47, 30]) {
    p(x, 18, 17, 15, ink);
    p(x + 2, 18, 13, 13, "#9c5650");
    p(x + 2, 23, 13, 2, ink);
    p(x + 6, 26, 5, 1, "#ffca78");
  }
  p(-51, 15, 102, 7, ink);
  p(-49, 16, 98, 4, "#b16450");
  p(-49, 16, 98, 1, "#ffda94");
  p(-29, 2, 60, 12, "#51445e");
  p(-27, 3, 56, 10, "#34314d");
  c.save();
  c.translate(idle ? -12 : -7, -6);
  robot(c, a, t);
  c.restore();
  for (const d of [-1, 1]) {
    const y = !idle && !off && (Math.floor(t / 3) + d + 1) % 4 < 2 ? 4 : 6;
    const x = (idle ? -12 : -7) + d * 10;
    p(x - 4, y - 2, 9, 7, ink);
    p(x - 3, y - 1, 7, 4, color);
  }
  // Angled laptop lid, hinge, light strip, terminal mark and status light.
  p(0, 10, 31, 4, ink);
  p(1, 11, 29, 2, "#cfcee3");
  p(4, -5, 27, 16, ink);
  p(3, 1, 27, 10, ink);
  p(5, -4, 25, 13, "#7782a9");
  p(5, -4, 25, 1, "#d3d9ea");
  p(5, 1, 24, 8, "#677096");
  p(14, 0, 2, 1, cream);
  p(16, 1, 2, 2, cream);
  p(14, 3, 2, 1, cream);
  p(19, 3, 4, 1, cream);
  p(25, 11, 3, 1, led);
  if (!idle && !off) glow(c, 5, 0, 17, led + "72");
  if (a.id === "codex" || a.id === "kiro") {
    // Reference books and sticky tabs.
    for (let i = 0; i < 3; i++) {
      const x = -46 + (i % 2) * 2,
        y = 7 - i * 4;
      p(x, y, 14, 4, ink);
      p(x + 1, y, 12, 3, [color, "#ea7859", "#4988a8"][i]);
      p(x + 3, y + 1, 10, 1, cream);
    }
    p(-41, -6, 7, 4, "#ffde80");
  } else if (a.id === "agy" || a.id === "copilot") {
    p(-46, -11, 2, 17, ink);
    p(-48, 6, 12, 3, ink);
    p(-46, 6, 9, 1, color);
    for (let i = 0; i < 8; i++) p(-45 + i, -11 - i, 3, 3, ink);
    p(-39, -19, 7, 3, ink);
    p(-37, -17, 8, 4, color);
    p(-38, -13, 10, 2, ink);
    p(-35, -11, 5, 2, cream);
    glow(c, -33, -7, 16, "#ffe79f9c");
  } else plant(c, -40, 9);
  p(35, 2, 9, 9, ink);
  p(43, 4, 4, 5, ink);
  p(36, 3, 7, 7, cream);
  p(36, 3, 7, 2, "#76404c");
  p(37, 6, 4, 3, color);
  if (!off)
    for (let j = 0; j < 3; j++)
      p(
        38 + (j % 2),
        -1 - ((j * 3 + Math.floor(t / 5)) % 9),
        2,
        2,
        "#fff2d484",
      );
  for (let i = 1; i < tier; i++) p(-46 + 4 * i, 18, 2, 1, "#ffda71");
  if (mvp) {
    p(-27, -27, 9, 5, "#ffd156");
    for (const x of [-27, -23, -19]) p(x, -30, 1, 4, "#ffe895");
  }
  const label = a.name;
  c.font = "bold 7px monospace";
  c.textAlign = "center";
  c.textBaseline = "middle";
  const w = Math.ceil(c.measureText(label).width / 2) + 10;
  p(-w, 24, w * 2, 14, ink);
  p(-w + 1, 25, w * 2 - 2, 12, selected ? color : "#302c46");
  p(-w + 4, 30, 3, 3, selected ? ink : led);
  c.fillStyle = selected ? ink : cream;
  c.fillText(label, 3, 31.5);
  if (!idle) {
    const text = off
      ? "Offline"
      : a.state === "error"
        ? "Failed"
        : a.state === "delegating"
          ? "Handoff"
          : a.state === "waiting_input"
            ? "Waiting"
            : a.state === "reading"
              ? "Reading"
              : a.activity === "idle"
                ? "Working"
                : a.activity;
    p(11, -29, 43, 12, ink);
    p(12, -28, 41, 10, led);
    c.fillStyle = ink;
    c.fillText(text, 32, -22);
  }
}

// The office cat naps on the middle cushion.
export function cat(c: Context, height: number, t: number) {
  const p = brush(c);
  c.save();
  c.translate(240, height - 31);
  p(-16, -2, 34, 4, ink);
  p(-9, -10, 23, 10, ink);
  p(-6, -12, 16, 5, ink);
  p(-7, -9, 19, 9, "#ed935d");
  p(-5, -10, 14, 4, "#ffc478");
  for (let x = 0; x < 10; x += 4) p(x, -10, 2, 4, "#b6644b");
  p(12, -6, 6, 6, ink);
  p(15, -8 + Math.round(Math.sin(t / 6)), 4, 5, ink);
  p(12, -4, 5, 2, "#ffbf74");
  c.translate(-10, Math.round(Math.cos(t / 12)));
  p(-7, -10, 15, 10, ink);
  for (const x of [-7, 3]) {
    p(x, -14, 5, 5, ink);
    p(x + 1, -12, 3, 4, "#ffb983");
  }
  p(-6, -9, 13, 8, "#ffba77");
  p(-4, -5, 3, 1, ink);
  p(2, -5, 3, 1, ink);
  p(-1, -4, 3, 2, cream);
  p(0, -4, 1, 1, ink);
  c.restore();
}
