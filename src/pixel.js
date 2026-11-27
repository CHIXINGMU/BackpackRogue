// 软渲染底座：帧缓冲、废土调色板、矩形/线/圆、像素字、精灵、光照、HUD 小组件。
// 全部世界画面画进 pixelfx 的 color+light 双缓冲，最后 composite 一次上屏。
import {
  createFrame, clearFrame, composite, painterFor, hex, mix, clamp,
} from "../vendor/pixelfx/src/core/index.js";

export const W = 240;
export const H = 480;
export const TAU = Math.PI * 2;

const hx = (s) => hex(s);

// CSS 与 canvas 共用一套颜色，保证 DOM 面板和游戏里是同一个废土。
export const CSS = {
  ink: "#07070a", void: "#0b0b10", night: "#101018",
  asphalt: "#2b2a31", asphalt2: "#35333c", asphaltLo: "#1f1e24",
  gravel: "#403b33", gravelHi: "#575044", gravelLo: "#2a2620",
  rust: "#6e3a26", rustHi: "#9a583a", rustLo: "#43251c",
  steel: "#3b4350", steelHi: "#66758a", steelLo: "#242a31",
  sodium: "#ffb95c", sodiumHi: "#ffe3ad", sodiumLo: "#b06f26",
  hazard: "#e0c04a", hazardLo: "#8a7326",
  blood: "#b8403c", bloodLo: "#5e1f20",
  hp: "#d0503f", hpLo: "#5c2320",
  heal: "#79cf86", healLo: "#2f6340",
  spark: "#ffd76b", elec: "#6fd0ff", xp: "#5fc8d8",
  smoke: "#3a3a42", white: "#ffffff",
  text: "#ece5d5", textDim: "#9c9284",
  panel: "#15141a", panelHi: "#211f27", line: "#3b3742",
  // 稀有度阶
  t1: "#cfc8bb", t2: "#7fd08c", t3: "#5aa8e8", t4: "#b47ce8", t5: "#f2a04e", t6: "#ffd76b",
};

export const C = {};
for (const k in CSS) C[k] = hx(CSS[k]);
C.white = 0xffffffff;

export const TIER_C = [C.t1, C.t1, C.t2, C.t3, C.t4, C.t5, C.t6];

export const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export const bayer = (x, y) => (BAYER[((y & 3) << 2) | (x & 3)] + 0.5) / 16;

export function newFrame(w = W, h = H) {
  return createFrame(w, h);
}

export function blitFrame(frame, out, bg = C.void) {
  return composite(frame, out, bg, 1);
}

// ---------------------------------------------------------------- 基础绘制

export function fillRect(f, x, y, w, h, c) {
  const x0 = Math.max(0, Math.floor(x)), x1 = Math.min(f.w, Math.ceil(x + w));
  const y0 = Math.max(0, Math.floor(y)), y1 = Math.min(f.h, Math.ceil(y + h));
  if (x1 <= x0) return;
  const Cc = f.color;
  for (let py = y0; py < y1; py++) {
    const row = py * f.w;
    Cc.fill(c, row + x0, row + x1);
  }
}

/** 抖动半透明填充（阴影、遮罩、选区）。 */
export function ditherRect(f, x, y, w, h, c, a = 0.5) {
  const x0 = Math.max(0, Math.floor(x)), x1 = Math.min(f.w, Math.ceil(x + w));
  const y0 = Math.max(0, Math.floor(y)), y1 = Math.min(f.h, Math.ceil(y + h));
  const Cc = f.color;
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      if (a >= 1 || a > bayer(px, py)) Cc[py * f.w + px] = c;
    }
  }
}

export function rectLine(f, x, y, w, h, c) {
  fillRect(f, x, y, w, 1, c);
  fillRect(f, x, y + h - 1, w, 1, c);
  fillRect(f, x, y, 1, h, c);
  fillRect(f, x + w - 1, y, 1, h, c);
}

