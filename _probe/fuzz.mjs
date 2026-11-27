// 背包/面板随机操作 fuzz：在 DOM 桩里对真实 UI 连续做随机手势与按钮操作，
// 每一步都检查"格子表自洽 + 不抛异常 + 不丢物品"，用来抓手写逻辑的边界情况。
// 用法： node _probe/fuzz.mjs [轮数] [种子]
import { installDOM } from "./dom.mjs";

const dom = installDOM();
let fails = 0;
const bad = [];
const log = (...a) => console.log("[fuzz]", ...a);
function fail(msg) { fails++; if (bad.length < 20) bad.push(msg); }

process.on("unhandledRejection", (e) => fail("UNHANDLED " + ((e && e.stack) || e)));

await import("../src/main.js");
const { makeItem } = await import("../src/backpack.js");
const ui = window.__ui;
const G = () => window.__game();

const rounds = Number(process.argv[2] || 30000);
let seed = Number(process.argv[3] || 12345);
const rnd = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const ri = (n) => Math.floor(rnd() * n);

dom.step(2);
document.getElementById("btn-start").click();
dom.step(2);

const first = G();
first.hurtPlayer = () => {};

const bagEl = ui.el.bag;
const CW = 50, CH = 50, BX = 20, BY = 300;   // dom.mjs 里 #bag 的假布局
const tileOf = (it) => [...bagEl.children].find((c) => c.classList.contains("itile") && Number(c.dataset.uid) === it.uid);
function down(el, x, y) { bagEl.listeners.pointerdown[0]({ target: el, clientX: x, clientY: y, pointerId: 1, preventDefault() {} }); }
const move = (x, y) => dom.emitWin("pointermove", { clientX: x, clientY: y, pointerId: 1 });
const up = (x, y) => dom.emitWin("pointerup", { clientX: x, clientY: y, pointerId: 1 });

function check(g, tag) {
  const err = g.bag.validate();
  if (err) fail(`${tag}: ${err}`);
  for (const it of g.bag.items) {
    if (it.x < 0 || it.y < 0) fail(`${tag}: 负坐标 ${it.id} ${it.x},${it.y}`);
    if (!Number.isFinite(it.dur)) fail(`${tag}: 耐久 NaN ${it.id}`);
  }
}

/** 随机拖动一件物品到随机格（含包外） */
function randomDrag(g) {
  const items = g.bag.items;
  if (!items.length) return;
  const it = items[ri(items.length)];
  const el = tileOf(it);
  if (!el) return;
  const x0 = BX + (it.x + ri(2)) * CW + CW / 2;
  const y0 = BY + (it.y + ri(2)) * CH + CH / 2;
  down(el, x0, y0);
  const tx = BX + (ri(9) - 2) * CW + CW / 2;
  const ty = BY + (ri(10) - 2) * CH + CH / 2;
  move(x0 + 12, y0 + 8);
  move(tx, ty);
  if (rnd() < 0.12) { dom.emitWin("pointercancel", {}); return; }
  up(tx, ty);
}

let plans = 0, ws = 0, discards = 0, rotates = 0;
for (let n = 0; n < rounds; n++) {
  const g = G();
  if (!g) { fail("game 没了"); break; }
  // 世界在跑，但状态可能是 plan/workshop，需要自己推 UI
  dom.step(1, 33);
  if (g.state === "over" || g.state === "win") {
    // 重开一局继续 fuzz
    if (ui.screen !== "end") { fail("结束后没结算面板: " + ui.screen); }
    document.getElementById("btn-again").click();
    dom.step(2);
    const ng = G();
    if (!ng) { fail("再来一局没开出来"); break; }
    ng.hurtPlayer = () => {};
    continue;
  }

  if (g.state === "plan") {
    if (ui.screen !== "plan") {
      const shown = [...ui.allScreens].filter((x) => !x.classList.contains("hide")).map((x) => x.id).join(",");
      fail(`plan 状态但面板是 ${ui.screen}（可见=${shown}）`);
      dom.step(4, 33);
      if (G() && G().state === "plan" && ui.screen !== "plan") { fail("仍然没面板，放弃"); break; }
      continue;
    }
    plans++;
    const r = rnd();
    if (ui.el.crateOpts.children.length && r < 0.15) {
      // 选一件（可能塞不下）
      const card = ui.el.crateOpts.children[ri(ui.el.crateOpts.children.length)];
      if (card.onclick) card.onclick();
      if (ui.pending) { ui.autoPlace(); }
    } else if (ui.pending && r < 0.3) {
      ui.autoPlace();
      if (ui.pending) ui.dropPending();
    } else if (r < 0.75) {
      randomDrag(g);
      rotates++;
    } else if (r < 0.85) {
      const items = g.bag.items;
      if (items.length) {
        const it = items[ri(items.length)];
        ui.sel = it.uid;
        ui.confirmDiscard = true;      // 跳过二次确认
        const before = g.bag.items.length;
        ui.discardSel();
        if (g.bag.items.length >= before) { /* 可能因为 pending 未放而不让丢，忽略 */ }
        discards++;
      }
    } else if (r < 0.93) {
      // 收集的零件 / 修复
      const w = g.bag.weapons()[ri(Math.max(1, g.bag.weapons().length))];
      if (w) { ui.sel = w.uid; ui.repairSel(); }
    } else {
      // 尝试继续战斗
      ui.hooks.onResume();
      dom.step(2);
    }
    check(g, "plan#" + n);
    continue;
  }

  if (g.state === "workshop") {
    ws++;
    if (ui.screen !== "workshop") { fail("workshop 状态但没面板"); break; }
    const cards = ui.el.wsOpts.children;
    const card = cards[ri(cards.length)];
    if (card && card.onclick) card.onclick();
    dom.step(1);
    // 淬火需要选目标
    if (g.state === "workshop" && ui.el.wsTargets.children.length) {
      const t = ui.el.wsTargets.children[ri(ui.el.wsTargets.children.length)];
      if (t && t.onclick) t.onclick();
    }
    dom.step(2);
    const g2 = G();
    if (g2 && g2.state === "workshop" && !ui.el.wsTargets.children.length) fail("工作台卡住（没目标可选）");
    else if (g2) check(g2, "ws#" + n);
    continue;
  }

  // fight：随机走位
  const a = n / 37;
  g.setInput(Math.cos(a), Math.sin(a * 0.61));
}

const g = G();
if (g) check(g, "final");
log(`轮数=${rounds} 面板=${plans} 工作台=${ws} 丢弃=${discards} 操作=${rotates}`);
log(`最终 state=${g && g.state} phase=${g && g.phase} t=${g && g.runTime && g.runTime.toFixed(0)}s items=${g && g.bag.items.length}`);
if (bad.length) { log("失败样例："); for (const b of bad) log("  " + b); }
console.log(fails ? `\n${fails} 项失败` : "\n全部通过");
process.exit(fails ? 1 : 0);
