// 入口：把模拟、渲染、特效、声音、DOM 界面串起来。
// 游戏本体（game.js）完全不碰 DOM，这里只做三件事：输入、每帧驱动、状态切换。
import { Game } from "./game.js";
import { Renderer } from "./renderer.js";
import { Fx, preloadFx } from "./fx.js";
import { fxEvent } from "./fxmap.js";
import { UI } from "./ui.js";
import { initAudio, resumeAudio, setMuted, isMuted, sfxEvent, tickAudio } from "./audio.js";
import * as Save from "./save.js";
import { W, H, clamp } from "./pixel.js";
import { BASE_POOL, ITEMS, UNLOCKS, CHARS } from "./content.js";

const stage = document.getElementById("stage");
const cv = document.getElementById("cv");
const ctx = cv.getContext("2d");
ctx.imageSmoothingEnabled = false;

// ---------------------------------------------------------------- 尺寸
function resize() {
  const r = stage.getBoundingClientRect();
  const u = (r.width / W) || 1;
  document.documentElement.style.setProperty("--u", u + "px");
}
window.addEventListener("resize", resize);
window.addEventListener("orientationchange", () => setTimeout(resize, 120));
if (window.ResizeObserver) new ResizeObserver(resize).observe(stage);

// ---------------------------------------------------------------- 对象
const renderer = new Renderer(cv);
const fx = new Fx();
let game = null;
let prevState = null;
let fxReady = 0;
let paused = false;

const ui = new UI({
  onStart: (char) => startRun(char),
  onResume: () => {
    if (paused) { paused = false; if (game) game.paused = false; ui.show(null); return; }
    resumeFromPlan();
  },
  onPause: () => doPause(),
  onQuit: () => {
    if (game) { game.state = "over"; }
  },
  onTitle: () => { game = null; pauseTick(); },
  onWorkshop: (key, uid) => {
    if (!game) return;
    game.applyWorkshop(key, uid);
    ui.show(null);
    prevState = game.state;
  },
  isMuted: () => isMuted(),
  setMuted: (m) => { setMuted(m); try { localStorage.setItem("backpackrogue.mute", m ? "1" : "0"); } catch (e) {} },
});

// ---------------------------------------------------------------- 开局
function poolFromSave() {
  const s = Save.load();
  const pool = BASE_POOL.slice();
  for (const id of s.unlocked) {
    const u = UNLOCKS[id];
    if (!u) continue;
    if (u.kind === "item" && ITEMS[id] && !pool.includes(id)) pool.push(id);
  }
  return pool;
}

function startRun(charId) {
  const s = Save.load();
  const unlocked = {};
  for (const id of s.unlocked) unlocked[id] = 1;
  const rows = s.unlocked.includes("row7") ? 7 : 6;
  const startParts = (s.unlocked.includes("start_parts1") ? 1 : 0) + (s.unlocked.includes("start_parts2") ? 1 : 0);
  const magnetUp = s.unlocked.includes("magnet_up") ? 8 : 0;
  game = new Game({
    char: charId || s.char,
    unlocked, pool: poolFromSave(), rows, cols: 5, startParts, magnetUp,
  });
  fx.clear();
  prevState = game.state;
  paused = false;
  ui.setGame(game);
  ui.show(null);
  resize();
}

function resumeFromPlan() {
  if (!game) return;
  if (game.state !== "plan") { ui.show(null); return; }
  if (ui.pending) { ui.toast("先把手里这件放进背包或扔掉"); return; }
  game.closePlan();
  ui.setGame(game);
  ui.show(null);
}

function doPause() {
  if (!game || paused) return;
  if (game.state !== "fight") return;
  paused = true;
  game.paused = true;
  ui.show("pause");
}

function pauseTick() {
  if (ui.screen !== "title") { ui.renderTitle(); ui.show("title"); }
}

// ---------------------------------------------------------------- 结算
function endRun() {
  if (!game) return;
  const res = game.result();
  Save.settle(res);
  const s = Save.load();
  // 没钱时给个"下一步该买什么"的提示，代替空洞的鼓励
  const next = Object.entries(UNLOCKS).find(([id, u]) => !s.unlocked.includes(id) && s.scrap >= u.cost);
  const hints = next ? ["废料够了：去工坊买「" + next[1].name + "」"] : null;
  ui.renderEnd(game, res, hints);
}

