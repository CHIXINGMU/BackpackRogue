// 像素美术：角色/敌人用字符网格，Boss 与场景道具在 renderer 里用形状程序化绘制。
// 所有美术共用一套废土调色字母表，改色只改这里。
import { makeSprite, CSS } from "./pixel.js";

// 调色字母表（和 pixel.js 的 CSS 同源）
export const PAL = {
  o: CSS.ink,
  w: CSS.white, e: CSS.text, l: CSS.textDim,
  f: "#c99a72", F: "#e6bb92", n: "#8a6a4e",
  s: CSS.steel, S: CSS.steelHi, h: CSS.steelLo,
  r: CSS.rust, R: CSS.rustHi, q: CSS.rustLo,
  y: CSS.sodium, Y: CSS.sodiumHi, j: CSS.sodiumLo,
  g: CSS.hazard, G: CSS.hazardLo,
  c: CSS.blood, C: CSS.bloodLo,
  p: CSS.heal, P: CSS.healLo,
  b: CSS.elec, B: CSS.xp,
  m: CSS.smoke, M: CSS.gravelHi,
  d: CSS.asphaltLo,
};

// ---------------------------------------------------------------- 玩家（拾荒者 16×16）
const playerRows = [
  "......ffff......",
  ".....fFFFFf.....",
  ".....fkFFkf.....",
  ".....fFFFFf.....",
  "......fnnf......",
  "...ggssssgg.....",
  "..gyySSSSyyg....",
  ".qqyySSSSyyqq...",
  ".qQqyssssyqQq...",
  ".qqqssssssqqq...",
  "....ssssss......",
  "...sss..sss.....",
  "...ggg..ggg.....",
  "...ggg..ggg.....",
  "..ooo....ooo....",
  "..ooo....ooo....",
];

// ---------------------------------------------------------------- 敌人
// 爬虫：低矮快怪，锈壳 + 红眼
const crawlerRows = [
  "..r........r..",
  "...r......r...",
  "....rrrrrr....",
  "...rRRRRRRr...",
  "..rRRcRRcRRr..",
  "...rRRRRRRr...",
  "....rrrrrr....",
  "...r..rr..r...",
  "..r...r...r...",
];

// 投手：防毒面具 + 罐子
const spitterRows = [
  "....mmmm....",
  "...mMMMMm...",
  "...mbbbbm...",
  "...mMMMMm...",
  "....MMMM....",
  "...qMMMMq...",
  "..qqMMMMqq..",
  "..qqMMMMqq..",
  "...qMMMMq...",
  "....MM.MM...",
  "....MM.MM...",
  "...oo...oo..",
];

// 盾兵：宽肩 + 正面盾板
const shieldRows = [
  "...ssssss...",
  "..sSSSSSSs..",
  "..sSkkkkSs..",
  "..sSSSSSSs..",
  "..sSSSSSSs..",
  ".yyssssssyy.",
  "yyySSSSSSyyy",
  "yyySggggSyyy",
  "yyySgGGgSyyy",
  "yyySggggSyyy",
  ".yySSSSSSyy.",
  "...ss..ss...",
  "...ss..ss...",
  "..ooo..ooo..",
];

// 爆虫：圆肚子 + 引信
const bomberRows = [
  ".....Y......",
  "....yY......",
  "...rrrrr....",
  "..rRRRRRr...",
  ".rRRgRRgRRr.",
  ".rRRRRRRRRr.",
  ".rRRRRRRRRr.",
  "..rRRRRRRr..",
  "...rrrrrr...",
  "...r....r...",
  "..oo....oo..",
];

// ---------------------------------------------------------------- 掉落物与环境
const scrapRows = [
  ".ww.",
  "wSSw",
  "wSsw",
  ".ww.",
];

const crateRows = [
  ".qqqqqqqqq.",
  "qQQQQQQQQQq",
  "qQggggggQQq",
  "qQgGGGGgQQq",
  "qQgGGGGgQQq",
  "qQggggggQQq",
  "qQQQQQQQQQq",
  "qQyQQQQQyQq",
  "qQQQQQQQQQq",
  ".qqqqqqqqq.",
];

export const SPR = {
  player: makeSprite(playerRows, PAL, "player"),
  crawler: makeSprite(crawlerRows, PAL, "crawler"),
  spitter: makeSprite(spitterRows, PAL, "spitter"),
  shield: makeSprite(shieldRows, PAL, "shield"),
  bomber: makeSprite(bomberRows, PAL, "bomber"),
  scrap: makeSprite(scrapRows, PAL, "scrap"),
  crate: makeSprite(crateRows, PAL, "crate"),
};

