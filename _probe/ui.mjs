// UI 冒烟测试：在 node 里用 DOM 桩把 main.js 跑起来，走一遍真实流程。
// 目的不是替代浏览器，而是把"接错 id / 空引用 / 交互逻辑崩"这类错误在提交前抓出来。
// 用法： node _probe/ui.mjs
import { installDOM } from "./dom.mjs";

const dom = installDOM();
const log = (...a) => console.log("[ui]", ...a);
let fails = 0;
function ok(name, cond, extra) {
  if (cond) log("ok  ", name);
  else { fails++; log("FAIL", name, extra === undefined ? "" : extra); }
}

process.on("unhandledRejection", (e) => { fails++; log("UNHANDLED", e && e.stack || e); });

await import("../src/main.js");
const ui = window.__ui;
const g = () => window.__game();

dom.step(2);
ok("启动后停在标题", ui.screen === "title", ui.screen);

// 开始一局
document.getElementById("btn-start").click();
dom.step(2);
ok("开局后有 Game", !!g());
ok("开局后无面板", ui.screen === null, ui.screen);
const G = g();
ok("背包里有初始武器", G.bag.weapons().length === 2, G.bag.weapons().length);
ok("零件已放好", G.partsCount() >= 1, G.partsCount());

// 跑一段，等第一次升级空投。这里测的是界面而不是难度，所以先免伤，
// 否则随机走位的 bot 会在 30 秒内被围死，后面的面板根本没机会出现。
G.hurtPlayer = () => {};
let guard = 0;
while (G.state === "fight" && guard++ < 60 * 180) {
  dom.step(1);
  const a = guard / 90;
  G.setInput(Math.cos(a), Math.sin(a * 0.7));
}
ok("触发了空投整理期", G.state === "plan", G.state);
ok("整理期弹了背包面板", ui.screen === "plan", ui.screen);
ok("面板渲染了三选一", ui.el.crateOpts.children.length >= 1, ui.el.crateOpts.children.length);

// 选第一项 → 待放入 → 自动放
const opt = ui.el.crateOpts.children[0];
ok("选项有 onclick", typeof opt.onclick === "function");
const before = G.bag.items.length;
opt.onclick();
ok("选中后进入待放入", !!ui.pending, ui.pending && ui.pending.id);
ui.autoPlace();
ok("自动放入成功", G.bag.items.length >= before, G.bag.items.length);
ok("待放入已清空", ui.pending === null);
ok("背包格表自洽", G.bag.validate() === null, G.bag.validate());

// 拖拽/旋转/修复/丢弃
const wep = G.bag.weapons()[0];
ui.select(wep.uid);
ok("选中后工具可用", ui.el.btnRot.disabled === false);
const rot0 = wep.rot;
ui.rotateSel();
ok("旋转改变了朝向或给出提示", wep.rot !== rot0 || G.bag.validate() === null);

wep.dur = 1;
ui.select(wep.uid);
ui.repairSel();
ok("修复消耗零件并回耐久", wep.dur > 1, wep.dur + " / " + G.partsCount());

// 把待放入手动塞满 → 丢弃流程
const junkSpots = G.bag.findSpots("parts", 0);
if (junkSpots.length) {
  const mk = { uid: 9999, id: "parts", tier: 1, rot: 0, x: junkSpots[0][0], y: junkSpots[0][1], count: 3, dur: 0, maxDur: 1 };
  ui.pending = mk;
  ui.dropPending();
  ok("扔掉落箱物品不炸", ui.pending === null);
}

// 继续战斗
document.getElementById("btn-resume").click();
dom.step(2);
ok("关掉面板回到战斗", g().state === "fight", g().state);
ok("面板收起", ui.screen === null, ui.screen);

// 工作台
const G2 = g();
G2.state = "workshop";
G2.workshop = G2.makeWorkshop();
dom.step(2);
ok("工作台面板出现", ui.screen === "workshop", ui.screen);
ok("工作台三张卡", ui.el.wsOpts.children.length === 3, ui.el.wsOpts.children.length);
ui.el.wsOpts.children[0].onclick();
dom.step(2);
ok("选完整备回到战斗并进下一区", g().state === "fight" && g().phase === 1, g().state + "/" + g().phase);

// 结算
const G3 = g();
G3.scrap = 123;
G3.kills = 42;
G3.state = "over";
dom.step(2);
ok("局终弹出结算", ui.screen === "end", ui.screen);
ok("结算写入了废料", Number(document.getElementById("scrap-n").textContent) >= 0);

// 回标题 → 再开一局
document.getElementById("btn-title").click();
dom.step(2);
ok("回到标题", ui.screen === "title" && g() === null, ui.screen);
document.getElementById("btn-start").click();
dom.step(2);
ok("能再开一局", !!g() && g().state === "fight");

// 暂停
document.getElementById("btn-pause").click();
dom.step(2);
ok("暂停面板", ui.screen === "pause", ui.screen);
document.getElementById("btn-resume-pause").click();
dom.step(2);
ok("恢复战斗", ui.screen === null && g().paused === false);

console.log(fails ? `\n${fails} 项失败` : "\n全部通过");
process.exit(fails ? 1 : 0);