// ---------------------------------------------------------------- 事件
function onGameState(st, prev) {
  if (st === "plan") {
    ui.setGame(game);
    ui.renderPlan(game);
  } else if (st === "workshop") {
    ui.renderWorkshop(game);
  } else if (st === "over" || st === "win") {
    endRun();
  } else if (st === "fight") {
    if (prev === "plan" || prev === "workshop") ui.show(null);
  }
}

function handleEvent(e) {
  fxEvent(fx, e, game);
  sfxEvent(e);
  switch (e.t) {
    case "levelup": ui.toast("升级 · 空投要来了", 1.6); break;
    case "break": ui.toast("一件武器哑火了", 1.4); break;
    case "full": ui.toast("背包满了，废料 +6", 1.2); break;
    case "boss": ui.toast((game.boss && game.boss.def ? game.boss.def.name : "Boss") + " 出现", 2); break;
    case "phase-start": ui.toast("进入 " + game.phaseDef.name, 2); break;
    case "salvage": ui.toast("火力断了 · 补给马上到", 2.2); break;
    default: break;
  }
}

// ---------------------------------------------------------------- 输入
const keys = new Set();
const AXIS = {
  ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
  w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0],
  W: [0, -1], S: [0, 1], A: [-1, 0], D: [1, 0],
};
window.addEventListener("keydown", (e) => {
  if (AXIS[e.key]) { keys.add(e.key); e.preventDefault(); }
  if (e.key === "p" || e.key === "P") { if (paused) { paused = false; game.paused = false; ui.show(null); } else doPause(); }
  if (e.key === "Escape" && paused) { paused = false; game.paused = false; ui.show(null); }
});
window.addEventListener("keyup", (e) => { keys.delete(e.key); });

let joy = null;
function stickTo(x, y, kx = 0, ky = 0) {
  const el = document.getElementById("stick");
  const knob = document.getElementById("stick-knob");
  if (kx === 0 && ky === 0) { el.classList.add("hide"); return; }
  el.classList.remove("hide");
  el.style.left = x + "px";
  el.style.top = y + "px";
  knob.style.transform = `translate(${kx * 12}px,${ky * 12}px)`;
}

cv.addEventListener("pointerdown", (e) => {
  initAudio(); resumeAudio();
  if (!game || game.state !== "fight" || paused) return;
  const r = stage.getBoundingClientRect();
  joy = { id: e.pointerId, ox: e.clientX, oy: e.clientY };
  stickTo(e.clientX - r.left, e.clientY - r.top, 0.001, 0.001);
  try { cv.setPointerCapture(e.pointerId); } catch (err) {}
  e.preventDefault();
});
cv.addEventListener("pointermove", (e) => {
  if (!joy || e.pointerId !== joy.id || !game) return;
  const r = stage.getBoundingClientRect();
  let dx = e.clientX - joy.ox, dy = e.clientY - joy.oy;
  const len = Math.hypot(dx, dy) || 1;
  const R = 42;
  const kx = clamp(dx / R, -1, 1), ky = clamp(dy / R, -1, 1);
  stickTo(joy.ox - r.left, joy.oy - r.top, kx, ky);
  game.setInput(dx / len, dy / len);
  e.preventDefault();
});
function endJoy(e) {
  if (!joy || (e && e.pointerId !== joy.id)) return;
  joy = null;
  if (game) game.setInput(0, 0);
  stickTo(0, 0, 0, 0);
}
cv.addEventListener("pointerup", endJoy);
cv.addEventListener("pointercancel", endJoy);
cv.addEventListener("pointerleave", endJoy);

function pollKeys() {
  if (!game) return;
  if (joy) return;
  let x = 0, y = 0;
  for (const k of keys) { const a = AXIS[k]; if (a) { x += a[0]; y += a[1]; } }
  if (x || y) game.setInput(x, y);
  else game.setInput(0, 0);
}