export function pixel(f, x, y, c) {
  x = Math.round(x); y = Math.round(y);
  if (x < 0 || y < 0 || x >= f.w || y >= f.h) return;
  f.color[y * f.w + x] = c;
}

export function pixelA(f, x, y, c, a) {
  x = Math.round(x); y = Math.round(y);
  if (x < 0 || y < 0 || x >= f.w || y >= f.h) return;
  if (a < 1 && a <= bayer(x, y)) return;
  f.color[y * f.w + x] = c;
}

export function line(f, x0, y0, x1, y1, c, a = 1) {
  x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    pixelA(f, x0, y0, c, a);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}

export function circleLine(f, cx, cy, r, c, a = 1, width = 1) {
  const rr = r * r;
  const r0 = Math.max(0, (r - width) * (r - width));
  const x0 = Math.max(0, Math.floor(cx - r - 1)), x1 = Math.min(f.w - 1, Math.ceil(cx + r + 1));
  const y0 = Math.max(0, Math.floor(cy - r - 1)), y1 = Math.min(f.h - 1, Math.ceil(cy + r + 1));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const dx = x + 0.5 - cx, dy = y + 0.5 - cy, d = dx * dx + dy * dy;
    if (d <= rr && d >= r0) pixelA(f, x, y, c, a);
  }
}

export function disc(f, cx, cy, r, c, a = 1) {
  if (r <= 0) return;
  const rr = r * r;
  const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(f.w - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(f.h - 1, Math.ceil(cy + r));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
    if (dx * dx + dy * dy <= rr) pixelA(f, x, y, c, a);
  }
}

/** 扇形（锥形攻击范围/激光预警）。 */
export function wedge(f, cx, cy, r, a0, a1, c, a = 1) {
  const steps = Math.max(8, Math.ceil((Math.abs(a1 - a0) * r) / 2));
  const pts = [[cx, cy]];
  for (let i = 0; i <= steps; i++) {
    const ang = a0 + ((a1 - a0) * i) / steps;
    pts.push([cx + Math.cos(ang) * r, cy + Math.sin(ang) * r]);
  }
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i], q = pts[i + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1])));
    for (let s = 0; s <= n; s++) {
      const t = s / n;
      line(f, cx, cy, p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, c, a);
    }
  }
}

// ---------------------------------------------------------------- 文字

export function text(f, str, x, y, c, o = {}) {
  const p = painterFor(f);
  p.place(0, 0);
  p.text(String(str), x, y, c, o);
}

export function textW(str, font = "mini", scale = 1) {
  return measureText(str, font, scale)[0];
}

let nullFrame = null;
function ensureNull() { if (!nullFrame) nullFrame = createFrame(1, 1); return nullFrame; }
export function measureText(str, font = "mini", scale = 1) {
  ensureNull();
  const p = painterFor(nullFrame);
  return p.measure(String(str), { font, scale });
}

export function textC(f, str, cx, y, c, o = {}) {
  text(f, str, cx, y, c, { align: "center", ...o });
}

// ---------------------------------------------------------------- 精灵

/**
 * 从字符网格编译精灵。pal: { 字符 -> '#hex' | 打包色 }。'.' 与空格透明。
 * 预编译翻转版与 1px 描边，运行时零分配。
 */
export function makeSprite(rows, pal, name = "") {
  const h = rows.length;
  const w = Math.max(...rows.map((r) => r.length));
  const data = new Uint32Array(w * h);
  const mask = new Uint8Array(w * h);
  const cache = {};
  for (let y = 0; y < h; y++) {
    const row = rows[y];
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      if (ch === "." || ch === " ") continue;
      let c = cache[ch];
      if (c === undefined) c = cache[ch] = (typeof pal[ch] === "string" ? hx(pal[ch]) : pal[ch]) || C.ink;
      data[y * w + x] = c;
      mask[y * w + x] = 1;
    }
  }
  const flipData = new Uint32Array(w * h);
  const flipMask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    flipData[y * w + (w - 1 - x)] = data[y * w + x];
    flipMask[y * w + (w - 1 - x)] = mask[y * w + x];
  }
  return {
    name, w, h, data, mask, flipData, flipMask,
    outline: outlineOf(mask, w, h), flipOutline: outlineOf(flipMask, w, h),
    foot: footOf(mask, w, h), selfOutlined: !!(pal.k || pal.__selfOutlined),
  };
}

