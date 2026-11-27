// 背包手势测试：在 DOM 桩里真的发 pointerdown/move/up，验证拖拽/交换/旋转/越界。
// 用法： node _probe/gesture.mjs
// 这几个用例存在的原因：曾经拖拽和旋转都只改 it.x/it.y 不更新 bag.grid，
// validate() 永远报 "grid mismatch"，玩家看到的就是"拖不动 / 转了又弹回去"。
import { installDOM } from "./dom.mjs";

const dom = installDOM();
const log = (...a) => console.log("[gesture]", ...a);
let fails = 0;
function ok(name, cond, extra) {
  if (cond) log("ok  ", name);
  else { fails++; log("FAIL", name, extra === undefined ? "" : extra); }
}

process.on("unhandledRejection", (e) => { fails++; log("UNHANDLED", (e && e.stack) || e); });

await import("../src/main.js");
const { makeItem } = await import("../src/backpack.js");
const ui = window.__ui;
const G = () => window.__game();

dom.step(2);
document.getElementById("btn-start").click();
dom.step(2);

// 摆一个干净的局面：清空背包，只放我们指定的东西
function reset(items) {
  const g = G();
  for (const it of [...g.bag.items]) g.bag.remove(it);
  for (const m of items) g.bag.attach(m);
  g.recompute();
  g.state = "plan";
  g.planCrate = { opts: [], taken: -1 };
  ui.renderPlan(g);
  return g;
}

const bagEl = ui.el.bag;
const tile = (it) => [...bagEl.children].find((c) => c.classList.contains("itile") && Number(c.dataset.uid) === it.uid);
// 假布局：bag 在 (20,300)、250×300，5 列 6 行 → 每格 50×50
const CW = 50, CH = 50, BX = 20, BY = 300;
const at = (cx, cy) => [BX + cx * CW, BY + cy * CH];

function down(it, px, py) {
  const el = tile(it);
  bagEl.listeners.pointerdown[0]({ target: el, clientX: px, clientY: py, pointerId: 1, preventDefault() {} });
}
const move = (x, y) => dom.emitWin("pointermove", { clientX: x, clientY: y, pointerId: 1 });
const up = (x, y) => dom.emitWin("pointerup", { clientX: x, clientY: y, pointerId: 1 });

/** 抓住物品中心，拖到某个格子（锚点 = 该格左上角） */
function dragTo(it, cx, cy) {
  const [tx, ty] = at(it.x, it.y);
  const hx = tx + CW / 2, hy = ty + CH / 2;          // 抓在物品中心
  down(it, hx, hy);
  const [gx, gy] = at(cx, cy);
  const nx = gx + CW / 2, ny = gy + CH / 2;          // 松在目标格中心
  move(hx + 6, hy + 4);
  move(nx, ny);
  up(nx, ny);
}

// ---------------------------------------------------------------- 1. 拖动换位
{
  const a = makeItem("parts", { x: 0, y: 0 });
  reset([a]);
  dragTo(a, 2, 3);
  ok("拖动后锚点变了", a.x === 2 && a.y === 3, `x=${a.x} y=${a.y}`);
  ok("拖动后格子表一致", G().bag.validate() === null, G().bag.validate());
}

// ---------------------------------------------------------------- 2. 交换位置
{
  const a = makeItem("parts", { x: 0, y: 0 });
  const b = makeItem("magnet", { x: 1, y: 0 });
  reset([a, b]);
  dragTo(a, 1, 0);
  const swapped = (a.x === 1 && a.y === 0 && b.x === 0 && b.y === 0);
  ok("同形状可以互换", swapped, `a=${a.x},${a.y} b=${b.x},${b.y}`);
  ok("交换后格子表一致", G().bag.validate() === null, G().bag.validate());
}

// ---------------------------------------------------------------- 2b. 形状不同换不了就拒绝
{
  const a = makeItem("parts", { x: 0, y: 0 });       // 1 格
  const b = makeItem("medkit", { x: 1, y: 0 });      // 2 格
  reset([a, b]);
  dragTo(a, 1, 0);
  ok("1 格换 2 格放不下就原地不动", a.x === 0 && a.y === 0, `${a.x},${a.y}`);
  ok("拒绝交换后格子表一致", G().bag.validate() === null, G().bag.validate());
}

