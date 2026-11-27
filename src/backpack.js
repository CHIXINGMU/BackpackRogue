// 背包：占格、旋转、相邻加成、合成、耐久、载重。
// 纯逻辑，不碰 DOM / 渲染，_probe 里可以直接跑。
import { ITEMS } from "./content.js";

export const BASE_COLS = 5;
export const BASE_ROWS = 6;

let UID = 1;

/** 旋转 90°： (x,y) → (-y,x)，然后平移回第一象限。 */
export function rotCells(cells, rot) {
  let out = cells;
  for (let r = 0; r < (rot & 3); r++) out = out.map(([x, y]) => [-y, x]);
  let mx = Infinity, my = Infinity;
  for (const [x, y] of out) { if (x < mx) mx = x; if (y < my) my = y; }
  return out.map(([x, y]) => [x - mx, y - my]);
}

export function shapeCells(id, rot = 0) {
  const def = ITEMS[id];
  if (!def) return [[0, 0]];
  return rotCells(def.cells, rot);
}

export function cellCount(id) {
  const def = ITEMS[id];
  return def && def.cells ? def.cells.length : 1;
}

export function makeItem(id, opts = {}) {
  const def = ITEMS[id];
  if (!def) throw new Error("unknown item " + id);
  const tier = opts.tier ?? def.tier ?? 1;
  const maxDur = def.dur ? Math.round(def.dur * (1 + 0.15 * (tier - 1))) : 0;
  return {
    uid: UID++,
    id, tier,
    rot: opts.rot ?? 0,
    x: opts.x ?? -1, y: opts.y ?? -1,
    dur: opts.dur ?? maxDur,
    maxDur,
    count: opts.count ?? (id === "parts" ? 1 : 0),
    born: opts.born ?? 0,
  };
}

export function tierMul(tier) {
  return Math.pow(1.7, (tier || 1) - 1);
}

/** 物品在背包中的绝对格坐标。 */
export function cellsOf(item) {
  const def = ITEMS[item.id];
  const base = def && def.cells ? def.cells : [[0, 0]];
  return rotCells(base, item.rot || 0).map(([x, y]) => [item.x + x, item.y + y]);
}

export function boundsOf(id, rot = 0) {
  const cells = rotCells(ITEMS[id].cells, rot);
  let w = 0, h = 0;
  for (const [x, y] of cells) { if (x + 1 > w) w = x + 1; if (y + 1 > h) h = y + 1; }
  return { w, h };
}

export class Bag {
  constructor(cols = BASE_COLS, rows = BASE_ROWS) {
    this.cols = cols;
    this.rows = rows;
    this.items = [];
    this.grid = new Array(cols * rows).fill(null);
  }

  idx(x, y) { return y * this.cols + x; }

  inBounds(x, y) { return x >= 0 && y >= 0 && x < this.cols && y < this.rows; }

  at(x, y) {
    if (!this.inBounds(x, y)) return null;
    return this.grid[this.idx(x, y)];
  }

  /** 能否把 id 以 (x,y) 为左上锚点、rot 朝向放下；ignore 可用于"移动自己"。 */
  canPlace(id, x, y, rot = 0, ignore = null) {
    const cells = rotCells(ITEMS[id].cells, rot);
    for (const [cx, cy] of cells) {
      const gx = x + cx, gy = y + cy;
      if (!this.inBounds(gx, gy)) return false;
      const occ = this.grid[this.idx(gx, gy)];
      if (occ && occ !== ignore) return false;
    }
    return true;
  }

