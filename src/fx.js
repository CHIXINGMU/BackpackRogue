// pixelfx 特效层：把 vendor/pixelfx 的一次性特效贴进我们的帧缓冲。
// 规则（踩过的坑都在这）：
//  1. 每个特效按 meta.size 建独立帧，画完再按 origin 对齐贴到世界坐标；
//  2. 半透明像素（alpha<96）一律丢弃 —— 很多特效自带低透明底的整块背景，直接贴会出现黑圆盘；
//  3. 大特效要缩（scale<1），否则 288×208 的 slam 比 240 宽的屏幕还大；
//  4. 带 drawBack 的特效必须分两趟画，否则地面那半圈会消失；
//  5. loop 特效永不 done()，本作只允许在用完时显式 stop + 超时回收。
import { createFrame, createFx, clearFrame } from "../vendor/pixelfx/src/core/index.js";

const R = (n) => `../vendor/pixelfx/src/fx/${n}.js`;

// name → 配置：mod 懒加载，scale 屏幕缩放，speed 时间倍率，cap 同时存在上限
const REGISTRY = {
  hit: { path: "impacts/hit-spark", scale: 0.55, speed: 1.15, cap: 14 },
  crit: { path: "impacts/crit-hit", scale: 0.5, speed: 1.1, cap: 4 },
  blunt: { path: "impacts/blunt-hit", scale: 0.5, speed: 1.1, cap: 6 },
  slam: { path: "impacts/ground-slam", scale: 0.55, speed: 1.0, cap: 2 },
  boom: { path: "explosions/plasma-explosion", scale: 0.5, speed: 1.2, cap: 4 },
  blast: { path: "explosions/small-explosion", scale: 0.38, speed: 1.5, cap: 3 },
  poof: { path: "spawn/poof", scale: 0.6, speed: 1.3, cap: 8 },
  coin: { path: "spawn/coin-drop", scale: 0.45, speed: 1.2, cap: 6 },
  pickup: { path: "pickups/collect-burst", scale: 0.5, speed: 1.3, cap: 6 },
  chest: { path: "pickups/chest-open", scale: 0.5, speed: 1.2, cap: 2 },
  portal: { path: "spawn/spawn-portal", scale: 0.6, speed: 1.0, cap: 2 },
  circle: { path: "arcane/magic-circle-cast", scale: 0.45, speed: 1.4, cap: 2 },
  bolt: { path: "lightning/lightning-strike", scale: 0.45, speed: 1.6, cap: 3 },
};

const loaded = {};

export class Fx {
  constructor() {
    this.list = [];
    this.max = 26;
    this.pool = new Map(); // path → 空闲帧数组
  }

  get count() { return this.list.length; }

  /** 触发一个特效。wx/wy 是世界坐标，cam 用来转屏幕（也可在 draw 时传）。 */
  spawn(name, wx, wy, o = {}) {
    const cfg = REGISTRY[name];
    if (!cfg) return null;
    const mod = loaded[name];
    if (!mod) return null; // 还没 preload 完
    if (this.list.length >= this.max) this.list.shift();
    const meta = mod.meta || {};
    const [mw, mh] = meta.size || [64, 64];
    const [ox, oy] = meta.origin || [mw / 2, mh / 2];
    // 同种特效限流，避免一次 AOE 里叠 20 个把画面糊死
    let same = 0;
    for (const it of this.list) if (it.name === name) same++;
    if (same >= cfg.cap) {
      for (const it of this.list) if (it.name === name) { it.fx.stop(); break; }
    }
    const key = name;
    let frame = this.pool.get(key)?.pop();
    if (!frame) frame = createFrame(mw, mh);
    const inst = createFx(mod, {
      x: ox, y: oy,
      seed: (Math.random() * 1e6) | 0,
      flip: !!o.flip,
      angle: o.angle || 0,
      light: o.light ?? 1,
      ...(o.opts || {}),
    });
    const it = {
      name, cfg, fx: inst, frame, hasBack: !!inst.hasBack,
      x: wx, y: wy, ox, oy, mw, mh,
      scale: o.scale ?? cfg.scale,
      speed: o.speed ?? cfg.speed,
      life: 0, max: meta.loop ? 1.2 : (meta.duration || 1) * 2.2,
    };
    this.list.push(it);
    return it;
  }

  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const it = this.list[i];
      it.life += dt;
      it.fx.update(dt * it.speed);
      if (it.fx.done() || it.life > it.max) {
        clearFrame(it.frame);
        let arr = this.pool.get(it.name);
        if (!arr) this.pool.set(it.name, (arr = []));
        if (arr.length < 4) arr.push(it.frame);
        this.list.splice(i, 1);
      }
    }
  }

  /** layer: "back"（实体前）/ "front"（实体后）。cam: {x,y}，用屏幕中心对齐。 */
  draw(frame, layer, cam) {
    const cx = frame.w / 2 - cam.x, cy = frame.h / 2 - cam.y;
    for (const it of this.list) {
      if (layer === "back" && !it.hasBack) continue;
      clearFrame(it.frame);
      it.fx.draw(it.frame, layer);
      blitFx(frame, it.frame, it.x + cx, it.y + cy, it.scale, it.ox, it.oy);
    }
  }

  clear() {
    for (const it of this.list) {
      clearFrame(it.frame);
      let arr = this.pool.get(it.name);
      if (!arr) this.pool.set(it.name, (arr = []));
      if (arr.length < 4) arr.push(it.frame);
    }
    this.list.length = 0;
  }
}

/** 把特效帧按 origin 对齐贴到目标帧上；scale 用最近邻。 */
function blitFx(dst, src, sx, sy, k, ox, oy) {
  const w = Math.round(src.w * k), h = Math.round(src.h * k);
  const x0 = Math.round(sx - ox * k), y0 = Math.round(sy - oy * k);
  const dw = dst.w, dh = dst.h, dc = dst.color, dl = dst.light;
  const inv = 1 / k;
  for (let y = 0; y < h; y++) {
    const yy = y0 + y;
    if (yy < 0 || yy >= dh) continue;
    const srcy = Math.min(src.h - 1, (y * inv) | 0) * src.w;
    const drow = yy * dw;
    for (let x = 0; x < w; x++) {
      const xx = x0 + x;
      if (xx < 0 || xx >= dw) continue;
      const i = srcy + Math.min(src.w - 1, (x * inv) | 0);
      const c = src.color[i];
      const a = c >>> 24;
      const j = drow + xx;
      if (a >= 96) dc[j] = 0xff000000 | (c & 0xffffff);
      const l = src.light[i] & 0xffffff;
      if (l) {
        const cur = dl[j];
        let r = (cur & 255) + (l & 255);
        let g = ((cur >>> 8) & 255) + ((l >>> 8) & 255);
        let b = ((cur >>> 16) & 255) + ((l >>> 16) & 255);
        if (r > 255) r = 255;
        if (g > 255) g = 255;
        if (b > 255) b = 255;
        dl[j] = 0xff000000 | (b << 16) | (g << 8) | r;
      }
    }
  }
}

/** 预加载（浏览器里动态 import，node 探针也能用）。 */
export async function preloadFx() {
  const jobs = Object.entries(REGISTRY).map(async ([name, cfg]) => {
    try {
      loaded[name] = await import(/* @vite-ignore */ "../vendor/pixelfx/src/fx/" + cfg.path + ".js");
    } catch (e) {
      console.warn("fx load failed", name, cfg.path, e.message);
    }
  });
  await Promise.all(jobs);
  return Object.keys(loaded).length;
}

export const FX_NAMES = Object.keys(REGISTRY);
