// 内容数据表：物品（占格形状/数值）、敌人、Boss、角色、局外解锁、阶段曲线。
// 纯数据 + 少量纯函数，不碰 DOM，可在 node 里直接 import。

// 形状用 [x,y] 单元格数组表示，rot 0 为原始朝向；backpack.js 负责旋转。
export const SHAPES = {
  I2: [[0, 0], [1, 0]],
  I3: [[0, 0], [1, 0], [2, 0]],
  I4: [[0, 0], [1, 0], [2, 0], [3, 0]],
  L3: [[0, 0], [0, 1], [1, 1]],
  T4: [[0, 0], [1, 0], [2, 0], [1, 1]],
  O2: [[0, 0], [1, 0], [0, 1], [1, 1]],
  S3: [[1, 0], [0, 1], [1, 1]],
  O1: [[0, 0]],
};

/**
 * 物品表。
 * kind: weapon(自动开火) / module(对正交相邻武器加成的模块) / util(功能件)
 * w: 武器参数。type: shot 弹丸 / melee 横扫 / aura 环绕 / chain 连锁 / cone 喷火
 * dmg 基础伤害, rate 每秒发射次数, range 射程, speed 弹速, proj 弹数, spread 散布(弧度),
 * pierce 穿透数, blast 爆炸半径, cells 占格数(=基础功率系数), burn 附带燃烧
 * dur: 满耐久（秒·磨损速率用 dur 吸收）
 */
export const ITEMS = {
  // ---- 武器
  pipe: {
    id: "pipe", name: "铁管", kind: "weapon", tier: 1, shape: "L3", dur: 78,
    desc: "近身横扫，一次扫到好几个。",
    w: { type: "melee", dmg: 13, rate: 1.5, range: 50, arc: 1.7, pierce: 3 },
  },
  nailgun: {
    id: "nailgun", name: "钉枪", kind: "weapon", tier: 1, shape: "I2", dur: 62,
    desc: "射速快，钉子会钉进肉里。",
    w: { type: "shot", dmg: 4, rate: 4.2, range: 148, speed: 300, proj: 1, spread: 0.05, pierce: 0 },
  },
  revolver: {
    id: "revolver", name: "左轮", kind: "weapon", tier: 1, shape: "I2", dur: 66,
    desc: "一发是一发，穿得过两个人。",
    w: { type: "shot", dmg: 17, rate: 0.95, range: 200, speed: 380, proj: 1, spread: 0.01, pierce: 1 },
  },
  shotgun: {
    id: "shotgun", name: "霰弹枪", kind: "weapon", tier: 2, shape: "O2", dur: 56,
    desc: "四颗弹丸，越近越疼。",
    w: { type: "shot", dmg: 6, rate: 0.95, range: 108, speed: 240, proj: 4, spread: 0.42, pierce: 0, life: 0.55 },
  },
  smg: {
    id: "smg", name: "冲锋枪", kind: "weapon", tier: 2, shape: "I3", dur: 50,
    desc: "哒哒哒，耐久掉得也快。",
    w: { type: "shot", dmg: 3.4, rate: 9, range: 132, speed: 320, proj: 1, spread: 0.11, pierce: 0 },
  },
  flamer: {
    id: "flamer", name: "火焰喷射器", kind: "weapon", tier: 2, shape: "I3", dur: 46,
    desc: "近身锥形喷火，会点燃。",
    w: { type: "cone", dmg: 2.2, rate: 11, range: 66, arc: 0.95, burn: 2.5 },
  },
  tesla: {
    id: "tesla", name: "特斯拉线圈", kind: "weapon", tier: 3, shape: "T4", dur: 58,
    desc: "雷电在敌人之间连跳。",
    w: { type: "chain", dmg: 7, rate: 1.25, range: 128, chains: 3, falloff: 0.75 },
  },
  sawblade: {
    id: "sawblade", name: "圆锯", kind: "weapon", tier: 3, shape: "S3", dur: 64,
    desc: "贴着你转，谁过来锯谁。",
    w: { type: "aura", dmg: 3.6, rate: 7, range: 38 },
  },
  launcher: {
    id: "launcher", name: "榴弹发射器", kind: "weapon", tier: 3, shape: "O2", dur: 44,
    desc: "抛射爆炸，范围伤害。",
    w: { type: "shot", dmg: 15, rate: 0.7, range: 176, speed: 200, proj: 1, spread: 0.02, pierce: 0, blast: 36, life: 0.9 },
  },
  railgun: {
    id: "railgun", name: "电磁炮", kind: "weapon", tier: 4, shape: "I4", dur: 50,
    desc: "一条线全部打穿，但要蓄力。",
    w: { type: "beam", dmg: 36, rate: 0.45, range: 250, pierce: 99 },
  },

  // ---- 模块（对正交相邻武器生效）
  ammo: {
    id: "ammo", name: "弹药箱", kind: "module", tier: 1, shape: "O1",
    desc: "相邻武器伤害 +18%。", mod: { dmg: 0.18 },
  },
  gear: {
    id: "gear", name: "齿轮组", kind: "module", tier: 1, shape: "O1",
    desc: "相邻武器攻速 +18%。", mod: { rate: 0.18 },
  },
  scope: {
    id: "scope", name: "瞄具", kind: "module", tier: 2, shape: "O1",
    desc: "相邻武器穿透 +1、射程 +12%。", mod: { pierce: 1, range: 0.12 },
  },
  chip: {
    id: "chip", name: "芯片", kind: "module", tier: 2, shape: "O1",
    desc: "相邻武器暴击 +8%。", mod: { crit: 0.08 },
  },

  // ---- 功能件
  battery: {
    id: "battery", name: "电池", kind: "util", tier: 1, shape: "I2",
    desc: "电源容量 +4。武器超载会降速，电池是解药。",
    util: { power: 5 },
  },
  parts: {
    id: "parts", name: "零件", kind: "util", tier: 1, shape: "O1", stack: 5,
    desc: "修复损坏武器的材料，堆叠 5。",
    util: { repair: 1 },
  },
  medkit: {
    id: "medkit", name: "医疗包", kind: "util", tier: 1, shape: "I2",
    desc: "生命上限 +20。",
    util: { maxHp: 20 },
  },
  magnet: {
    id: "magnet", name: "磁铁", kind: "util", tier: 1, shape: "O1",
    desc: "拾取范围 +45。",
    util: { magnet: 45 },
  },
};

