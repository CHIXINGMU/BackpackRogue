// 无头模拟：跑通逻辑、检查不变量、量一下节奏（DPS / 时长 / 波次）。
// 用法： node _probe/sim.mjs [秒数] [种子]
import { Game } from "../src/game.js";
import { Bag, makeItem, cellsOf, rotCells } from "../src/backpack.js";
import { ITEMS } from "../src/content.js";

function assert(cond, msg) {
  if (!cond) { console.error("FAIL:", msg); process.exitCode = 1; }
  else console.log("ok  ", msg);
}

// ---------------------------------------------------------------- 背包单测
{
  const bag = new Bag();
  const a = makeItem("pipe"), b = makeItem("pipe");
  assert(bag.canPlace("pipe", 0, 0, 0), "L3 放在左上角");
  bag.attach(a, 0, 0, 0);
  assert(!bag.canPlace("pipe", 0, 0, 0), "重叠的位置不能放");
  assert(bag.canPlace("revolver", 2, 0, 0), "空位能放");
  // 旋转：I3 竖起来是 1×3
  const v = rotCells(ITEMS.smg.cells, 1);
  assert(v.every(([x]) => x === 0) && v.length === 3, "I3 旋转 90° 变成竖条");
  const cells = cellsOf(a);
  assert(cells.length === 3 && cells.every(([x, y]) => x === 0 || y === 1), "L3 格子坐标正确");

  // 合成：同 id 同阶 正交相邻
  bag.remove(a);
  const p1 = makeItem("pipe"), p2 = makeItem("pipe");
  bag.attach(p1, 0, 0, 0);
  bag.attach(p2, 2, 0, 0); // 与 p1 的 (1,1) 正交相邻？
  const adjacent = cellsOf(p1).some(([x1, y1]) => cellsOf(p2).some(([x2, y2]) => Math.abs(x1 - x2) + Math.abs(y1 - y2) === 1));
  if (adjacent) {
    const m = bag.tryMerge(p2);
    assert(m && m.tier === 2 && p2.tier === 2, "同名同阶相邻会合成到 2 阶");
    assert(!bag.items.includes(p1), "被吃掉的那件从背包移除");
  } else {
    // 换一个必然相邻的位置
    bag.remove(p2);
    bag.attach(p2, 1, 1, 0);
    const m = bag.tryMerge(p2);
    assert(m && p2.tier === 2, "紧贴摆放必然合成");
  }
  assert(!bag.validate(), "背包格表与物品一致");
}

// ---------------------------------------------------------------- 无头跑一局
const SECONDS = Number(process.argv[2] || 560);
const SEED = Number(process.argv[3] || 12345);
const g = new Game({ seed: SEED });
const dt = 1 / 60;
let t = 0, errs = 0, plans = 0, work = 0;
let bagFullEvents = 0, repairs = 0, merges = 0;
let samples = [];
let nextSample = 0;
const rnd = (() => { let s = SEED; return () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff); })();
let ang = 0, angT = 0;

while (t < SECONDS && g.state !== "over" && g.state !== "win") {
  try {
    if (g.state === "fight") {
      angT -= dt;
      if (angT <= 0) { ang = rnd() * Math.PI * 2; angT = 1.2 + rnd() * 1.6; }
      g.setInput(Math.cos(ang), Math.sin(ang));
      g.update(dt);
    } else if (g.state === "plan") {
      plans++;
      const it = g.takeCrateOption(0);
      if (it) {
        // 放得下就放，放不下就丢一件最差的再放
        let spot = g.bag.findSpots(it.id, 0)[0];
        if (!spot) {
          const victim = g.bag.items.slice().sort((a, b) => (a.id === "parts" ? -1 : 0) - (b.id === "parts" ? -1 : 0))[0];
          if (victim) { g.bag.remove(victim); spot = g.bag.findSpots(it.id, 0)[0]; }
        }
        if (spot) {
          g.bag.attach(it, spot[0], spot[1]);
          const m = g.bag.tryMerge(it);
          if (m) merges++;
          g.bag.stackParts(it);
          if (!g.bag.validate()) g.recompute();
        } else {
          bagFullEvents++;
        }
      }
      g.closePlan();
    } else if (g.state === "workshop") {
      work++;
      g.applyWorkshop("repair");
    } else {
      break;
    }
  } catch (e) {
    errs++;
    console.error("ERR at t=" + t.toFixed(1) + " state=" + g.state, e && e.stack || e);
    if (errs > 2) break;
  }
  // 顺手中途修一下坏掉的武器，模拟玩家行为
  if (g.state === "fight" && g.bag.damaged().length && g.bag.items.some((i) => i.id === "parts")) {
    repairs++;
    g.repair(g.bag.damaged()[0]);
  }
  t += dt;
  if (t >= nextSample) {
    nextSample += 30;
    const s = g.stats;
    samples.push({
      t: Math.round(t), ph: g.phase + 1, hp: Math.round(g.player.hp), lvl: g.level,
      alive: g.enemies.filter((e) => !e.dead).length, dps: Math.round(s.weapons.reduce((a, w) => a + (w.dps || 0), 0)),
      load: s.load + "/" + s.capacity, items: g.bag.items.length, free: g.bag.freeCells(), scrap: g.scrap, kills: g.kills,
    });
  }
}

console.log("\n--- 采样 ---");
for (const s of samples) console.log(JSON.stringify(s));
const r = g.result();
console.log("\n--- 结果 ---");
console.log(JSON.stringify({ ...r, state: g.state, runTime: +g.runTime.toFixed(1), plans, work, repairs, merges, bagFullEvents, errs }));
assert(errs === 0, "模拟过程中没有异常");
assert(!g.bag.validate(), "跑完后背包仍然自洽");
assert(r.time > 30, "跑够时间");
