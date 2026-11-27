// 量化每个特效的“底色占比”：边框不透明比例越高，说明自带整块背景，不能随便贴。
import { createFrame, createFx } from "../vendor/pixelfx/src/core/index.js";

const NAMES = process.argv.slice(2).length ? process.argv.slice(2) : [
  "impacts/hit-spark", "impacts/crit-hit", "impacts/blunt-hit", "impacts/ground-slam",
  "impacts/hit-flash", "impacts/parry", "impacts/shield-block", "impacts/bullet-impact", "impacts/ricochet",
  "explosions/small-explosion", "explosions/plasma-explosion",
  "spawn/poof", "spawn/coin-drop", "spawn/spawn-portal", "spawn/summon-rise", "spawn/shatter-death", "spawn/soul-rise",
  "pickups/collect-burst", "pickups/chest-open", "pickups/loot-beam", "pickups/xp-orb", "pickups/power-star",
  "ui/level-up", "ui/damage-number", "ui/crit-number", "ui/countdown", "ui/combo-counter", "ui/exclamation",
  "arcane/magic-circle-cast", "fire/fire-ring", "lightning/lightning-strike", "holy/heal", "holy/holy-light",
];

for (const name of NAMES) {
  let mod;
  try { mod = await import(`../vendor/pixelfx/src/fx/${name}.js`); } catch { console.log("skip", name); continue; }
  const meta = mod.meta || {};
  const [w, h] = meta.size || [64, 64];
  const [ox, oy] = meta.origin || [w / 2, h / 2];
  const f = createFrame(w, h);
  const fx = createFx(mod, { x: ox, y: oy, seed: 7 });
  // 取时间轴上 3 个点，看边框最坏情况
  let border = 0, fill = 0, samples = 0;
  for (const k of [0.15, 0.4, 0.7]) {
    f.color.fill(0); f.light.fill(0);
    const inst = createFx(mod, { x: ox, y: oy, seed: 7 });
    inst.update((meta.duration || 1) * k);
    inst.draw(f, "back"); inst.draw(f, "front");
    let b = 0, n = 0, al = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const a = f.color[y * w + x] >>> 24;
      const l = f.light[y * w + x];
      const on = a > 40 || (l & 0xffffff) !== 0;
      if (on) al++;
      const edge = x < 2 || y < 2 || x >= w - 2 || y >= h - 2;
      if (edge) { n++; if (on) b++; }
    }
    border += b / n; fill += al / (w * h); samples++;
  }
  const bf = border / samples, ff = fill / samples;
  const tag = bf > 0.25 ? "BOX! " : bf > 0.06 ? "edge " : "clean";
  console.log(`${tag} border ${(bf * 100).toFixed(0).padStart(3)}% fill ${(ff * 100).toFixed(0).padStart(3)}%  ${name}  ${w}x${h} o=${ox},${oy} dur=${meta.duration}${meta.loop ? " loop" : ""} actor=${meta.actor || 0}`);
}