export const ITEM_IDS = Object.keys(ITEMS);

// 把形状名解析成格坐标数组，后面所有逻辑都直接吃 cells
for (const id in ITEMS) {
  const def = ITEMS[id];
  const cells = SHAPES[def.shape];
  if (!cells) throw new Error("item " + id + " has bad shape " + def.shape);
  def.cells = cells;
}

/** 默认解锁（第一局就能拿到的池子）。 */
export const BASE_POOL = [
  "pipe", "nailgun", "revolver", "ammo", "gear", "battery", "parts", "medkit",
];

/** 局外解锁（废料购买）→ 进池 / 加行 / 角色 / 数值。 */
export const UNLOCKS = {
  shotgun: { name: "霰弹枪", cost: 120, kind: "item", desc: "进池：4 格霰弹枪" },
  smg: { name: "冲锋枪", cost: 150, kind: "item", desc: "进池：3 格高射速" },
  scope: { name: "瞄具", cost: 100, kind: "item", desc: "进池：模块 · 穿透" },
  magnet: { name: "磁铁", cost: 90, kind: "item", desc: "进池：功能件 · 拾取范围" },
  flamer: { name: "火焰喷射器", cost: 220, kind: "item", desc: "进池：锥形持续伤害" },
  tesla: { name: "特斯拉线圈", cost: 260, kind: "item", desc: "进池：连锁闪电" },
  launcher: { name: "榴弹发射器", cost: 240, kind: "item", desc: "进池：范围爆炸" },
  chip: { name: "芯片", cost: 160, kind: "item", desc: "进池：模块 · 暴击" },
  sawblade: { name: "圆锯", cost: 300, kind: "item", desc: "进池：贴身环绕" },
  railgun: { name: "电磁炮", cost: 340, kind: "item", desc: "进池：直线穿透" },
  row7: { name: "背包 · 第七行", cost: 380, kind: "row", desc: "背包多一行（+5 格）" },
  char_tinker: { name: "技师", cost: 260, kind: "char", desc: "电源 +3，电池额外 +2" },
  char_miner: { name: "矿工", cost: 320, kind: "char", desc: "零件掉落翻倍，受伤 +10%" },
  start_parts1: { name: "备用零件 I", cost: 60, kind: "stat", desc: "开局多 1 个零件" },
  start_parts2: { name: "备用零件 II", cost: 130, kind: "stat", desc: "开局再多 1 个零件" },
  magnet_up: { name: "拾取线圈", cost: 80, kind: "stat", desc: "拾取范围 +8" },
};

export const CHARS = {
  scavenger: {
    id: "scavenger", name: "拾荒者", tag: "稳",
    desc: "开局 +2 零件<br>修理多回 50%",
    basePower: 10, baseParts: 2, repairBonus: 0.5, partsMul: 1, dmgTaken: 1,
  },
  tinker: {
    id: "tinker", name: "技师", tag: "装备流",
    desc: "电源 +3<br>每块电池再 +2",
    basePower: 13, baseParts: 0, repairBonus: 0, partsMul: 1, dmgTaken: 1, batteryBonus: 2,
  },
  miner: {
    id: "miner", name: "矿工", tag: "零件流",
    desc: "零件掉落 ×2<br>受伤 +10%",
    basePower: 10, baseParts: 1, repairBonus: 0, partsMul: 2, dmgTaken: 1.1,
  },
};

/**
 * 敌人。攻击遵守"六阶段"：发现→逼近→蓄力(windup)→释放→收招→冷却。
 * 蓄力期间必须有可见前摇（红闪/地面圈），否则玩家会觉得被杀得莫名其妙。
 */