// ---------------------------------------------------------------- 物品图标（10×10）
// 键位：o=墨 S/H=钢色 s=钢暗 r/R=锈 y/Y=钠灯 g=黄 b=电 c=血 p=绿 e=骨白 W=白
const ICON = {
  pipe: [
    "..........",
    "....HH....",
    "...HSSH...",
    "....SS....",
    "....SS....",
    "....SS....",
    "....SS....",
    "...HSSH...",
    "....HH....",
    "..........",
  ],
  nailgun: [
    "..........",
    "..SSSSSS..",
    "..SyyyyS..",
    "..SyyyySSS",
    "..SSSSSS..",
    "...SS.....",
    "...SS.....",
    "..qQQq....",
    "..qqqq....",
    "..........",
  ],
  shotgun: [
    "..........",
    "..HHHHHHH.",
    "..HSSSSSSw",
    "..HHHHHHH.",
    "...qQQq...",
    "...qQQq...",
    "..qQQQQq..",
    "..qQggQq..",
    "...qqqq...",
    "..........",
  ],
  revolver: [
    "..........",
    "...SSSS...",
    "..SyyyySS.",
    "..SyyyySSS",
    "..SSSSSS..",
    "..qQQQQ...",
    "..qQRRQq..",
    "...qqqq...",
    "..........",
    "..........",
  ],
  smg: [
    "..........",
    "..HHHHHHH.",
    "..HSSSSSw.",
    "..HHHHHHH.",
    "..qQQQQ...",
    "...qQQq...",
    "...qQQq...",
    "....qq....",
    "..........",
    "..........",
  ],
  flamer: [
    "..........",
    ".qQQq.....",
    ".qRRq.SSS.",
    ".qRRq.SSS.",
    ".qQQq.SSwS",
    ".qQQq.SSS.",
    ".qqqq.SSS.",
    "......SSS.",
    "..........",
    "..........",
  ],
  tesla: [
    ".....b....",
    "....bSb...",
    "...b.S.b..",
    "....bSb...",
    "...SSSSS..",
    "...SyyyS..",
    "...SSSSS..",
    "..qQQQQQq.",
    "..qqqqqqq.",
    "..........",
  ],
  sawblade: [
    "....SS....",
    "..S.SS.S..",
    "...SSSS...",
    ".SSSyySSS.",
    ".SSyyyySS.",
    ".SSyyyySS.",
    ".SSSyySSS.",
    "...SSSS...",
    "..S.SS.S..",
    "....SS....",
  ],
  launcher: [
    "..........",
    ".HHHHHHHH.",
    ".HSSSSSSS.",
    ".HHHHHqqq.",
    "..qQQQQq..",
    "..qQggQq..",
    "..qQQQQq..",
    "...qqqq...",
    "..........",
    "..........",
  ],
  railgun: [
    "..S....S..",
    "..S....S..",
    "..SSbbSS..",
    ".HHHHHHHH.",
    ".HSSSSSSH.",
    ".HHHHHHHH.",
    "..qQQQQq..",
    "...qqqq...",
    "..........",
    "..........",
  ],
  ammo: [
    "..........",
    "..SSSSSS..",
    "..SyyyyS..",
    "..SyYYyS..",
    "..SyyyyS..",
    "..SSSSSS..",
    "..qQQQQq..",
    "..qqqqqq..",
    "..........",
    "..........",
  ],
  gear: [
    "....SS....",
    "..S.SS.S..",
    "...SSSS...",
    "SS.SyyS.SS",
    ".SSyyyySS.",
    ".SSyyyySS.",
    "SS.SyyS.SS",
    "...SSSS...",
    "..S.SS.S..",
    "....SS....",
  ],
  scope: [
    "..........",
    "...SSSS...",
    "..SyyyyS..",
    ".SyyBByyS.",
    ".SyyBbbyS.",
    ".SyyBByyS.",
    "..SyyyyS..",
    "...SSSS...",
    "....qq....",
    "..........",
  ],
  chip: [
    "..S.S.S...",
    "..SSSSS.S.",
    ".SbBBBBbS.",
    ".SBBbbBBS.",
    ".SBBbbBBS.",
    ".SbBBBBbS.",
    "..SSSSS.S.",
    "..S.S.S...",
    "..........",
    "..........",
  ],
  battery: [
    "..........",
    "....yy....",
    "..SSSSSS..",
    "..SpppPS..",
    "..SpyyPS..",
    "..SpyyPS..",
    "..SpppPS..",
    "..SSSSSS..",
    "...qqqq...",
    "..........",
  ],
  parts: [
    "..........",
    "....SS....",
    "...SHHS...",
    "..S.HH.S..",
    "..S.HH.S..",
    "...SHHS...",
    "..q.qq.q..",
    ".qQqqqqQq.",
    "..q.qq.q..",
    "..........",
  ],
  medkit: [
    "..........",
    "..qQQQQq..",
    "..Qeeeee..",
    "..Qepppe..",
    "..Qepppe..",
    "..Qepppe..",
    "..Qeeeee..",
    "..qQQQQq..",
    "..........",
    "..........",
  ],
  magnet: [
    "..........",
    "..SSSSSS..",
    "..SbbbbS..",
    "..Sb..bS..",
    "..Sb..bS..",
    "..Sb..bS..",
    "..cc..cc..",
    "..c....c..",
    "..........",
    "..........",
  ],
};

const iconCache = new Map();
/** 取物品图标精灵（按 id 缓存）。未知 id 用零件图标兜底。 */
export function itemSprite(id) {
  let s = iconCache.get(id);
  if (s) return s;
  const rows = ICON[id] || ICON.parts;
  s = makeSprite(rows, PAL, "icon:" + id);
  iconCache.set(id, s);
  return s;
}

export const ICON_IDS = Object.keys(ICON);