// ---------------------------------------------------------------- 主循环
let last = performance.now();
let acc = 0;
function frame(now) {
  const rdt = Math.min(0.05, (now - last) / 1000);
  last = now;
  tickAudio();
  if (game) {
    pollKeys();
    game.update(rdt);
    for (const e of game.events) handleEvent(e);
    game.events.length = 0;
    if (game.state !== prevState) { const p = prevState; prevState = game.state; onGameState(game.state, p); }
    // 安全网：一帧内 state 可能抖动（关面板的同一帧又有箱子落地），
    // 那样 diff 看不到变化，面板就不会出现 —— 会软锁。以屏幕为准补一次。
    else if (game.state === "plan" && ui.screen !== "plan") { ui.renderPlan(game); }
    else if (game.state === "workshop" && ui.screen !== "workshop") { ui.renderWorkshop(game); }
    fx.update(rdt);
  }
  if (game) renderer.draw(game, fx, rdt);
  ui.update(game, rdt);
  requestAnimationFrame(frame);
}

// 切后台自动暂停，回来别让玩家直接被围死
document.addEventListener("visibilitychange", () => {
  if (document.hidden && game && game.state === "fight" && !paused) doPause();
});

// ---------------------------------------------------------------- 启动
try { setMuted(localStorage.getItem("backpackrogue.mute") === "1"); } catch (e) {}
const btnSound = document.getElementById("btn-sound");
if (btnSound) btnSound.textContent = "音效：" + (isMuted() ? "关" : "开");

resize();
ui.renderTitle();
ui.show("title");

// 开发用：?auto=1 直接开局，&ff=秒 快进，&plan=1 快进到第一次空投面板。
// 只影响 URL 带参的情况，正常玩家永远走标题页。
/** 快进时自动处理空投：拿第一件、塞进背包、塞不下就丢一件最旧的武器。 */
function autoResolvePlan(G) {
  const it = G.takeCrateOption(0);
  if (it) {
    let spot = G.bag.findSpots(it.id, it.rot || 0)[0];
    if (!spot) {
      const junk = G.bag.weapons().slice(0, 1)[0] || G.bag.items[G.bag.items.length - 1];
      if (junk) G.bag.remove(junk);
      spot = G.bag.findSpots(it.id, it.rot || 0)[0];
    }
    if (spot) {
      G.bag.attach(it, spot[0], spot[1], it.rot || 0);
      G.bag.tryMerge(it);
      G.recompute();
    }
  }
  G.closePlan();
}
const params = new URLSearchParams(location.search);
// 开发用：把运行时错误写进标题，便于无头截图时一眼看出脚本崩了
if (params.has("debug")) {
  window.addEventListener("error", (e) => { document.title = "ERR " + (e.message || e.error); });
  window.addEventListener("unhandledrejection", (e) => { document.title = "REJ " + e.reason; });
}
if (params.has("auto")) {
  startRun(params.get("char") || Save.load().char);
  const wantPlan = params.has("plan");
  const ffSec = Number(params.get("ff") || 0);
  if (wantPlan || ffSec > 0) {
    const G = game;
    const dt = 1 / 60;
    let tt = 0;
    while (tt < 220) {
      if (wantPlan && G.state === "plan") break;
      if (!wantPlan && tt >= ffSec) break;
      if (G.state === "plan") { autoResolvePlan(G); tt += 0.5; continue; }
      if (G.state !== "fight") break;
      G.setInput(Math.cos(tt * 0.9), Math.sin(tt * 0.6));
      G.update(dt);
      tt += dt;
    }
    G.events.length = 0;
    G.setInput(0, 0);
  }
  // 开发用：直接跳到工作台 / 结算，方便截图核对面板
  if (params.has("ws")) { game.state = "workshop"; game.workshop = game.makeWorkshop(); }
  if (params.has("phase")) { game.phase = Number(params.get("phase")) | 0; game.phaseT = 0; game.recompute(); }
  if (params.has("boss")) { game.phaseT = game.phaseDef.dur; game.boss = null; game.spawnBoss(); }
  if (params.has("end")) { game.state = "over"; }
}

// 开发用：直接打开玩法说明 / 废料工坊（不需要开局）
if (params.has("help")) { ui.renderTitle(); ui.show("help"); }
if (params.has("unlock")) { ui.renderTitle(); ui.renderUnlocks(); ui.show("unlock"); }