export const ENEMIES = {
  crawler: {
    id: "crawler", name: "爬虫", spr: "crawler", r: 7, hp: 15, speed: 66, dmg: 7,
    xp: 3, scrap: 1, touch: { windup: 0.36, cd: 1.0 },
  },
  spitter: {
    id: "spitter", name: "投手", spr: "spitter", r: 7, hp: 22, speed: 42, dmg: 10,
    xp: 4, scrap: 2,
    ranged: { windup: 1.0, cd: 2.6, speed: 165, range: 230, keep: 150, blast: 22 },
  },
  shieldback: {
    id: "shieldback", name: "盾兵", spr: "shield", r: 9, hp: 46, speed: 36, dmg: 13,
    xp: 6, scrap: 3, front: 0.72, touch: { windup: 0.5, cd: 1.3 },
  },
  bomber: {
    id: "bomber", name: "爆虫", spr: "bomber", r: 7, hp: 18, speed: 58, dmg: 26,
    xp: 5, scrap: 2, boom: { windup: 1.15, radius: 42 },
  },
};

/** 精英词缀 */
export const AFFIXES = [
  { id: "swift", name: "迅捷", speed: 1.45, hpMul: 1.6, tint: "#6fd0ff" },
  { id: "armored", name: "护盾", dr: 0.4, hpMul: 2.2, tint: "#b47ce8" },
  { id: "split", name: "分裂", split: 2, hpMul: 1.8, tint: "#7fd08c" },
];

/**
 * Boss：三个阶段各一个。phase 列表给出攻击模板，由 game.js 的 boss AI 解释执行。
 * atk 里的 windup 一律 ≥0.6s，并配地面预警。
 */
export const BOSSES = [
  {
    id: "crusher", name: "绞碎机", hp: 780, r: 24, speed: 30, phase: 1,
    atks: [
      { type: "charge", windup: 0.85, cd: 3.4, speed: 250, dur: 0.55, dmg: 16 },
      { type: "slam", windup: 0.9, cd: 5.0, radius: 66, dmg: 22, shock: 2 },
      { type: "summon", windup: 0.7, cd: 8.0, spawn: "crawler", n: 3 },
    ],
  },
  {
    id: "warden", name: "熔炉守卫", hp: 1250, r: 26, speed: 26, phase: 2,
    atks: [
      { type: "radial", windup: 0.8, cd: 4.2, n: 12, speed: 130, dmg: 12 },
      { type: "firewall", windup: 0.9, cd: 6.5, radius: 74, dmg: 16, waves: 3 },
      { type: "summon", windup: 0.7, cd: 9.0, spawn: "bomber", n: 3 },
    ],
  },
  {
    id: "queen", name: "拾荒女王", hp: 1600, r: 25, speed: 34, phase: 3,
    atks: [
      { type: "laser", windup: 1.0, cd: 5.2, dmg: 20, sweep: 1.6, len: 300 },
      { type: "radial", windup: 0.75, cd: 4.0, n: 16, speed: 150, dmg: 12 },
      { type: "summon", windup: 0.7, cd: 7.5, spawn: "shieldback", n: 2 },
    ],
  },
];

/**
 * 阶段：真实时间推进（整理期间不暂停），因此拖太久会压缩战斗时间。
 * boss 在阶段末强制刷新。
 */
export const PHASES = [
  {
    id: 0, name: "废车场", dur: 165, tint: "#2a2723",
    pool: { crawler: 5, spitter: 2, bomber: 1 },
    hp: 1, dmg: 1, maxAlive: 26, spawnEvery: [1.5, 0.95], eliteAt: 95,
    itemTier: [1, 1, 1, 2],
  },
  {
    id: 1, name: "熔炉区", dur: 165, tint: "#3a2018",
    pool: { crawler: 4, spitter: 3, bomber: 2, shieldback: 2 },
    hp: 1.7, dmg: 1.25, maxAlive: 34, spawnEvery: [1.25, 0.8], eliteAt: 80,
    itemTier: [1, 2, 2, 3],
  },
  {
    id: 2, name: "灰烬荒原", dur: 165, tint: "#241a26",
    pool: { crawler: 4, spitter: 3, bomber: 3, shieldback: 3 },
    hp: 2.6, dmg: 1.5, maxAlive: 40, spawnEvery: [1.05, 0.65], eliteAt: 70,
    itemTier: [2, 2, 3, 3],
  },
];

/** 升级所需经验（每个空投箱）。约 1 箱 / 40 秒。 */
export function xpFor(level) {
  return Math.round(24 + 30 * level);
}

export const TEXT = {
  tips: [
    "武器占格自动开火，模块只对正交相邻的武器生效。",
    "两件同名同阶武器贴在一起会合成，伤害更高。",
    "耐久掉到 0 的武器不开火，用背包里的零件修。",
    "超载会让所有武器降速，电池是解药。",
    "空投箱落地后进入整理期，世界会变慢但不静止。",
  ],
};