function footOf(mask, w, h) {
  for (let y = h - 1; y >= 0; y--) {
    for (let x = 0; x < w; x++) if (mask[y * w + x]) return y + 1;
  }
  return h;
}

function outlineOf(mask, w, h) {
  const out = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (mask[y * w + x]) continue;
    if ((x > 0 && mask[y * w + x - 1]) || (x < w - 1 && mask[y * w + x + 1]) ||
        (y > 0 && mask[(y - 1) * w + x]) || (y < h - 1 && mask[(y + 1) * w + x])) out.push(x, y);
  }
  return out;
}

/** 用调色板替换表生成变色精灵（精英/角色换色）。 */
export function recolorSprite(spr, map) {
  const { w, h } = spr;
  const data = new Uint32Array(spr.data);
  const flipData = new Uint32Array(spr.flipData);
  for (let i = 0; i < data.length; i++) {
    if (map[data[i]] !== undefined) { data[i] = map[data[i]]; flipData[w * h - 1 - i] = data[i]; }
  }
  return { ...spr, data, flipData };
}

/** 画精灵，坐标为左上角。o: {flip, flash(0..1), alpha, outline, shadow} */
export function drawSprite(f, spr, x, y, o = {}) {
  if (!spr) return;
  const dx = Math.round(x), dy = Math.round(y);
  if (dx + spr.w < 0 || dy + spr.h < 0 || dx > f.w || dy > f.h) return;
  const w = spr.w, h = spr.h, fw = f.w, fh = f.h, Cc = f.color;
  const flip = !!o.flip;
  const data = flip ? spr.flipData : spr.data;
  const outline = flip ? spr.flipOutline : spr.outline;
  const alpha = o.alpha ?? 1;
  const outlineColor = o.outline === false || (o.outline === undefined && spr.selfOutlined) ? 0 : (o.outline ?? C.ink);
  const flash = o.flash ?? 0;
  const useFlash = flash > 0.34;
  if (outlineColor) {
    for (let i = 0; i < outline.length; i += 2) {
      const px = dx + outline[i], py = dy + outline[i + 1];
      if (px < 0 || py < 0 || px >= fw || py >= fh) continue;
      if (alpha < 1 && alpha <= bayer(px, py)) continue;
      Cc[py * fw + px] = outlineColor;
    }
  }
  for (let sy = 0; sy < h; sy++) {
    const py = dy + sy;
    if (py < 0 || py >= fh) continue;
    const row = py * fw;
    for (let sx = 0; sx < w; sx++) {
      const c = data[sy * w + sx];
      if (!c) continue;
      const px = dx + sx;
      if (px < 0 || px >= fw) continue;
      if (alpha < 1 && alpha <= bayer(px, py)) continue;
      Cc[row + px] = useFlash ? C.white : (flash > 0 ? mix(c, C.white, flash) : c);
    }
  }
}

/** 接触阴影：乘法压暗而不是涂黑，保留地面纹理。 */
export function drawShadow(f, cx, footY, rx, ry, a = 0.5) {
  const cy = footY + ry * 0.3;
  const x0 = Math.max(0, Math.floor(cx - rx)), x1 = Math.min(f.w - 1, Math.ceil(cx + rx));
  const y0 = Math.max(0, Math.floor(footY - ry * 0.9)), y1 = Math.min(f.h - 1, Math.ceil(cy + ry));
  const Cc = f.color;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const nx = (x + 0.5 - cx) / rx, ny = (y + 0.5 - cy) / ry;
      const d = nx * nx + ny * ny;
      if (d > 1) continue;
      const i = y * f.w + x, c = Cc[i];
      if (!c) continue;
      const k = a * (1 - d * 0.7);
      const r = ((c & 255) * (1 - k)) | 0;
      const g = (((c >>> 8) & 255) * (1 - k)) | 0;
      const b = (((c >>> 16) & 255) * (1 - k)) | 0;
      Cc[i] = 0xff000000 | (b << 16) | (g << 8) | r;
    }
  }
}