preloadFx().then((n) => { fxReady = n; });
requestAnimationFrame(frame);

// 开发用：把布局尺寸写进标题，配合 chrome --dump-dom 做无头测量
if (params.has("bagdrag")) {
  // 在真实浏览器里跑一遍"拖动物品"的手势，把结果写进标题，供 --dump-dom 读取。
  // DOM 桩测的是逻辑，这里测的是真实 pointer 事件 + 布局几何。
  setTimeout(() => {
    const G = window.__game && window.__game();
    // &scroll=N：把整理面板滚下去，模拟手机上"滚到背包再拖"的情形
    const sc = Number(params.get("scroll") || 0);
    const plan = document.getElementById("scr-plan");
    if (sc && plan) plan.scrollTop = sc;
    const el = document.querySelector("#bag .itile");
    if (!G || !el) { document.title = "BAGDRAG no-scene"; return; }
    const bag = G.bag;
    const it = bag.items.find((i) => i.uid === Number(el.dataset.uid));
    const rect = document.getElementById("bag").getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const cw = rect.width / bag.cols, chh = rect.height / bag.rows;
    const from = `${it.x},${it.y}`;
    const spots = bag.findSpots(it.id, it.rot, it).filter(([x, y]) => x !== it.x || y !== it.y);
    const dst = spots[spots.length - 1];
    if (!dst) { document.title = "BAGDRAG no-spot"; return; }
    const px = rect.left + dst[0] * cw + r.width / 2;
    const py = rect.top + dst[1] * chh + r.height / 2;
    el.dispatchEvent(new PointerEvent("pointerdown", {
      bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, pointerId: 1,
    }));
    window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: px - 9, clientY: py, pointerId: 1 }));
    window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: px, clientY: py, pointerId: 1 }));
    if (params.get("bagdrag") === "hold") {
      // 保持拖动中的状态用于截图（能看到落点预览）
      const t = document.querySelector(".itile.drag");
      const gh = document.querySelector(".tghost");
      const tr = t && t.getBoundingClientRect(), gr = gh && gh.getBoundingClientRect();
      document.title = tr && gr
        ? `BAGDRAG hold d=${Math.round(tr.left - gr.left)},${Math.round(tr.top - gr.top)} sc=${plan ? Math.round(plan.scrollTop) : -1}/${plan ? Math.round(plan.scrollHeight) : -1}x${plan ? Math.round(plan.clientHeight) : -1}`
        : "BAGDRAG hold no-ghost";
      return;
    }
    window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: px, clientY: py, pointerId: 1 }));
    document.title = `BAGDRAG ${from} -> ${it.x},${it.y} want ${dst[0]},${dst[1]} ok=${it.x === dst[0] && it.y === dst[1]} valid=${bag.validate()}`;
  }, 900);
}

if (params.has("diag")) {
  setTimeout(() => {
    const r = stage.getBoundingClientRect();
    const c = cv.getBoundingClientRect();
    document.title = `diag vp=${innerWidth}x${innerHeight} stage=${Math.round(r.width)}x${Math.round(r.height)}@${Math.round(r.left)},${Math.round(r.top)} cv=${Math.round(c.width)}x${Math.round(c.height)} u=${getComputedStyle(document.documentElement).getPropertyValue("--u")} bg=${getComputedStyle(stage).height}`;
    if (params.get("diag") === "3" && window.__game) {
      const g = window.__game();
      document.title = `g3 bullets=${g.bullets.length} ebullets=${g.ebullets.length} drops=${g.drops.map((d) => d.kind).join("/")} enemies=${g.enemies.length} fx=${fx.list.length}`;
    }
    if (params.get("diag") === "2") {
      const fs = (sel) => { const n = document.querySelector(sel); return n ? Math.round(getComputedStyle(n).fontSize.replace("px", "")) : "?"; };
      document.title += ` | 正文${fs(".hook")} 按钮${fs("#btn-resume")} 卡片名${fs(".opt .oname")} 卡片副${fs(".opt .ostat")} 网格${fs(".itile .tl")} 底注${fs(".note")}`;
    }
  }, 500);
}

// 供调试用
window.__game = () => game;
window.__ui = ui;
window.__start = startRun;
