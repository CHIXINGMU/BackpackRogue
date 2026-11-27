// 通关路径冒烟：无敌 bot 跑满一局，验证三段、三个 Boss、工作台、胜利结算都能到达
import { Game } from "../src/game.js";
import { PHASES, UNLOCKS, ITEMS, BASE_POOL } from "../src/content.js";

const secs = Number(process.argv[2] || 1200);
const seed = Number(process.argv[3] || 3);
const pool = BASE_POOL.concat(Object.entries(UNLOCKS).filter(([, u]) => u.kind === "item").map(([id]) => id));
const g = new Game({ seed, char: "scavenger", rows: 6, pool });
g.recompute();
g.syncHp(true);

// 无敌，但保留受击事件（特效/音效路径仍然会被走到）
let dmg = 0;
const realHurt = g.hurtPlayer.bind(g);
g.hurtPlayer = (n) => { dmg += n; g.player.flash = 0.2; };

const log = [];
let lastPhase = -1, lastState = "";
const dt = 1 / 60;
let t = 0;
let phase = 0;
while (t < secs && g.state !== "win" && g.state !== "over") {
  if (g.state === "plan") {
    // 自动三选一
    const opts = (g.planCrate && g.planCrate.opts) || [];
    let picked = false;
    for (let i = 0; i < opts.length; i++) {
      const o = opts[i];
      if (!g.bag.findSpots(o.id, 0).length) continue;
      const it = g.takeCrateOption(i);
      if (!it) continue;
      const spot = g.bag.findSpots(o.id, it.rot ?? 0)[0];
      g.bag.attach(it, spot[0], spot[1], it.rot ?? 0);
      g.bag.tryMerge(it);
      g.recompute();
      picked = true;
      break;
    }
    if (!picked) {
      // 塞不下就放弃这次三选一（不丢武器，否则 DPS 会一路归零）
    }
    g.closePlan();
    continue;
  }
  if (g.state === "workshop") {
    g.applyWorkshop("temper", (g.bag.weapons()[0] || {}).uid);
    continue;
  }
  const dir = t * 0.7;
  g.setInput(Math.cos(dir), Math.sin(dir * 1.3));
  g.update(dt);
  t += dt;
  if (g.phase !== lastPhase) {
    lastPhase = g.phase;
    log.push(`t=${t.toFixed(0)}s 进入 ${PHASES[Math.min(g.phase, 2)].name}（phase=${g.phase}）`);
  }
  if (g.state !== lastState) {
    lastState = g.state;
    if (g.state === "workshop") log.push(`t=${t.toFixed(0)}s 工作台：${(g.workshop || []).map((o) => o.name).join("/")}`);
  }
}

console.log(log.join("\n"));
console.log("--- 结果 ---");
console.log(JSON.stringify({
  state: g.state, phase: g.phase, t: Math.round(g.runTime), level: g.level,
  kills: g.kills, dmgTaken: Math.round(dmg), items: g.bag.items.length,
  tiers: g.bag.weapons().map((w) => `${ITEMS[w.id].name}×${w.tier}`),
  bossDown: g.phase, errs: g.errs || 0,
}));
let bad = 0;
if (g.state !== "win") { console.log("!! 没打通（可能需要调数值）"); bad++; }
if (g.phase !== 2) { console.log("!! 没走完三段"); bad++; }
console.log(bad ? "有 " + bad + " 项不符合预期" : "ok 通关路径完整");