/** 精灵 → canvas（DOM 图标用），最近邻放大。 */
export function spriteCanvas(spr, scale = 2, bg = null) {
  const doc = globalThis.document;
  const small = doc.createElement("canvas");
  small.width = spr.w; small.height = spr.h;
  const sctx = small.getContext("2d");
  const img = sctx.createImageData(spr.w, spr.h);
  for (let i = 0; i < spr.data.length; i++) {
    const c = spr.data[i];
    if (!c) continue;
    img.data[i * 4] = c & 255;
    img.data[i * 4 + 1] = (c >>> 8) & 255;
    img.data[i * 4 + 2] = (c >>> 16) & 255;
    img.data[i * 4 + 3] = (c >>> 24) & 255;
  }
  sctx.putImageData(img, 0, 0);
  const cv = doc.createElement("canvas");
  cv.width = spr.w * scale; cv.height = spr.h * scale;
  const ctx = cv.getContext("2d");
  ctx.imageSmoothingEnabled = false;
  if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, cv.width, cv.height); }
  ctx.drawImage(small, 0, 0, cv.width, cv.height);
  return cv;
}

// ---------------------------------------------------------------- 光照

export function addLight(f, x, y, r, color, k = 0.4, hole = 0) {
  if (r < 1 || k <= 0.002) return;
  const L = f.light, fw = f.w, fh = f.h;
  const x0 = Math.max(0, Math.floor(x - r)), x1 = Math.min(fw - 1, Math.ceil(x + r));
  const y0 = Math.max(0, Math.floor(y - r)), y1 = Math.min(fh - 1, Math.ceil(y + r));
  const cr = color & 255, cg = (color >>> 8) & 255, cb = (color >>> 16) & 255;
  const inv = 1 / r;
  for (let py = y0; py <= y1; py++) {
    const dy = (py + 0.5 - y) * inv;
    for (let px = x0; px <= x1; px++) {
      const dx = (px + 0.5 - x) * inv, d = dx * dx + dy * dy;
      if (d >= 1) continue;
      const dd = Math.sqrt(d);
      let f0 = 1 - dd;
      if (hole > 0) { const hh = (dd * r) / hole; f0 *= hh >= 1 ? 1 : hh * hh; }
      const kk = f0 * f0 * k;
      const i = py * fw + px, cur = L[i];
      const nr = Math.min(255, (cur & 255) + cr * kk) | 0;
      const ng = Math.min(255, ((cur >>> 8) & 255) + cg * kk) | 0;
      const nb = Math.min(255, ((cur >>> 16) & 255) + cb * kk) | 0;
      L[i] = 0xff000000 | (nb << 16) | (ng << 8) | nr;
    }
  }
}

/**
 * 统一压暗：灯源 + 环境光 + 暗角 + 去色量。按比例混向 tint 而不是涂黑，再叠 4% Bayer 颗粒。
 * 4×4 块采样，360×720 大约 1.6 万块，手机上可以接受。
 */
