// 把 game.js 的事件流翻译成 pixelfx 特效。
// 只处理"看得见"的事件；音频和 DOM 面板各走各的。
// 设计意图：普通命中要轻（不能糊住画面），暴击/击杀/爆炸才放大招，
// 每个特效都对应一次真实的状态变化，不做无意义的装饰。

export function fxEvent(fx, e, g) {
  if (!fx || !e) return;
  switch (e.t) {
    case "hit":
      // 暴击用大爆破；格挡只崩火星
      fx.spawn(e.crit ? "crit" : "hit", e.x, e.y, { flip: (e.x | 0) % 2 === 0 });
      break;
    case "kill":
      fx.spawn("poof", e.x, e.y, { flip: (e.y | 0) % 2 === 0 });
      if (e.elite) fx.spawn("crit", e.x, e.y - 4);
      break;
    case "break":
      fx.spawn("poof", e.x, e.y, { scale: 0.45 });
      break;
    case "boom":
      fx.spawn(e.big ? "boom" : "blast", e.x, e.y);
      break;
    case "slam":
    case "crate-land":
      fx.spawn("slam", e.x, e.y);
      break;
    case "crate-incoming":
      fx.spawn("circle", e.x, e.y, { scale: 0.3 });
      break;
    case "boss":
      fx.spawn("portal", e.x, e.y);
      break;
    case "boss-dead":
      fx.spawn("boom", e.x, e.y, { scale: 1.1 });
      fx.spawn("crit", e.x, e.y - 6);
      break;
    case "summon":
      fx.spawn("circle", e.x, e.y, { scale: 0.3 });
      break;
    case "swing":
      // 近战：在挥击方向的弧心前面一点炸一下
      fx.spawn("blunt", e.x + Math.cos(e.a) * e.r * 0.55, e.y + Math.sin(e.a) * e.r * 0.55);
      break;
    case "chain":
      for (const p of e.pts || []) fx.spawn("bolt", p.x, p.y, { scale: 0.3 });
      break;
    case "shoot":
      if (e.id === "railgun") fx.spawn("bolt", e.x, e.y - 2, { scale: 0.22 });
      break;
    case "pickup":
      if (e.kind === "scrap") fx.spawn("pickup", e.x, e.y, { scale: 0.35 });
      break;
    case "levelup":
      fx.spawn("circle", e.x, e.y + 2, { scale: 0.6 });
      break;
    case "plan-open":
      fx.spawn("chest", e.x, e.y);
      break;
    case "heal":
      fx.spawn("pickup", e.x, e.y, { scale: 0.3 });
      break;
    case "temper":
    case "repair":
    case "repair-all":
      fx.spawn("circle", e.x, e.y, { scale: 0.45 });
      break;
    case "hurt":
      break;
    default:
      break;
  }
}

/** 一次性消费事件队列。 */
export function pumpFx(g, fx) {
  if (!fx || !g.events || !g.events.length) return;
  for (const e of g.events) fxEvent(fx, e, g);
  g.events.length = 0;
}
