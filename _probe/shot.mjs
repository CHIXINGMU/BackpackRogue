// 截图探针：无头跑一段游戏，把帧缓冲存成 PNG，用来肉眼检查画面。
// 用法： node _probe/shot.mjs [秒数] [种子] [输出目录]
import fs from "node:fs";
import path from "node:path";
import { Game } from "../src/game.js";
import { Renderer } from "../src/renderer.js";
import { Fx, preloadFx } from "../src/fx.js";
import { pumpFx } from "../src/fxmap.js";
import { encodePNG } from "./png.mjs";

const SECONDS = Number(process.argv[2] || 26);
const SEED = Number(process.argv[3] || 7);
const OUT = process.argv[4] || path.resolve("_probe/shots");
fs.mkdirSync(OUT, { recursive: true });

const n = await preloadFx();
console.log("pixelfx loaded:", n);

// 假 canvas：只实现 renderer 用到的两个方法
const fakeCtx = {
  imageSmoothingEnabled: false,
  createImageData(w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; },
  putImageData() {},
};
const canvas = { width: 240, height: 480, getContext: () => fakeCtx };

const g = new Game({ seed: SEED });
const R = new Renderer(canvas);
const fx = new Fx();
const dt = 1 / 60;
let t = 0;
let ang = 0, angT = 0;
let shotAt = [2, 8, 14, 20, 26].map((s) => s);
let shotIdx = 0;
const rnd = (() => { let s = SEED * 7 + 1; return () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff); })();

function save(name) {
  R.draw(g, fx, dt);
  const p = path.join(OUT, name + ".png");
  fs.writeFileSync(p, encodePNG(R.img.width, R.img.height, R.img.data));
  console.log("saved", p, "fx", fx.count);
}

while (t < SECONDS) {
  if (g.state === "fight") {
    angT -= dt;
    if (angT <= 0) { ang = rnd() * Math.PI * 2; angT = 1 + rnd() * 1.4; }
    g.setInput(Math.cos(ang), Math.sin(ang));
    g.update(dt);
  } else if (g.state === "plan") {
    if (shotIdx < shotAt.length && t > shotAt[shotIdx] - 0.05) { save("plan-" + shotIdx); shotIdx++; }
    g.closePlan();
  } else if (g.state === "workshop") {
    g.applyWorkshop("repair");
  } else break;
  pumpFx(g, fx);
  fx.update(dt);
  t += dt;
  if (shotIdx < shotAt.length && t >= shotAt[shotIdx] && g.state === "fight") {
    save("fight-" + shotIdx + "-" + Math.round(t) + "s");
    shotIdx++;
  }
}
console.log("state", g.state, "t", t.toFixed(1), "lvl", g.level, "kills", g.kills);