  /** 用矩形包围盒搜索所有可放位置，返回锚点列表（用于自动摆放提示）。 */
  findSpots(id, rot = 0, ignore = null) {
    const out = [];
    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        if (this.canPlace(id, x, y, rot, ignore)) out.push([x, y]);
      }
    }
    return out;
  }

  /** 放进去（不检查，调用方先 canPlace）。 */
  attach(item, x = item.x, y = item.y, rot = item.rot) {
    item.x = x; item.y = y; item.rot = rot;
    for (const [gx, gy] of cellsOf(item)) this.grid[this.idx(gx, gy)] = item;
    if (!this.items.includes(item)) this.items.push(item);
    return item;
  }

  remove(item) {
    for (let i = 0; i < this.grid.length; i++) if (this.grid[i] === item) this.grid[i] = null;
    const k = this.items.indexOf(item);
    if (k >= 0) this.items.splice(k, 1);
    return item;
  }

  /** 移动已有物品；返回是否成功。 */
  move(item, x, y, rot = item.rot) {
    if (!this.canPlace(item.id, x, y, rot, item)) return false;
    for (let i = 0; i < this.grid.length; i++) if (this.grid[i] === item) this.grid[i] = null;
    return this.attach(item, x, y, rot);
  }

  freeCells() {
    let n = 0;
    for (const c of this.grid) if (!c) n++;
    return n;
  }

  usedCells() {
    return this.grid.length - this.freeCells();
  }

  weapons() { return this.items.filter((it) => ITEMS[it.id].kind === "weapon"); }

  modules() { return this.items.filter((it) => ITEMS[it.id].kind === "module"); }

  utils() { return this.items.filter((it) => ITEMS[it.id].kind === "util"); }

  /** 把零件叠起来（叠满 5 就另开一格）。返回是否吞掉了这件物品。 */
  stackParts(item) {
    if (item.id !== "parts") return false;
    for (const other of this.items) {
      if (other === item || other.id !== "parts") continue;
      if (other.count < ITEMS.parts.stack) {
        const room = ITEMS.parts.stack - other.count;
        const move = Math.min(room, item.count);
        other.count += move;
        item.count -= move;
        if (item.count <= 0) { this.remove(item); return true; }
      }
    }
    return false;
  }

  /** 某格 (gx,gy) 是否与 item 正交相邻。 */
  static touches(item, gx, gy) {
    for (const [cx, cy] of cellsOf(item)) {
      if (Math.abs(cx - gx) + Math.abs(cy - gy) === 1) return true;
    }
    return false;
  }

  /**
   * 合成：放下后如果和同 id、同 tier、都未损坏的武器正交相邻，就合成。
   * 表现层只关心返回的 {a,b,tier}，用来放特效。
   */
  tryMerge(item) {
    if (ITEMS[item.id].kind !== "weapon") return null;
    if (item.dur <= 0) return null;
    for (const other of this.items) {
      if (other === item) continue;
      if (other.id !== item.id || other.tier !== item.tier) continue;
      if (other.dur <= 0) continue;
      let touch = false;
      for (const [gx, gy] of cellsOf(other)) {
        for (const [hx, hy] of cellsOf(item)) {
          if (Math.abs(gx - hx) + Math.abs(gy - hy) === 1) { touch = true; break; }
        }
        if (touch) break;
      }
      if (!touch) continue;
      // 保留 item（刚放下的那件），吃掉 other
      const tier = item.tier + 1;
      item.tier = tier;
      item.maxDur = Math.round(ITEMS[item.id].dur * (1 + 0.15 * (tier - 1)));
      item.dur = item.maxDur;
      this.remove(other);
      return { keep: item, eaten: other, tier };
    }
    return null;
  }

  /** 该武器受哪些模块加成（正交相邻）。 */
  bonusesFor(w) {
    const out = { dmg: 0, rate: 0, pierce: 0, crit: 0, range: 0, mods: [] };
    for (const m of this.modules()) {
      const def = ITEMS[m.id];
      if (!def.mod) continue;
      let touch = false;
      for (const [gx, gy] of cellsOf(m)) {
        for (const [hx, hy] of cellsOf(w)) {
          if (Math.abs(gx - hx) + Math.abs(gy - hy) === 1) { touch = true; break; }
        }
        if (touch) break;
      }
      if (!touch) continue;
      out.mods.push(m.id);
      for (const k in def.mod) out[k] = (out[k] || 0) + def.mod[k];
    }
    return out;
  }

  /**
   * 聚合数值。char 提供性格修正（电源、电池加成）。
   * 返回的 weapons 数组直接给 game.js 的射击系统用。
   */
  stats(char = null) {
    let capacity = char ? char.basePower : 6;
    let maxHp = 100;
    let magnet = 40;
    let parts = 0;
    let batteryBonus = char && char.batteryBonus ? char.batteryBonus : 0;
    for (const it of this.items) {
      const def = ITEMS[it.id];
      if (!def.util) continue;
      if (def.util.power) capacity += def.util.power + batteryBonus;
      if (def.util.maxHp) maxHp += def.util.maxHp;
      if (def.util.magnet) magnet += def.util.magnet;
      if (def.id === "parts") parts += it.count;
    }
    let load = 0;
    const weapons = [];
    for (const w of this.weapons()) {
      const def = ITEMS[w.id];
      const cells = cellsOf(w).length;
      load += cells;
      const b = this.bonusesFor(w);
      const dead = w.dur <= 0;
      weapons.push({
        item: w, def: def.w, id: w.id, name: def.name, tier: w.tier, cells,
        dmg: def.w.dmg * tierMul(w.tier) * (1 + b.dmg), 
        rate: def.w.rate * (1 + b.rate),
        range: (def.w.range || 60) * (1 + b.range),
        speed: def.w.speed || 200,
        proj: def.w.proj || 1,
        spread: def.w.spread || 0,
        pierce: (def.w.pierce || 0) + b.pierce,
        crit: 0.05 + b.crit,
        blast: def.w.blast || 0,
        arc: def.w.arc || 1.4,
        chains: def.w.chains || 0,
        falloff: def.w.falloff || 0.7,
        burn: def.w.burn || 0,
        type: def.w.type,
        dead,
        cooldown: 0,
      });
    }
    // 超载：载重超过电源容量，全部武器攻速 ×0.65
    const overload = load > capacity;
    if (overload) for (const w of weapons) w.rate *= 0.65;
    for (const w of weapons) w.dps = w.dead ? 0 : w.dmg * w.rate * (w.proj || 1);
    return { capacity, load, overload, maxHp, magnet, parts, weapons };
  }

  damaged() {
    return this.items.filter((it) => ITEMS[it.id].dur && it.dur <= 0);
  }

  /** 背包校验（测试用）：格子表与 items 必须一致、不能越界。 */
  validate() {
    const seen = new Map();
    for (const it of this.items) {
      for (const [gx, gy] of cellsOf(it)) {
        if (!this.inBounds(gx, gy)) return "out of bounds: " + it.id;
        if (this.grid[this.idx(gx, gy)] !== it) return "grid mismatch: " + it.id;
        if (seen.has(this.idx(gx, gy))) return "overlap: " + it.id;
        seen.set(this.idx(gx, gy), it);
      }
    }
    for (let y = 0; y < this.rows; y++) for (let x = 0; x < this.cols; x++) {
      const g = this.grid[this.idx(x, y)];
      if (g && !seen.has(this.idx(x, y))) return "orphan cell at " + x + "," + y;
    }
    for (const w of this.weapons()) if (w.dur < 0) return "negative dur";
    return null;
  }
}