export function shadeDarkness(f, lights, ambient = 0.2, tint = C.void, vignette = 0.42, extra = 0) {
  const { w, h, color: Cc } = f;
  const BLK = 4;
  const cx0 = w / 2, cy0 = h / 2;
  const tr = tint & 255, tg = (tint >>> 8) & 255, tb = (tint >>> 16) & 255;
  for (let by = 0; by < h; by += BLK) {
    for (let bx = 0; bx < w; bx += BLK) {
      const cx = bx + 2, cy = by + 2;
      let lit = 0;
      for (let li = 0; li < lights.length; li++) {
        const L = lights[li];
        const dx = cx - L.x, dy = cy - L.y, d2 = dx * dx + dy * dy;
        if (d2 >= L.r * L.r) continue;
        const f0 = 1 - Math.sqrt(d2) / L.r;
        lit += f0 * f0 * L.k;
      }
      const vx = (cx - cx0) / cx0, vy = (cy - cy0) / cy0;
      const vig = Math.min(1, Math.max(0, (vx * vx * 0.6 + vy * vy * 0.4 - 0.3) / 0.9)) * vignette;
      const dark = clamp(1 - ambient - lit + vig + extra, 0, 0.95);
      if (dark < 0.004) continue;
      for (let y = 0; y < BLK; y++) {
        const py = by + y;
        if (py >= h) break;
        const row = py * w;
        for (let x = 0; x < BLK; x++) {
          const px = bx + x;
          if (px >= w) break;
          const grain = ((BAYER[((py & 3) << 2) | (px & 3)] + 0.5) / 16 - 0.5) * 0.04;
          const k = Math.min(1, Math.max(0, dark + grain));
          const c = Cc[row + px];
          if (!c) continue;
          const r = c & 255, g = (c >>> 8) & 255, b = (c >>> 16) & 255;
          Cc[row + px] = 0xff000000 |
            (((b + (tb - b) * k) | 0) << 16) |
            (((g + (tg - g) * k) | 0) << 8) |
            ((r + (tr - r) * k) | 0);
        }
      }
    }
  }
}

// ---------------------------------------------------------------- HUD 组件

/** 玻璃面板：双层描边 + 四角刻线，像素 UI 的通用底。 */
export function panel(f, x, y, w, h, o = {}) {
  // fill 自带 alpha（0xAABBGGRR 的高字节），composite 时按 alpha 混到背景上
  const fill = o.fill ?? 0xd0141319;
  const l1 = o.line ?? C.line;
  const l2 = o.line2 ?? 0x55101014;
  fillRect(f, x, y, w, h, fill);
  rectLine(f, x, y, w, h, l1);
  rectLine(f, x + 1, y + 1, w - 2, h - 2, l2);
  const k = 3, c = o.tick ?? C.line;
  fillRect(f, x, y, k, 1, c); fillRect(f, x, y, 1, k, c);
  fillRect(f, x + w - k, y, k, 1, c); fillRect(f, x + w - 1, y, 1, k, c);
  fillRect(f, x, y + h - 1, k, 1, c); fillRect(f, x, y + h - k, 1, k, c);
  fillRect(f, x + w - k, y + h - 1, k, 1, c); fillRect(f, x + w - 1, y + h - k, 1, k, c);
}

/** 进度条：bg → 填充 → 1px 高光 → 描边。frac 自动 clamp。 */
export function bar(f, x, y, w, h, frac, c, o = {}) {
  const f0 = clamp(frac, 0, 1);
  fillRect(f, x, y, w, h, o.bg ?? C.ink);
  const ww = Math.round((w - 2) * f0);
  if (ww > 0) {
    fillRect(f, x + 1, y + 1, ww, h - 2, c);
    if (h >= 5) fillRect(f, x + 1, y + 1, ww, 1, o.hi ?? mix(c, C.white, 0.35));
  }
  if (o.border !== false) rectLine(f, x, y, w, h, o.border ?? C.line);
}

// ---------------------------------------------------------------- 随机

export function hash2(x, y, s = 0) {
  let n = (x | 0) * 374761393 + (y | 0) * 668265263 + (s | 0) * 1442695041;
  n = (n ^ (n >>> 13)) * 1274126177;
  n = n ^ (n >>> 16);
  return (n >>> 0) / 4294967296;
}

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export { clearFrame, composite, hex, mix, clamp };
