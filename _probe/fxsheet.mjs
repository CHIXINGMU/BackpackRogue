// 特效样张：把候选 pixelfx 特效渲染成一张接触印相表，肉眼确认尺寸/底色/可读性。
// 用法： node _probe/fxsheet.mjs [名字...]
import fs from "node:fs";
import path from "node:path";
import { createFrame, createFx, composite, clearFrame } from "../vendor/pixelfx/src/core/index.js";
import { encodePNG } from "./png.mjs";

const NAMES = process.argv.slice(2).length ? process.argv.slice(2) : [
  "impacts/hit-spark", "impacts/crit-hit", "impacts/blunt-hit", "impacts/ground-slam",
  "impacts/hit-flash", "impacts/parry", "impacts/shield-block",
  "explosions/small-explosion", "explosions/plasma-explosion",
  "spawn/poof", "spawn/coin-drop", "spawn/spawn-portal", "spawn/summon-rise", "spawn/shatter-death",
  "pickups/collect-burst", "pickups/chest-open", "pickups/loot-beam",
  "ui/level-up", "ui/damage-number", "ui/crit-number", "ui/countdown", "ui/combo-counter",
  "arcane/magic-circle-cast", "fire/fire-ring", "lightning/lightning-strike", "holy/heal",
];

const OUT = path.resolve("_probe/shots");
fs.mkdirSync(OUT, { recursive: true });
const BG = 0xff2b2a31; // 和游戏地面同色，方便看底色问题
const GRID = 3, CELL = 150, PAD = 6;
const rows = Math.ceil(NAMES.length / GRID);
const sheet = { w: GRID * CELL, h: rows * CELL, color: new Uint32Array(GRID * CELL * rows * CELL), light: new Uint32Array(GRID * CELL * rows * CELL) };
sheet.color.fill(BG);

const meta_out = [];
for (let i = 0; i < NAMES.length; i++) {
  const name = NAMES[i];
  let mod;
  try {
    mod = await import(`../vendor/pixelfx/src/fx/${name}.js`);
  } catch (e) {
    console.log("SKIP", name, e.message);
    continue;
  }
  const meta = mod.meta || {};
  const [mw, mh] = meta.size || [64, 64];
  const [ox, oy] = meta.origin || [mw / 2, mh / 2];
  const f = createFrame(mw, mh);
  const fx = createFx(mod, { x: ox, y: oy, seed: 7 });
  const T = (meta.duration || 1) * (meta.loop ? 0.4 : 0.35);
  fx.update(T);
  fx.draw(f, "back");
  fx.draw(f, "front");
  // 贴进 contact sheet
  const gx = (i % GRID) * CELL, gy = Math.floor(i / GRID) * CELL;
  for (let y = 0; y < mh; y++) {
    for (let x = 0; x < mw; x++) {
      const si = y * mw + x;
      const c = f.color[si], l = f.light[si] & 0xffffff;
      const a = c >>> 24;
      let px = gx + PAD + x, py = gy + PAD + y;
      if (px >= sheet.w || py >= sheet.h) continue;
      if (a === 0 && !l) continue;
      let r = c & 255, g = (c >>> 8) & 255, b = (c >>> 16) & 255;
      if (a === 0) { r = l & 255; g = (l >>> 8) & 255; b = (l >>> 16) & 255; }
      sheet.color[py * sheet.w + px] = 0xff000000 | (b << 16) | (g << 8) | r;
      if (l) {
        const cur = sheet.color[py * sheet.w + px];
        const rr = Math.min(255, (cur & 255) + (l & 255));
        const gg = Math.min(255, ((cur >>> 8) & 255) + ((l >>> 8) & 255));
        const bb = Math.min(255, ((cur >>> 16) & 255) + ((l >>> 16) & 255));
        sheet.color[py * sheet.w + px] = 0xff000000 | (bb << 16) | (gg << 8) | rr;
      }
    }
  }
  meta_out.push(`${String(i).padStart(2)} ${name}  ${mw}x${mh} origin ${ox},${oy}  dur ${meta.duration} loop ${!!meta.loop} bg ${meta.bg || "-"}`);
}

// 画格子分隔线
for (let gx = 0; gx <= GRID; gx++) for (let y = 0; y < sheet.h; y++) { const x = Math.min(sheet.w - 1, gx * CELL); sheet.color[y * sheet.w + x] = 0xff15151a; }
for (let gy = 0; gy <= rows; gy++) for (let x = 0; x < sheet.w; x++) { const y = Math.min(sheet.h - 1, gy * CELL); sheet.color[y * sheet.w + y * 0 + x] = 0xff15151a; }

const rgba = new Uint8ClampedArray(sheet.w * sheet.h * 4);
for (let i = 0; i < sheet.color.length; i++) {
  rgba[i * 4] = sheet.color[i] & 255;
  rgba[i * 4 + 1] = (sheet.color[i] >>> 8) & 255;
  rgba[i * 4 + 2] = (sheet.color[i] >>> 16) & 255;
  rgba[i * 4 + 3] = 255;
}
const p = path.join(OUT, "fxsheet.png");
fs.writeFileSync(p, encodePNG(sheet.w, sheet.h, rgba));
console.log(meta_out.join("\n"));
console.log("saved", p);
