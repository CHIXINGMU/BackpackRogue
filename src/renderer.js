// 绘制层：360×720 软帧缓冲 → canvas。所有坐标都是世界坐标，进函数时减相机。
import {
  W, H, TAU, C, CSS, newFrame, blitFrame, fillRect, rectLine, line, circleLine, disc,
  wedge, text, textC, textW, drawSprite, drawShadow, addLight, shadeDarkness, panel, bar,
  hash2, pixelA, ditherRect, TIER_C, clamp, hex, clearFrame,
} from "./pixel.js";
import { SPR } from "./sprites.js";
import { ITEMS, PHASES } from "./content.js";

const SX = (g) => W / 2 - g.cam.x; // 世界→屏幕偏移
const SY = (g) => H / 2 - g.cam.y;

const COL_CACHE = new Map();
function colOf(c) {
  if (typeof c === "number") return c;
  if (COL_CACHE.has(c)) return COL_CACHE.get(c);
  const v = hex(c);
  COL_CACHE.set(c, v);
  return v;
}

const GROUND = [
  { base: C.asphalt, alt: C.asphalt2, lo: C.asphaltLo, hi: C.gravel, accent: C.rustLo, glow: C.sodiumLo },
  { base: C.asphalt2, alt: C.asphaltLo, lo: C.void, hi: C.gravel, accent: C.rust, glow: C.rustHi },
  { base: C.gravelLo, alt: C.asphaltLo, lo: C.void, hi: C.gravel, accent: C.rustLo, glow: C.hazard },
];

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false });
    this.ctx.imageSmoothingEnabled = false;
    this.frame = newFrame(W, H);
    this.img = this.ctx.createImageData(W, H);
    this.shakeA = 0;
    this.shakeT = 0;
    this.flashA = 0;
    this.flashC = 0xffffffff;
    this.scrollX = 0;
    this.scrollY = 0;
    this.t = 0;
    this.hud = { level: 1, phase: 1 };
    this.lights = [];
  }

  shake(a) {
    this.shakeA = Math.max(this.shakeA, a);
    this.shakeT = Math.max(this.shakeT, 0.18);
  }

  flash(c, a) {
    this.flashA = Math.max(this.flashA, a);
    this.flashC = c;
  }

  /** 主绘制。fx 可为 null（无头探针用）。 */
  draw(g, fx, rdt) {
    const f = this.frame;
    // 每帧必须清空 color + light 两个缓冲：light 是加色的，不清会逐帧累积，
    // 玩家灯几秒内就把屏幕中心烧成一个白太阳（真机上更明显）。
    clearFrame(f);
    this.t += rdt;

    // ---- 相机
    const cam = g.cam;
    if (g.state === "plan") {
      // 整理期：镜头往箱子靠一点，让箱子在画面里
      if (g.planCrate) {
        cam.x += (g.planCrate.x - cam.x) * Math.min(1, rdt * 6);
        cam.y += (g.planCrate.y - cam.y) * Math.min(1, rdt * 6);
      }
    }
    let sx = 0, sy = 0;
    if (this.shakeT > 0) {
      this.shakeT -= rdt;
      const k = this.shakeA * (this.shakeT > 0 ? 1 : 0);
      sx = Math.round((Math.sin(this.t * 91) + Math.sin(this.t * 137)) * 0.5 * k);
      sy = Math.round((Math.cos(this.t * 83) + Math.sin(this.t * 121)) * 0.5 * k);
      if (this.shakeT <= 0) this.shakeA = 0;
    }
    // 用偏移包裹一个假 cam，避免每处都加偏移
    const c = { x: cam.x - sx, y: cam.y - sy };
    const OX = W / 2 - c.x, OY = H / 2 - c.y;

    this.lights.length = 0;
    this.drawGround(f, g, OX, OY);

    // ---- 地面层特效（冲击波、延迟砸地警告、激光）
    this.drawGroundFx(f, g, OX, OY);
    if (fx) fx.draw(f, "back", c);

    // ---- 掉落物
    for (const d of g.drops) this.drawDrop(f, d, OX, OY);

    // ---- 空投箱（含下落）
    for (const cr of g.crates) this.drawCrate(f, g, cr, OX, OY);

    // ---- 敌人按 y 排序（画家算法）
    const list = g.enemies.filter((e) => !e.dead);
    list.sort((a, b) => a.y - b.y);
    for (const e of list) {
      if (e.boss) this.drawBoss(f, g, e, OX, OY);
      else this.drawEnemy(f, g, e, OX, OY);
    }

    // ---- 玩家
    this.drawPlayer(f, g, OX, OY);

    // ---- 子弹
    for (const b of g.bullets) this.drawBullet(f, b, OX, OY);
    for (const b of g.ebullets) this.drawEBullet(f, b, OX, OY);

    // ---- 前景特效
    if (fx) fx.draw(f, "front", c);

    // ---- 飘字
    for (const fl of g.floats) this.drawFloat(f, fl, OX, OY);

    // ---- 光照与压暗
    this.drawLights(f, g, OX, OY);

    // ---- HUD（只在战斗画；整理期/工作台由 DOM 面板接管，画布 HUD 只会透出来添乱）
    if (g.state === "fight") this.drawHud(f, g, rdt);

    // ---- 转屏
    if (this.flashA > 0) {
      this.flashA = Math.max(0, this.flashA - rdt * 4);
      const a = this.flashA;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          if ((((x & 1) + (y & 1)) % 2) === 0 && a > 0.35) f.color[y * W + x] = this.flashC;
        }
      }
      if (a > 0.02) ditherRect(f, 0, 0, W, H, this.flashC, Math.min(0.6, a));
    }

    blitFrame(f, this.img.data, C.void);
    this.ctx.putImageData(this.img, 0, 0);
  }

  // ---------------------------------------------------------------- 地面
  drawGround(f, g, OX, OY) {
    const pal = GROUND[Math.min(2, g.phase)] || GROUND[0];
    // 先整屏铺底色，再按 16px 小格叠纹理，避免大块色斑
    fillRect(f, 0, 0, W, H, pal.base);
    const T = 16;
    const x0 = Math.floor((g.cam.x - W / 2) / T) * T - T;
    const y0 = Math.floor((g.cam.y - H / 2) / T) * T - T;
    for (let wy = y0; wy < g.cam.y + H / 2 + T; wy += T) {
      for (let wx = x0; wx < g.cam.x + W / 2 + T; wx += T) {
        const cx0 = wx / T | 0, cy0 = wy / T | 0;
        const h = hash2(cx0, cy0, g.phase * 7 + 1);
        const px = Math.round(wx + OX), py = Math.round(wy + OY);
        // 明暗斑块（抖动，边缘不硬）：对比压低，否则整屏会读成棋盘格
        if (h > 0.74) ditherRect(f, px, py, T, T, pal.alt, (h - 0.74) * 0.9);
        else if (h < 0.2) ditherRect(f, px, py, T, T, pal.lo, (0.2 - h) * 1.1);
        // 碎石点
        const n = h > 0.5 ? 2 : 1;
        for (let i = 0; i < n; i++) {
          const hh = hash2(cx0 * 31 + i, cy0 * 17 + i, 3);
          const gx = px + ((hh * T) | 0), gy = py + ((hash2(i + 9, i * 7 + 3, 5) * T) | 0);
          pixelA(f, gx, gy, hh > 0.5 ? pal.hi : pal.lo, 0.55);
          if (hh > 0.86) pixelA(f, gx + 1, gy, pal.lo, 0.4);
        }
        // 裂缝
        if (h > 0.955) {
          line(f, px + 3, py + 2, px + T - 4, py + T - 5, pal.lo, 0.75);
          line(f, px + T - 4, py + T - 5, px + T - 2, py + 4, pal.lo, 0.4);
        }
        // 阶段特征：熔炉区裂缝渗光、灰烬区灰坑
        if (g.phase === 1 && h > 0.845 && h < 0.862) {
          disc(f, px + T / 2, py + T / 2, 3 + h * 3, pal.accent, 0.5);
          this.lights.push({ x: wx + T / 2 - OX, y: wy + T / 2 - OY, r: 20, c: C.rustHi, k: 0.26 });
        }
        if (g.phase === 2 && h < 0.1) {
          disc(f, px + T / 2, py + T / 2, 4 + h * 20, C.asphaltLo, 0.3);
        }
      }
    }
    // 场景道具（每 168px 一格，确定性）
    const P = 168;
    const px0 = Math.floor((g.cam.x - W / 2 - P) / P) * P;
    const py0 = Math.floor((g.cam.y - H / 2 - P) / P) * P;
    for (let wy = py0; wy < g.cam.y + H / 2 + P; wy += P) {
      for (let wx = px0; wx < g.cam.x + W / 2 + P; wx += P) {
        const h = hash2(wx / P | 0, wy / P | 0, 91 + g.phase);
        if (h > 0.62) continue;
        const ox = wx + (hash2(wx / P | 0, wy / P | 0, 12) * P * 0.7) | 0;
        const oy = wy + (hash2(wx / P | 0, wy / P | 0, 34) * P * 0.7) | 0;
        this.drawProp(f, g, ox, oy, h, OX, OY);
      }
    }
  }

  /** 场景道具：废车 / 油桶 / 料堆 / 熔炉 / 灰塚 */
  drawProp(f, g, wx, wy, h, OX, OY) {
    const x = Math.round(wx + OX), y = Math.round(wy + OY);
    if (x < -60 || x > W + 60 || y < -60 || y > H + 60) return;
    // 阴影
    drawShadow(f, x, y + 2, 14, 5, 0.3);
    if (g.phase === 0) {
      if (h < 0.2) {
        // 废车壳：车身+车顶+两个轮子，读起来要像"翻掉的车"而不是一个方块
        fillRect(f, x - 15, y - 11, 30, 9, C.steel);
        fillRect(f, x - 15, y - 11, 30, 2, C.steelHi);
        fillRect(f, x - 15, y - 3, 30, 2, C.steelLo);
        fillRect(f, x - 8, y - 17, 15, 7, C.steel);
        fillRect(f, x - 6, y - 15, 5, 4, C.asphaltLo);       // 碎掉的车窗
        fillRect(f, x + 1, y - 15, 5, 4, C.asphaltLo);
        disc(f, x - 8, y - 1, 3, C.asphaltLo, 1);             // 轮子
        disc(f, x + 8, y - 1, 3, C.asphaltLo, 1);
        disc(f, x - 8, y - 1, 1, C.steelLo, 1);
        disc(f, x + 8, y - 1, 1, C.steelLo, 1);
        for (let i = 0; i < 4; i++) {
          const hh = hash2(wx | 0, wy | 0, 7 + i);
          pixelA(f, x - 13 + ((hh * 26) | 0), y - 9 + ((hash2(wx | 0, wy | 0, 30 + i) * 7) | 0), C.rustHi, 0.55);
        }
        rectLine(f, x - 16, y - 18, 32, 20, 0x80000000 | C.ink);
      } else if (h < 0.38) {
        // 油桶：圆柱顶面 + 两道箍 + hazard 斜条
        fillRect(f, x - 5, y - 16, 10, 16, C.steel);
        fillRect(f, x - 5, y - 16, 3, 16, C.steelHi);
        fillRect(f, x + 3, y - 16, 2, 16, C.steelLo);
        fillRect(f, x - 5, y - 16, 10, 2, C.steelHi);
        fillRect(f, x - 4, y - 15, 8, 1, C.steelLo);
        fillRect(f, x - 5, y - 12, 10, 2, C.hazardLo);
        fillRect(f, x - 5, y - 6, 10, 2, C.hazardLo);
        pixelA(f, x - 2, y - 9, C.rustHi, 0.7);
        pixelA(f, x + 1, y - 13, C.rustHi, 0.5);
        rectLine(f, x - 6, y - 17, 12, 18, 0x90000000 | C.ink);
      } else {
        // 料堆：几块交叉的铁板 + 一个齿轮
        for (let i = 0; i < 6; i++) {
          const hh = hash2(wx | 0, wy | 0, i);
          const hw = 5 + ((hash2(wx | 0, wy | 0, 20 + i) * 6) | 0);
          fillRect(f, x - 11 + ((hh * 20) | 0), y - 3 - ((hh * 10) | 0), hw, 3, i % 2 ? C.steelLo : C.rustLo);
          fillRect(f, x - 11 + ((hh * 20) | 0), y - 3 - ((hh * 10) | 0), hw, 1, i % 2 ? C.steelHi : C.rustHi);
        }
        disc(f, x + 7, y - 9, 4, C.steelHi, 0.9);
        fillRect(f, x + 6, y - 10, 2, 2, C.ink);
        rectLine(f, x - 12, y - 14, 24, 16, 0x70000000 | C.ink);
      }
    } else if (g.phase === 1) {
      if (h < 0.26) {
        // 熔炉口：会发光
        fillRect(f, x - 12, y - 14, 24, 14, C.steelLo);
        fillRect(f, x - 9, y - 11, 18, 8, C.rustLo);
        fillRect(f, x - 7, y - 10, 14, 5, C.rustHi);
        rectLine(f, x - 13, y - 15, 26, 16, 0x90000000 | C.ink);
        this.lights.push({ x: x + 0, y: y - 8, r: 40, c: C.sodiumHi, k: 0.55 });
      } else if (h < 0.44) {
        // 管道
        fillRect(f, x - 18, y - 8, 36, 7, C.steel);
        fillRect(f, x - 18, y - 8, 36, 2, C.steelHi);
        for (let i = -12; i < 14; i += 8) fillRect(f, x + i, y - 9, 2, 9, C.steelLo);
        rectLine(f, x - 19, y - 9, 38, 9, 0x90000000 | C.ink);
      } else {
        // 铁板堆
        for (let i = 0; i < 3; i++) fillRect(f, x - 12 + i, y - 3 - i * 4, 24 - i * 2, 3, i === 2 ? C.steelHi : C.steel);
        rectLine(f, x - 13, y - 12, 26, 13, 0x80000000 | C.ink);
      }
    } else {
      if (h < 0.3) {
        // 灰塚
        disc(f, x, y - 2, 11, C.gravel, 0.9);
        disc(f, x - 3, y - 4, 7, C.gravelHi, 0.5);
        this.lights.push({ x, y: y - 6, r: 22, c: C.hazardHi || C.hazard, k: 0.22 });
      } else if (h < 0.5) {
        // 焦骨
        for (let i = 0; i < 4; i++) {
          const hh = hash2(wx | 0, wy | 0, 40 + i);
          fillRect(f, x - 8 + ((hh * 16) | 0), y - 8 - ((hh * 10) | 0), 2, 8, C.steelLo);
        }
      } else {
        // 废墟砖
        fillRect(f, x - 10, y - 6, 20, 6, C.asphaltLo);
        fillRect(f, x - 8, y - 9, 9, 3, C.gravelLo);
        rectLine(f, x - 11, y - 10, 22, 11, 0x80000000 | C.ink);
      }
    }
  }

  // ---------------------------------------------------------------- 地面层特效
  drawGroundFx(f, g, OX, OY) {
    // 冲击波
    for (const s of g.shocks) {
      const x = s.x + OX, y = s.y + OY;
      if (s.t < 0) continue;
      const k = clamp(s.t / (s.live || 0.5), 0, 1);
      const col = s.fire ? C.rustHi : C.sodium;
      circleLine(f, x, y, s.r, col, 0.55 * (1 - k));
      circleLine(f, x, y, s.r * 0.82, col, 0.3 * (1 - k));
      if (s.r > 20) wedge(f, x, y, s.r, 0, TAU, col, 0.1 * (1 - k));
    }
    // 延迟砸地/爆炸预警圈
    for (const s of g.pendingSlams || []) {
      const x = s.x + OX, y = s.y + OY;
      const t = 1 - clamp(s.t / (s.dur || 0.75), 0, 1);
      const r = (s.atk.radius || 40);
      circleLine(f, x, y, r, C.blood, 0.8);
      wedge(f, x, y, r * t, 0, TAU, C.blood, 0.28);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + this.t * 2;
        line(f, x + Math.cos(a) * r * 0.82, y + Math.sin(a) * r * 0.82, x + Math.cos(a) * r, y + Math.sin(a) * r, C.blood, 0.7);
      }
    }
    // 激光
    for (const l of g.lasers || []) {
      const x = l.x + OX, y = l.y + OY;
      const ex = x + Math.cos(l.ang) * l.len, ey = y + Math.sin(l.ang) * l.len;
      const warm = l.t < 0.35;
      const a = warm ? 0.35 : 1;
      line(f, x, y, ex, ey, warm ? C.blood : C.spark, a);
      line(f, x, y, ex, ey, 0x40ffffff, a * 0.5);
    }
    // 空投下落目标圈
    for (const cr of g.crates) {
      if (cr.landed) continue;
      const x = cr.x + OX, y = cr.y + OY;
      const k = clamp(cr.t / cr.fall, 0, 1);
      const r = 24 + (1 - k) * 10;
      circleLine(f, x, y, r, C.hazard, 0.5 + 0.4 * Math.sin(this.t * 14));
      wedge(f, x, y, r, 0, TAU, C.hazardLo, 0.14);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * TAU + Math.PI / 4;
        line(f, x + Math.cos(a) * (r - 5), y + Math.sin(a) * (r - 5), x + Math.cos(a) * r, y + Math.sin(a) * r, C.hazard, 0.9);
      }
    }
  }

  // ---------------------------------------------------------------- 实体
  drawPlayer(f, g, OX, OY) {
    const p = g.player;
    const x = Math.round(p.x + OX), y = Math.round(p.y + OY);
    drawShadow(f, x, y + 8, 7, 3, 0.45);
    const bob = p.moving ? Math.round(Math.sin(p.walk * 12) * 1) : 0;
    // 无敌帧闪烁
    if (p.iframe > 0 && ((p.iframe * 22) | 0) % 2 === 0) return;
    drawSprite(f, SPR.player, x - 8, y - 14 + bob, { flip: p.face < 0, flash: p.flash });
    // 朝向的小枪口
    if (p.aim !== undefined) {
      const ax = Math.cos(p.aim), ay = Math.sin(p.aim);
      fillRect(f, Math.round(x + ax * 9) - 1, Math.round(y - 2 + ay * 9), 2, 2, C.steelHi);
    }
    // 受伤闪边
    if (p.flash > 0.3) circleLine(f, x, y - 4, 11, C.white, 0.5);
  }

  drawEnemy(f, g, e, OX, OY) {
    const x = Math.round(e.x + OX), y = Math.round(e.y + OY);
    const spr = SPR[e.def.spr] || SPR.crawler;
    drawShadow(f, x, y + Math.round(e.r * 0.8), Math.round(e.r * 0.9), 3, 0.4);
    let flash = e.flash;
    const wind = e.state === "windup" || e.state === "fuse";
    // 前摇：闪白 + 头顶感叹
    if (wind) {
      const k = clamp(e.t / ((e.def.touch && e.def.touch.windup) || (e.def.ranged && e.def.ranged.windup) || (e.def.boom && e.def.boom.windup) || 0.5), 0, 1);
      flash = Math.max(flash, (1 - k) * 0.6);
      const ex = x, ey = y - spr.h - 4 + Math.sin(e.t * 26) * 1;
      text(f, "!", ex - 1, ey, C.blood, { font: "big", outline: C.ink });
    }
    if (e.affix) {
      // 精英光环
      const col = e.affix.tint ? Number("0x" + e.affix.tint.slice(1)) : C.t5;
      circleLine(f, x, y - spr.h / 2, e.r + 4 + Math.sin(this.t * 5) * 1, col, 0.6);
    }
    drawSprite(f, spr, x - (spr.w >> 1), y - spr.h, { flip: e.x > g.player.x, flash });
    // 血条（只在受伤后显示）
    if (e.hp < e.maxHp - 0.01) {
      const w = Math.max(10, spr.w);
      bar(f, x - (w >> 1), y - spr.h - 4, w, 2, e.hp / e.maxHp, C.blood, { bg: 0x80000000 | C.ink });
    }
    // 爆虫的引信
    if (e.state === "fuse") {
      const r = e.def.boom.radius;
      circleLine(f, x, y, r, C.blood, 0.6 + 0.3 * Math.sin(this.t * 20));
      wedge(f, x, y, r * (1 - e.t / e.def.boom.windup), 0, TAU, C.blood, 0.25);
    }
    // 盾兵正面盾牌
    if (e.def.front) {
      const a = Math.atan2(g.player.y - e.y, g.player.x - e.x);
      const dx = Math.cos(a) * (e.r + 3), dy = Math.sin(a) * (e.r + 3);
      line(f, x + dx - 4, y - 4 + dy - 4, x + dx + 4, y - 4 + dy + 4, C.steelHi, 0.9);
      line(f, x + dx - 4, y - 4 + dy + 4, x + dx + 4, y - 4 + dy - 4, C.steelHi, 0.9);
    }
  }

  /** 三个 Boss 共用一套"机械底盘"，再用各自的标志件区分：履带 / 炉膛 / 爪子。 */
  drawBossRig(f, x, y, R, def, glow) {
    const ax = Math.round(x - R * 1.2);
    const tw = Math.round(R * 2.4);
    // 履带
    fillRect(f, ax, y + Math.round(R * 0.15), tw, Math.round(R * 0.52), C.ink);
    const segs = 7;
    for (let i = 0; i < segs; i++) {
      const sx = Math.round(ax + 3 + i * ((tw - 6) / segs));
      const off = Math.round(Math.sin(this.t * 4 + i) * 1);
      fillRect(f, sx, y + Math.round(R * 0.2) + off, Math.max(2, Math.round((tw - 6) / segs) - 2), Math.round(R * 0.34), i % 2 ? C.steelLo : C.steel);
    }
    // 车体
    fillRect(f, x - Math.round(R * 1.0), y - Math.round(R * 0.95), Math.round(R * 2.0), Math.round(R * 1.15), def.body2 || C.steel);
    fillRect(f, x - Math.round(R * 0.9), y - Math.round(R * 0.9), Math.round(R * 1.8), Math.round(R * 0.3), def.body || C.steelHi);
    rectLine(f, x - Math.round(R * 1.0), y - Math.round(R * 0.95), Math.round(R * 2.0), Math.round(R * 1.15), C.ink);
    // 铆钉
    for (const sx of [-0.72, 0.72]) {
      fillRect(f, Math.round(x + R * sx), y - Math.round(R * 0.55), 2, 2, C.steelHi);
      fillRect(f, Math.round(x + R * sx), y - Math.round(R * 0.15), 2, 2, C.steelHi);
    }
    // 核心
    const cr = Math.round(R * 0.22);
    disc(f, x, y - Math.round(R * 0.42), cr + 3, C.ink, 0.85);
    disc(f, x, y - Math.round(R * 0.42), cr, C.sodium, 0.9);
    disc(f, x, y - Math.round(R * 0.42), Math.max(1, cr - 3 - glow * 0.6), C.sodiumHi, 0.85);
    // 熔炉守卫：核心外面加两根炉栅，读起来才像"炉膛"而不是一颗蛋
    if (def.id === "warden") {
      const gy = y - Math.round(R * 0.42);
      for (const dy of [-Math.round(cr * 0.5), Math.round(cr * 0.5)]) {
        fillRect(f, x - cr - 2, gy + dy, cr * 2 + 4, 1, C.ink);
      }
      for (const dx of [-cr, cr]) fillRect(f, x + dx - 1, gy - cr, 2, cr * 2, C.steelLo);
    }
    return { ax, tw };
  }

  drawBoss(f, g, e, OX, OY) {
    const x = Math.round(e.x + OX), y = Math.round(e.y + OY);
    const def = e.def;
    const R = e.r;
    drawShadow(f, x, y + R * 0.75, R * 1.25, 6, 0.5);
    const glow = 0.55 + 0.45 * Math.sin(this.t * 6);
    const id = def.id;
    // 各自的标志件（先画在后面，再压车体，形成层次）
    if (id === "crusher") {
      // 绞碎机：正面两片锯齿颚
      const jy = y - Math.round(R * 1.15);
      for (const sgn of [-1, 1]) {
        const jx = x + Math.round(sgn * R * 0.62);
        fillRect(f, jx - Math.round(R * 0.42), jy, Math.round(R * 0.84), Math.round(R * 0.42), C.steel);
        for (let i = 0; i < 4; i++) {
          const tx = jx - Math.round(R * 0.36) + i * Math.round(R * 0.24);
          fillRect(f, tx, jy + Math.round(R * 0.42), 2, 3, C.steelHi);
        }
        rectLine(f, jx - Math.round(R * 0.42), jy, Math.round(R * 0.84), Math.round(R * 0.42), C.ink);
      }
      this.drawBossRig(f, x, y, R, def, glow);
      // 红眼
      fillRect(f, x - Math.round(R * 0.42), y - Math.round(R * 0.7), 5, 3, C.blood);
      fillRect(f, x + Math.round(R * 0.22), y - Math.round(R * 0.7), 5, 3, C.blood);
    } else if (id === "warden") {
      // 熔炉守卫：烟囱 + 通风口火光
      const cx = x + Math.round(R * 0.55);
      fillRect(f, cx, y - Math.round(R * 1.5), 6, Math.round(R * 0.7), C.steelLo);
      fillRect(f, cx, y - Math.round(R * 1.5), 6, 2, C.steelHi);
      for (let i = 0; i < 3; i++) {
        const sy = y - Math.round(R * 1.45) - i * 4;
        pixelA(f, cx + 2, sy, C.smoke, 0.5 - i * 0.12);
      }
      this.drawBossRig(f, x, y, R, def, glow);
      // 炉膛：烧红的横缝
      for (let i = 0; i < 3; i++) {
        const vy = y + Math.round(R * 0.18) + i * 4;
        const k = 0.5 + 0.5 * Math.sin(this.t * 5 + i);
        fillRect(f, x - Math.round(R * 0.7), vy, Math.round(R * 1.4), 2, k > 0.5 ? C.sodium : C.rustHi);
      }
    } else {
      // 拾荒女王：两侧爪 + 头顶废铁冠
      for (const sgn of [-1, 1]) {
        const a = sgn * 0.7 + Math.sin(this.t * 3) * 0.12 * sgn;
        for (let i = 0; i < 3; i++) {
          const a2 = a - sgn * i * 0.22;
          const px = x + Math.cos(a2) * (R * 1.05 + i * 3);
          const py = y + Math.sin(a2) * (R * 0.5 + i * 3);
          fillRect(f, Math.round(px), Math.round(py), 3, 3, C.steel);
          pixelA(f, Math.round(px) + 1, Math.round(py) + 3, C.rustHi, 0.8);
        }
      }
      this.drawBossRig(f, x, y, R, def, glow);
      // 冠：三根翘起的废铁
      for (const sgn of [-1, 0, 1]) {
        const cx = x + Math.round(sgn * R * 0.42);
        fillRect(f, cx, y - Math.round(R * 1.32), 2, Math.round(R * 0.34), C.rustHi);
        fillRect(f, cx - (sgn === 0 ? 0 : sgn), y - Math.round(R * 1.36), 4, 2, C.sodiumHi);
      }
      fillRect(f, x - 3, y - Math.round(R * 0.72), 6, 3, C.blood);
    }
    this.lights.push({ x, y: y - R * 0.4, r: R * 1.4, c: C.sodium, k: 0.2 });
    if (e.flash > 0.1) disc(f, x, y - R * 0.4, R, C.white, e.flash * 0.7);
    // 前摇预警
    if (e.state === "windup" && e.telegraph) {
      const tg = e.telegraph;
      const k = clamp(tg.t / tg.dur, 0, 1);
      if (tg.type === "charge") {
        const a = tg.ang;
        for (let i = 0; i < 3; i++) {
          line(f, x + Math.cos(a) * (20 + i * 16), y + Math.sin(a) * (20 + i * 16),
            x + Math.cos(a) * (34 + i * 16), y + Math.sin(a) * (34 + i * 16), C.blood, 0.7 * k + 0.2);
        }
        circleLine(f, x, y, R + 6, C.blood, 0.5 + 0.4 * Math.sin(this.t * 22));
      } else if (tg.type === "slam") {
        const r = tg.atk.radius;
        circleLine(f, x, y, r, C.blood, 0.85);
        wedge(f, x, y, r * k, 0, TAU, C.blood, 0.3);
      } else if (tg.type === "radial" || tg.type === "firewall") {
        const n = tg.type === "radial" ? 12 : 8;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU + this.t * 0.6;
          line(f, x + Math.cos(a) * (R + 2), y + Math.sin(a) * (R + 2), x + Math.cos(a) * (R + 10 + k * 8), y + Math.sin(a) * (R + 10 + k * 8), C.sodium, 0.8);
        }
      } else if (tg.type === "laser") {
        const a = tg.ang;
        line(f, x, y, x + Math.cos(a) * (tg.atk.len), y + Math.sin(a) * (tg.atk.len), C.blood, 0.35 + 0.3 * Math.sin(this.t * 30));
      }
    }
    // 出视野时给一个边缘指示箭头：窄屏里 Boss 很容易跑到屏幕外
    if (x < 8 || x > W - 8 || y < 60 || y > H - 40) {
      const cx = W / 2, cy = H / 2;
      const ang = Math.atan2(y - cy, x - cx);
      const ex = clamp(cx + Math.cos(ang) * (W / 2 - 14), 14, W - 14);
      const ey = clamp(cy + Math.sin(ang) * (H / 2 - 40), 60, H - 40);
      const blink = 0.55 + 0.45 * Math.sin(this.t * 9);
      for (let i = 0; i < 3; i++) {
        const ax = ex - Math.cos(ang) * i * 3, ay = ey - Math.sin(ang) * i * 3;
        disc(f, Math.round(ax), Math.round(ay), 4 - i, C.blood, blink * (1 - i * 0.2));
      }
      line(f, ex, ey, ex + Math.cos(ang) * 10, ey + Math.sin(ang) * 10, C.blood, blink);
      this.lights.push({ x: ex, y: ey, r: 16, c: C.bloodLo, k: 0.35 });
    }

    // 血条（Boss 顶部）
    if (e.maxHp) {
      const w = 220;
      bar(f, W / 2 - w / 2, 44, w, 5, e.hp / e.maxHp, C.blood, { bg: C.void, border: C.ink });
      textC(f, def.name, W / 2, 32, C.t5, { font: "big" });
    }
  }

  drawBullet(f, b, OX, OY) {
    const x = Math.round(b.x + OX), y = Math.round(b.y + OY);
    const t = b.type;
    if (t === "beam") {
      const a = Math.atan2(b.vy, b.vx);
      const len = b.len || 40;
      for (let i = 0; i < 3; i++) {
        const a2 = a + (i - 1) * 0.05;
        line(f, x, y, x - Math.cos(a2) * len, y - Math.sin(a2) * len, i === 1 ? C.white : C.elec, 0.6);
      }
      return;
    }
    if (t === "orb") {
      disc(f, x, y, 3, C.rustHi, 1);
      disc(f, x, y, 1.5, C.sodiumHi, 1);
      return;
    }
    if (t === "nail") {
      const a = Math.atan2(b.vy, b.vx);
      line(f, x, y, x - Math.cos(a) * 5, y - Math.sin(a) * 5, C.steelHi, 0.9);
      return;
    }
    if (t === "grenade") {
      disc(f, x, y, 3, C.hazard, 1);
      pixelA(f, x - 1, y - 4, C.hazardHi || C.hazard, 0.8);
      return;
    }
    if (t === "flame") {
      disc(f, x, y, 2 + (b.fire || 0), b.far ? C.sodiumLo : C.sodiumHi, 0.55);
      return;
    }
    // 默认：小针
    line(f, x, y, x - b.vx * 0.02, y - b.vy * 0.02, C.sodiumHi, 0.9);
  }

  drawEBullet(f, b, OX, OY) {
    const x = Math.round(b.x + OX), y = Math.round(b.y + OY);
    const r = b.r || 3;
    // 敌方弹幕要一眼看出来是"冲我来的"：深色描边 + 血红 + 橙色热芯 + 尾迹。
    // 以前是"白心红圈"，在暗背景上读起来像掉落的零件。
    const a = Math.atan2(b.vy, b.vx);
    line(f, x, y, x - Math.cos(a) * (r + 5), y - Math.sin(a) * (r + 5), C.blood, 0.5);
    disc(f, x, y, r + 1, C.ink, 0.9);
    disc(f, x, y, r, C.blood, 1);
    disc(f, x, y, Math.max(1, r * 0.45), C.hazard, 1);
    this.lights.push({ x, y, r: 14, c: C.bloodLo, k: 0.4 });
  }

  drawDrop(f, d, OX, OY) {
    const x = Math.round(d.x + OX), y = Math.round(d.y + OY);
    const bob = Math.sin((d.t || 0) * 6) * 1.5;
    const yy = Math.round(y + bob);
    if (d.kind === "scrap") {
      // 废料画成暖色金属块：以前是 4×4 精灵 + 白点高光，满地的白点会被误读成子弹
      fillRect(f, x - 2, yy - 1, 5, 3, C.rustLo);
      fillRect(f, x - 2, yy - 1, 5, 1, C.rust);
      fillRect(f, x - 1, yy - 3, 3, 2, C.rustHi);
      pixelA(f, x - 1, yy - 3, C.sodiumHi, Math.sin((d.t || 0) * 7 + d.x * 0.3) > 0.55 ? 0.95 : 0.35);
      pixelA(f, x + 2, yy, C.ink, 0.55);
    } else if (d.kind === "parts") {
      disc(f, x, yy - 2, 3, C.steelHi, 1);
      disc(f, x, yy - 2, 1.2, C.ink, 1);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * TAU + (d.t || 0);
        fillRect(f, Math.round(x + Math.cos(a) * 3) - 1, Math.round(yy - 2 + Math.sin(a) * 3) - 1, 1, 1, C.steelHi);
      }
      this.lights.push({ x, y: yy, r: 12, c: C.steelHi, k: 0.22 });
    } else {
      // 回复药：小十字
      fillRect(f, x - 3, yy - 1, 7, 2, C.heal);
      fillRect(f, x - 1, yy - 3, 2, 7, C.heal);
      pixelA(f, x - 3, yy - 2, C.healLo, 0.6);
      this.lights.push({ x, y: yy, r: 16, c: C.heal, k: 0.3 });
    }
  }

  drawCrate(f, g, cr, OX, OY) {
    const x = Math.round(cr.x + OX);
    if (cr.landed) {
      const y = Math.round(cr.y + OY);
      drawShadow(f, x, y + 3, 13, 4, 0.5);
      const open = cr.t > 0.18;
      // 箱体
      fillRect(f, x - 12, y - 18, 24, 18, C.rust);
      fillRect(f, x - 12, y - 18, 24, 3, C.rustHi);
      fillRect(f, x - 12, y - 8, 24, 2, C.hazard);
      rectLine(f, x - 13, y - 19, 26, 20, 0x90000000 | C.ink);
      // 盖
      if (open) fillRect(f, x - 13, y - 26, 26, 5, C.rustLo);
      else fillRect(f, x - 12, y - 21, 24, 3, C.rustLo);
      // 指示灯
      const blink = ((this.t * 3) % 1) < 0.5;
      pixelA(f, x + 8, y - 14, blink ? C.hazard : C.hazardLo, 1);
      pixelA(f, x - 9, y - 14, C.hazardLo, 1);
      // 未取走时头顶箭头
      if (cr.taken === undefined || cr.taken < 0) {
        const by = y - 34 + Math.sin(this.t * 5) * 2;
        textC(f, "▼", x, by, C.hazard, { font: "mini" });
      }
      this.lights.push({ x, y: y - 10, r: 34, c: C.hazard, k: 0.3 });
    } else {
      // 下落中：影子 + 箱子在空中
      const k = clamp(cr.t / cr.fall, 0, 1);
      const y = Math.round(cr.y + OY);
      const h = 220 * (1 - k * k);
      drawShadow(f, x, y + 2, 8 + k * 5, 3 + k * 2, 0.25 + k * 0.2);
      const cy = Math.round(y - 14 - h);
      fillRect(f, x - 11, cy - 10, 22, 16, C.rustLo);
      fillRect(f, x - 11, cy - 10, 22, 2, C.rustHi);
      rectLine(f, x - 12, cy - 11, 24, 18, 0x90000000 | C.ink);
      // 速度线
      for (let i = 0; i < 3; i++) {
        const lx = x - 7 + i * 7;
        line(f, lx, cy - 12, lx, cy - 18 - (i % 2) * 4, C.hazardLo, 0.5);
      }
    }
  }

  drawFloat(f, fl, OX, OY) {
    const x = Math.round(fl.x + OX), y = Math.round(fl.y + OY);
    const a = clamp(fl.live / (fl.life || 1), 0, 1);
    if (a <= 0.05) return;
    const col = fl.col ? colOf(fl.col) : C.text;
    const o = { font: fl.crit ? "big" : "mini", outline: C.ink, align: "center" };
    const w = textW(fl.text, o.font);
    // 用抖动模拟淡出
    if (a < 0.7 && ((x + y) & 1)) return;
    text(f, fl.text, x - (w >> 1), y, col, o);
  }

  // ---------------------------------------------------------------- 光照
  drawLights(f, g, OX, OY) {
    // 玩家自带一圈微光：只照亮脚下一小片，别把整块沥青染成沙地。
    // 注意这是每帧一次，light 缓冲不能跨帧残留（否则会烧成白太阳）。
    this.lights.push({ x: W / 2, y: H / 2, r: 122, c: C.sodiumLo, k: 0.22 });
    for (const L of this.lights) addLight(f, L.x, L.y, L.r, L.c, L.k);
    const amb = [0.9, 0.86, 0.88][Math.min(2, g.phase)];
    const tint = [C.void, C.rustLo, C.night][Math.min(2, g.phase)];
    shadeDarkness(f, this.lights, amb, tint, 0.34);
  }

  // ---------------------------------------------------------------- HUD
  // 注意：canvas 里只画 ASCII（pixelfx 只有 mini/big 两套 5/7px 西文字模），
  // 中文一律走 DOM 覆盖层，否则会渲染成空白。
  drawHud(f, g, rdt) {
    const p = g.player;
    // 血条
    const bw = 88;
    panel(f, 6, 6, bw + 36, 24, { fill: C.ink, line: C.line, tick: false });
    text(f, "HP", 10, 12, C.textDim, { font: "mini" });
    bar(f, 23, 11, bw, 7, p.hp / p.maxHp, p.hp / p.maxHp > 0.3 ? C.hp : C.blood, { bg: C.void, border: C.ink });
    // 血条里直接写数值：只看着一条红，玩家不知道自己还剩多少
    const hpS = Math.ceil(p.hp) + "/" + Math.round(p.maxHp);
    const hpW = textW(hpS, "mini");
    text(f, hpS, 23 + Math.round((bw - hpW) / 2), 12, C.white, { font: "mini", outline: C.ink });
    // 经验条
    bar(f, 23, 21, bw, 4, g.xp / g.xpNeed, C.xp, { bg: C.void, border: C.ink });
    // 等级：血条右侧
    text(f, "L" + g.level, 23 + bw + 5, 12, C.xp, { font: "mini" });

    // 右上：阶段倒计时（ASCII）
    const ph = g.phaseDef;
    const left = Math.max(0, ph.dur - g.phaseT);
    const mm = Math.floor(left / 60), ss = String(Math.floor(left % 60)).padStart(2, "0");
    const tstr = g.boss ? "BOSS" : mm + ":" + ss;
    const tw = textW(tstr, "big");
    text(f, tstr, W - 8 - tw, 7, g.boss ? C.blood : C.text, { font: "big", outline: C.ink });

    // 左下：载重（电池图标 + 数字）
    const st = g.stats;
    const over = st.overload;
    this.drawBolt(f, 9, H - 26, over ? C.blood : C.sodium);
    text(f, st.load + "/" + st.capacity, 18, H - 26, over ? C.blood : C.textDim, { font: "mini", outline: C.ink });
    // 零件
    this.drawCog(f, 8, H - 15);
    text(f, "" + g.partsCount(), 18, H - 15, C.textDim, { font: "mini", outline: C.ink });

    // 右下：废料 + combo
    const sstr = "" + g.scrap;
    this.drawNugget(f, W - 9 - textW(sstr, "mini") - 8, H - 26);
    text(f, sstr, W - 24, H - 26, C.hazard, { font: "mini", outline: C.ink });
    if (g.combo > 3) {
      const cs = "x" + g.combo;
      text(f, cs, W - 8 - textW(cs, "big"), H - 46, C.sodiumHi, { font: "big", outline: C.ink });
    }
  }

  drawBolt(f, x, y, c) {
    fillRect(f, x + 2, y, 2, 4, c);
    fillRect(f, x + 1, y + 3, 2, 3, c);
    fillRect(f, x, y + 5, 2, 3, c);
  }

  drawCog(f, x, y) {
    fillRect(f, x + 1, y + 1, 4, 4, C.steelHi);
    fillRect(f, x + 2, y + 2, 2, 2, C.ink);
    pixelA(f, x, y + 2, C.steelHi, 1);
    pixelA(f, x + 5, y + 2, C.steelHi, 1);
    pixelA(f, x + 2, y, C.steelHi, 1);
    pixelA(f, x + 2, y + 5, C.steelHi, 1);
  }

  drawNugget(f, x, y) {
    fillRect(f, x + 1, y + 1, 4, 3, C.hazard);
    fillRect(f, x, y + 2, 6, 2, C.hazard);
    pixelA(f, x + 2, y + 1, C.hazardLo, 1);
  }
}