// ---------------------------------------------------------------- 3. 非法落点弹回
{
  const wall = makeItem("pipe", { x: 0, y: 0 });      // L3：(0,0)(0,1)(1,1)
  const wall2 = makeItem("pipe", { x: 2, y: 0 });     // L3：(2,0)(2,1)(3,1)
  const bit = makeItem("parts", { x: 4, y: 0 });
  reset([wall, wall2, bit]);
  ok("测试局面本身自洽", G().bag.validate() === null, G().bag.validate());
  ui.toast("");
  // 丢到 wall2 的锚点上：互换会让 wall2 越界（x=4 时 L3 占到第 5 列）→ 必须弹回
  const [tx, ty] = at(bit.x, bit.y);
  down(bit, tx + CW / 2, ty + CH / 2);
  const [gx, gy] = at(2, 0);
  move(gx + CW / 2, gy + CH / 2);
  up(gx + CW / 2, gy + CH / 2);
  ok("占位且换不了时弹回原位", bit.x === 4 && bit.y === 0, `${bit.x},${bit.y}`);
  ok("弹回后格子表一致", G().bag.validate() === null, G().bag.validate());
  ok("弹回给了人话提示", /占着|边界/.test(ui.el.toast.textContent), ui.el.toast.textContent);
}

// ---------------------------------------------------------------- 4. 拖出背包不丢东西
{
  const a = makeItem("parts", { x: 4, y: 5 });
  reset([a]);
  ui.toast("");
  const [tx, ty] = at(a.x, a.y);
  down(a, tx + CW / 2, ty + CH / 2);
  move(tx + CW / 2 + 200, ty + CH / 2);      // 明显拖出包右侧
  up(tx + CW / 2 + 200, ty + CH / 2);
  ok("拖出背包不会丢物品", G().bag.items.length === 1, G().bag.items.length);
  ok("拖出后仍在原位", a.x === 4 && a.y === 5, `${a.x},${a.y}`);
  ok("拖出后提示了怎么丢", /丢弃/.test(ui.el.toast.textContent), ui.el.toast.textContent);
  ok("拖出后格子表一致", G().bag.validate() === null, G().bag.validate());
}

// ---------------------------------------------------------------- 5. 点一下 = 旋转
{
  const p = makeItem("pipe", { x: 0, y: 0 });        // L3
  reset([p]);
  const rot0 = p.rot;
  const tap = () => {
    const [tx, ty] = at(p.x, p.y);
    const el = tile(p);
    bagEl.listeners.pointerdown[0]({ target: el, clientX: tx + CW / 2, clientY: ty + CH / 2, pointerId: 1, preventDefault() {} });
    up(tx + CW / 2, ty + CH / 2);
  };
  tap();
  ok("点一下会旋转", p.rot === (rot0 + 1) % 4, `rot ${rot0} → ${p.rot}`);
  ok("旋转后格子表一致", G().bag.validate() === null, G().bag.validate());
  tap(); tap(); tap();
  ok("转四次回到原朝向（可逆）", p.rot === rot0, `rot ${p.rot}`);
  ok("四次旋转后格子表仍一致", G().bag.validate() === null, G().bag.validate());
}

// ---------------------------------------------------------------- 6. 塞满时也不会坏
{
  const items = [];
  for (let y = 0; y < 6; y++) for (let x = 0; x < 5; x++) items.push(makeItem("parts", { x, y }));
  const g = reset(items);
  ok("塞满 30 格", g.bag.items.length === 30, g.bag.items.length);
  const one = g.bag.items[7];
  dragTo(one, 0, 0);
  ok("满包拖动后仍然自洽", g.bag.validate() === null, g.bag.validate());
}

console.log(fails ? `\n${fails} 项失败` : "\n全部通过");
process.exit(fails ? 1 : 0);
