// 单个 pixelfx 特效在若干时间点的样子：node _probe/onefx.mjs impacts/ground-slam 0.05,0.2,0.6
import { writeFile } from "node:fs/promises";
import { createFrame, createFx } from "../vendor/pixelfx/src/core/index.js";
import { encodePNG } from "./png.mjs";

const name = process.argv[2] || "impacts/ground-slam";
const times = (process.argv[3] || "0.1,0.4,1").split(",").map(Number);
const mod = await import(`../vendor/pixelfx/src/fx/${name}.js`);
const meta = mod.meta || {};
const W = meta.size ? meta.size[0] : 160;
const H = meta.size ? meta.size[1] : 120;

const outW = W * times.length;
const out = new Uint8Array(outW * H * 4);
let last = 0;
const frames = [];
for (const tt of times) {
  const fx = createFx(mod, { x: W / 2, y: H / 2, seed: 1234 });
  const f = createFrame(W, H);
  // 按时间推进
  let t = 0;
  while (t < tt) { const d = Math.min(1 / 60, tt - t); fx.update(d); t += d; }
  fx.draw(f, "back");
  fx.draw(f, "front");
  frames.push(f);
}
frames.forEach((f, i) => {
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const idx = y * W + x;
      const c = f.color[idx], l = f.light[idx];
      const ca = (c >>> 24) & 255;
      let r = c & 255, g = (c >>> 8) & 255, b = (c >>> 16) & 255;
      r = Math.min(255, r * ca / 255 + (l & 255));
      g = Math.min(255, g * ca / 255 + ((l >>> 8) & 255));
      b = Math.min(255, b * ca / 255 + ((l >>> 16) & 255));
      const o = ((y * outW) + i * W + x) * 4;
      out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = 255;
    }
  }
});
const path = `_probe/shots/one-${name.replace(/\//g, "-")}.png`;
await writeFile(path, encodePNG(outW, H, out));
console.log(path, `${outW}x${H}`, "meta", JSON.stringify({ size: meta.size, origin: meta.origin, duration: meta.duration }));
