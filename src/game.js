// 游戏模拟：玩家、敌人、Boss、弹道、掉落、空投、阶段。纯逻辑，不碰 DOM。
// 渲染层每帧消费 this.events（交给 fx/audio），renderer 只读状态。
import {
  ITEMS, ENEMIES, BOSSES, PHASES, CHARS, AFFIXES, BASE_POOL, UNLOCKS, xpFor,
} from "./content.js";
import { Bag, makeItem, cellsOf, tierMul } from "./backpack.js";
import { rng, clamp, TAU, hash2 } from "./pixel.js";

const P_R = 7;

export class Game {
  constructor(opts = {}) {
    this.seed = opts.seed ?? ((Math.random() * 0x7fffffff) | 0);
    this.rand = rng(this.seed);
    this.char = CHARS[opts.char] || CHARS.scavenger;
    this.unlocked = opts.unlocked || {};
    this.pool = opts.pool || BASE_POOL.slice();
    this.cols = opts.cols ?? 5;
    this.rows = opts.rows ?? 6;
    this.startParts = opts.startParts || 0;
    this.magnetUp = opts.magnetUp || 0;
    this.bag = new Bag(this.cols, this.rows);

    this.time = 0;          // 世界时间（受 timeScale 影响）
    this.runTime = 0;       // 真实时间（阶段计时用它，整理期不停）
    this.timeScale = 1;
    this.state = "fight";   // fight | plan | workshop | over | win
    this.hitStop = 0;
    this.paused = false;
    this.tip = null;

    this.player = {
      x: 0, y: 0, vx: 0, vy: 0, r: P_R,
      hp: 100, maxHp: 100, iframe: 0, flash: 0, hurtCd: 0,
      walk: 0, face: 1, aim: 0, moving: false,
    };
    this.enemies = [];
    this.bullets = [];
    this.ebullets = [];
    this.drops = [];
    this.crates = [];
    this.floats = [];       // 伤害飘字/提示
    this.shocks = [];       // 冲击波（视觉+伤害环）
    this.events = [];

    this.phase = 0;
    this.phaseT = 0;
    this.boss = null;
    this.spawnT = 0.8;
    this.eliteT = 0;
    this.level = 1;
    this.xp = 0;
    this.xpNeed = xpFor(1);
    this.kills = 0;
    this.scrap = 0;
    this.combo = 0;
    this.comboT = 0;
    this.pendingCrate = 0;
    this.crateSeq = 0;
    this.armor = 0;         // 工作台加固：下阶段减伤
    this.tips = 1;
    this.stats = this.bag.stats(this.char);
    this.cam = { x: 0, y: 0 };

    this.startKit();
    this.recompute();
    this.syncHp(true);
  }

  // ------------------------------------------------------------ 初始
  startKit() {
    const kit = [["pipe", 0], ["nailgun", 1]];
    for (const [id, k] of kit) {
      const spots = this.bag.findSpots(id, 0);
      if (spots.length) this.bag.attach(makeItem(id), spots[k % spots.length][0], spots[k % spots.length][1]);
    }
    const parts = makeItem("parts", { count: 1 + (this.char.baseParts || 0) + (this.startParts || 0) });
    const sp = this.bag.findSpots("parts", 0);
    if (sp.length) this.bag.attach(parts, sp[0][0], sp[0][1]);
  }

  recompute() {
    this.stats = this.bag.stats(this.char);
    if (this.magnetUp) this.stats.magnet = (this.stats.magnet || 0) + this.magnetUp;
    this.player.maxHp = Math.max(40, this.stats.maxHp + (this.bonusMaxHp || 0));
    if (this.player.hp > this.player.maxHp) this.player.hp = this.player.maxHp;
    this.syncHp();
  }

  syncHp(init = false) {
    if (init) this.player.hp = this.player.maxHp;
    this.player.hp = clamp(this.player.hp, 0, this.player.maxHp);
  }

  emit(e) { this.events.push(e); }

  // ------------------------------------------------------------ 输入
  setInput(x, y) {
    const m = Math.hypot(x, y);
    if (m > 1e-4) { this.inputX = x / m; this.inputY = y / m; this.moving = true; }
    else { this.inputX = 0; this.inputY = 0; this.moving = false; }
  }

  get phaseDef() { return PHASES[Math.min(this.phase, PHASES.length - 1)]; }

  get progress() {
    return clamp((this.runTime - PHASES.slice(0, this.phase).reduce((a, p) => a + p.dur, 0)) / this.phaseDef.dur, 0, 1);
  }

  // ------------------------------------------------------------ 主更新
  update(rdt) {
    if (this.state === "over" || this.state === "win" || this.paused) return;
    if (this.hitStop > 0) { this.hitStop -= rdt; return; }
    const dt = rdt * this.timeScale;
    this.runTime += rdt;
    this.time += dt;
    this.comboT -= rdt;
    if (this.comboT <= 0) this.combo = 0;
    if (this.tip && (this.tip.live -= rdt) <= 0) this.tip = null;
    // 阶段计时走真实时间：整理期世界变慢，但钟不停 —— 久整理会压缩战斗时间
    if (this.state === "fight" || this.state === "plan") this.phaseT += rdt;

    this.updatePlayer(dt);
    this.updateWeapons(dt);
    this.checkSalvage(rdt);
    this.updateEnemies(dt);
    this.updateBullets(dt);
    this.updateEBullets(dt);
    this.updateShocks(dt);
    this.updateDrops(dt);
    this.updateCrates(dt);
    this.updateFloats(rdt);
    this.updateSpawns(dt);
    this.updatePhase(dt);
    this.updateCamera(rdt);
  }

  updateCamera(rdt) {
    const p = this.player;
    const k = 1 - Math.pow(0.001, rdt);
    this.cam.x += (p.x - this.cam.x) * k;
    this.cam.y += (p.y - this.cam.y) * k;
  }

  updatePlayer(dt) {
    const p = this.player;
    const speed = 94;
    this.moving = this.state === "fight" &&
      Math.abs(this.inputX || 0) + Math.abs(this.inputY || 0) > 0.01;
    p.moving = this.moving;
    if (this.state === "fight") {
      p.x += (this.inputX || 0) * speed * dt;
      p.y += (this.inputY || 0) * speed * dt;
      if (this.moving) { p.walk += dt * 9; if (this.inputX) p.face = this.inputX > 0 ? 1 : -1; }
    }
    p.iframe -= dt;
    p.flash = Math.max(0, p.flash - dt * 3.2);
    p.hurtCd -= dt;
    // 被围住时轻微推挤，防止站在怪里
    for (const e of this.enemies) {
      const dx = p.x - e.x, dy = p.y - e.y;
      const d = Math.hypot(dx, dy), min = p.r + e.r;
      if (d < min && d > 0.01) {
        const push = (min - d) * 0.5;
        p.x += (dx / d) * push;
        p.y += (dy / d) * push;
      }
    }
  }

  /** 自动瞄准：范围内最近的敌人。 */
  nearest(x, y, range) {
    let best = null, bd = range * range;
    for (const e of this.enemies) {
      if (e.dead) continue;
      const dx = e.x - x, dy = e.y - y, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  /**
   * 兜底：所有武器都哑了（全坏 / 一件都没有）时，12 秒后白送一个空投。
   * 否则玩家既打不出伤害、也拿不到下一次升级空投，整局会卡死成死局。
   */
  checkSalvage(rdt) {
    this.noFireT = this.noFireT || 0;
    if (this.state !== "fight") { this.noFireT = 0; return; }
    const alive = this.stats.weapons.some((w) => !w.dead);
    if (alive) { this.noFireT = 0; return; }
    this.noFireT += rdt;
    if (this.noFireT > 12) {
      this.noFireT = 0;
      this.pendingCrate += 1;
      this.emit({ t: "salvage" });
    }
  }

  updateWeapons(dt) {
    if (this.state !== "fight") return;
    const p = this.player;
    for (const w of this.stats.weapons) {
      const it = w.item;
      it.cd = (it.cd || 0) - dt;
      if (w.dead) continue;
      const target = this.nearest(p.x, p.y, w.range);
      if (!target) continue;
      if (it.cd > 0) continue;
      it.cd = 1 / Math.max(0.05, w.rate);
      // 开火磨损：每秒 0.55，和射速无关，方便估耐久
      it.dur = Math.max(0, it.dur - 0.55 * Math.min(1 / w.rate, 0.6) * 1.2);
      if (it.dur <= 0) this.emit({ t: "break", x: it.x, y: it.y, id: it.id });
      const ang = Math.atan2(target.y - p.y, target.x - p.x);
      this.fireWeapon(w, ang, target);
    }
  }

  fireWeapon(w, ang, target) {
    const p = this.player;
    const ox = p.x + Math.cos(ang) * 8, oy = p.y + Math.sin(ang) * 8;
    const wp = w.def;
    const crit = this.rand() < w.crit;
    const dmg = w.dmg * (crit ? 2.2 : 1);
    switch (w.type) {
      case "shot": {
        const n = w.proj;
        for (let i = 0; i < n; i++) {
          const spread = n > 1 ? (i - (n - 1) / 2) * (w.spread / Math.max(1, n - 1)) * 2 : 0;
          const a = ang + spread + (w.spread ? (this.rand() - 0.5) * w.spread * 0.35 : 0);
          this.bullets.push({
            x: ox, y: oy, vx: Math.cos(a) * w.speed, vy: Math.sin(a) * w.speed,
            dmg, crit, pierce: w.pierce, hit: null, live: wp.life || 1.6,
            blast: w.blast, kind: w.id, from: "player", r: 3,
          });
        }
        this.emit({ t: "shoot", x: ox, y: oy, a: ang, id: w.id, tier: w.tier });
        break;
      }
      case "melee": {
        let hits = 0;
        for (const e of this.enemies) {
          if (e.dead || hits >= 1 + w.pierce) continue;
          const dx = e.x - p.x, dy = e.y - p.y, d = Math.hypot(dx, dy);
          if (d > w.range + e.r) continue;
          const da = Math.abs(((Math.atan2(dy, dx) - ang + Math.PI * 3) % TAU) - Math.PI);
          if (da > w.arc) continue;
          this.damageEnemy(e, dmg, crit, p.x, p.y, w.pierce);
          hits++;
        }
        this.emit({ t: "swing", x: p.x, y: p.y, a: ang, r: w.range, arc: w.arc, tier: w.tier });
        break;
      }
      case "beam": {
        const ex = p.x + Math.cos(ang) * w.range, ey = p.y + Math.sin(ang) * w.range;
        for (const e of this.enemies) {
          if (e.dead) continue;
          if (segDist(p.x, p.y, ex, ey, e.x, e.y) < e.r + 4) this.damageEnemy(e, dmg, crit, p.x, p.y, 99);
        }
        this.emit({ t: "beam", x: p.x, y: p.y, x2: ex, y2: ey, tier: w.tier });
        break;
      }
      case "chain": {
        let cur = target, d = dmg, n = w.chains;
        const hit = new Set();
        const pts = [[p.x, p.y]];
        while (cur && n-- > 0 && !hit.has(cur)) {
          hit.add(cur);
          pts.push([cur.x, cur.y]);
          this.damageEnemy(cur, d, crit, p.x, p.y, 0);
          d *= w.falloff;
          cur = this.nearest(cur.x, cur.y, 110) || null;
          if (hit.has(cur)) break;
        }
        this.emit({ t: "chain", pts, tier: w.tier });
        break;
      }
      case "cone": {
        for (const e of this.enemies) {
          if (e.dead) continue;
          const dx = e.x - p.x, dy = e.y - p.y, d = Math.hypot(dx, dy);
          if (d > w.range + e.r) continue;
          const da = Math.abs(((Math.atan2(dy, dx) - ang + Math.PI * 3) % TAU) - Math.PI);
          if (da > w.arc) continue;
          this.damageEnemy(e, dmg, crit, p.x, p.y, 0);
          if (w.burn) e.burn = Math.max(e.burn || 0, w.burn);
        }
        this.emit({ t: "flame", x: p.x, y: p.y, a: ang, r: w.range, tier: w.tier });
        break;
      }
      case "aura": {
        for (const e of this.enemies) {
          if (e.dead) continue;
          const d = Math.hypot(e.x - p.x, e.y - p.y);
          if (d < w.range + e.r) this.damageEnemy(e, dmg, crit, p.x, p.y, 0);
        }
        this.emit({ t: "aura", x: p.x, y: p.y, r: w.range });
        break;
      }
      default: break;
    }
  }

  // ------------------------------------------------------------ 伤害
  damageEnemy(e, dmg, crit, sx, sy, pierce = 0) {
    if (e.dead) return;
    let mul = 1;
    // 盾兵：来自正面（它朝向玩家）的伤害减免；穿透/侧后绕打可以绕开
    const def = e.def;
    if (def.front) {
      const face = Math.atan2(this.player.y - e.y, this.player.x - e.x);
      const from = Math.atan2(sy - e.y, sx - e.x);
      const da = Math.abs(((from - face + Math.PI * 3) % TAU) - Math.PI);
      if (da < 1.15) mul *= 1 - def.front * (pierce > 0 ? 0.45 : 1);
    }
    if (e.dr) mul *= 1 - e.dr;
    const real = dmg * mul;
    e.hp -= real;
    e.flash = 0.28;
    this.hitStop = Math.max(this.hitStop, crit ? 0.07 : 0.028);
    this.floats.push({
      x: e.x + (this.rand() - 0.5) * 6, y: e.y - e.r - 4, vy: -26, live: 0.7,
      text: Math.round(real), crit, col: crit ? "#ffd76b" : "#e8dfd2",
    });
    this.emit({ t: "hit", x: e.x, y: e.y - e.r * 0.4, crit, blocked: mul < 0.5 });
    if (e.hp <= 0) this.killEnemy(e);
  }

  killEnemy(e) {
    if (e.dead) return;
    e.dead = true;
    this.kills++;
    this.combo++;
    this.comboT = 3.0;
    this.hitStop = Math.max(this.hitStop, this.combo > 8 ? 0.09 : 0.05);
    this.emit({ t: "kill", x: e.x, y: e.y, id: e.id, elite: !!e.affix });
    if (e.boss) {
      this.onBossDead(e);
      return;
    }
    const xp = e.def.xp * (e.affix ? 2 : 1);
    this.gainXp(xp);
    const scrapN = Math.max(1, Math.round(e.def.scrap * (e.affix ? 3 : 1)));
    for (let i = 0; i < scrapN; i++) this.dropScrap(e.x, e.y);
    if (this.rand() < (e.affix ? 0.85 : 0.09) * (this.char.partsMul || 1)) this.dropParts(e.x, e.y);
    if (this.rand() < (e.affix ? 0.9 : 0.07)) this.dropHeal(e.x, e.y);
    if (e.affix && e.affix.split) {
      for (let i = 0; i < e.affix.split; i++) {
        const a = this.rand() * TAU;
        this.spawnEnemy("crawler", e.x + Math.cos(a) * 20, e.y + Math.sin(a) * 20);
      }
    }
  }

  dropScrap(x, y) {
    const a = this.rand() * TAU, d = this.rand() * 12;
    this.drops.push({ kind: "scrap", x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, t: 0, value: 1 });
  }

  dropParts(x, y) {
    const a = this.rand() * TAU, d = 8 + this.rand() * 10;
    this.drops.push({ kind: "parts", x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, t: 0, value: 1 });
  }

  /** 击杀掉的小回复药：不占背包格，捡到就回血 */
  dropHeal(x, y) {
    const a = this.rand() * TAU, d = 6 + this.rand() * 12;
    this.drops.push({ kind: "heal", x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, t: 0, value: 8 });
  }

  gainXp(n) {
    this.xp += n;
    while (this.xp >= this.xpNeed) {
      this.xp -= this.xpNeed;
      this.level++;
      this.xpNeed = xpFor(this.level);
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + 4);
      this.emit({ t: "levelup", x: this.player.x, y: this.player.y, level: this.level });
      this.pendingCrate++;
    }
  }

  // ------------------------------------------------------------ 空投
  spawnCrate() {
    const ang = this.rand() * TAU;
    const d = 90 + this.rand() * 40;
    const c = {
      id: ++this.crateSeq,
      x: this.player.x + Math.cos(ang) * d,
      y: this.player.y + Math.sin(ang) * d,
      fall: 2.6, t: 0, landed: false, opts: this.rollCrateOptions(), taken: -1,
    };
    this.crates.push(c);
    this.emit({ t: "crate-incoming", x: c.x, y: c.y });
    return c;
  }

  rollCrateOptions() {
    const ph = PHASES[Math.min(this.phase, PHASES.length - 1)];
    const tier = ph.itemTier[Math.floor(this.rand() * ph.itemTier.length)];
    const pool = this.pool.filter((id) => ITEMS[id]);
    const picks = [];
    const weapons = pool.filter((id) => ITEMS[id].kind === "weapon");
    const others = pool.filter((id) => ITEMS[id].kind !== "weapon");
    // 至少一件武器，避免玩家全是配件
    if (weapons.length) picks.push({ id: this.pickFrom(weapons), tier });
    while (picks.length < 3) {
      const src = this.rand() < 0.6 && others.length ? others : pool;
      const id = this.pickFrom(src);
      if (picks.some((p) => p.id === id)) continue;
      picks.push({ id, tier: ITEMS[id].kind === "weapon" ? tier : 1 });
      if (picks.length >= 3) break;
    }
    return picks;
  }

  pickFrom(arr) {
    return arr[Math.floor(this.rand() * arr.length)];
  }

  updateCrates(dt) {
    for (const c of this.crates) {
      if (c.landed) { c.t += dt; continue; }
      c.t += dt;
      if (c.t >= c.fall) {
        c.landed = true;
        c.t = 0;
        this.emit({ t: "crate-land", x: c.x, y: c.y });
        this.hitStop = Math.max(this.hitStop, 0.12);
        // 落地补给：顺手回一点血，让空投既是选择也是喘息
        const heal = 12;
        if (this.player.hp < this.player.maxHp) {
          this.player.hp = Math.min(this.player.maxHp, this.player.hp + heal);
          this.floats.push({ x: c.x, y: c.y - 8, vy: -18, live: 1.1, text: "+" + heal, crit: false, col: "#79cf86" });
          this.emit({ t: "heal", x: this.player.x, y: this.player.y });
        }
        // 落地震荡：把周围的怪推开一点，避免一开箱就被贴死
        for (const e of this.enemies) {
          const dx = e.x - c.x, dy = e.y - c.y, d = Math.hypot(dx, dy);
          if (d < 70 && d > 0.1) { e.x += (dx / d) * (70 - d) * 0.5; e.y += (dy / d) * (70 - d) * 0.5; }
        }
        this.openPlan(c);
      }
    }
  }

  /** 进入整理期（时间放缓到 0.12×，敌人还在动）。 */
  openPlan(crate) {
    this.planCrate = crate;
    this.state = "plan";
    this.timeScale = 0.12;
    this.emit({ t: "plan-open", x: crate.x, y: crate.y });
  }

  closePlan() {
    this.state = "fight";
    this.timeScale = 1;
    this.planCrate = null;
    this.crates = this.crates.filter((c) => !c.landed);
    this.emit({ t: "plan-close" });
  }

  /** 把选中的箱子奖励实例化成未放置的物品（DOM 负责摆放）。 */
  takeCrateOption(i) {
    const c = this.planCrate;
    if (!c || c.taken >= 0) return null;
    const o = c.opts[i];
    if (!o) return null;
    c.taken = i;
    const it = makeItem(o.id, { tier: o.tier, dur: undefined });
    if (it.id === "parts") it.count = 1;
    return it;
  }

  // ------------------------------------------------------------ 敌人
  spawnEnemy(id, x, y, opts = {}) {
    const def = ENEMIES[id];
    if (!def) return null;
    const ph = this.phaseDef;
    const hp = def.hp * ph.hp * (opts.hpMul || 1);
    const e = {
      id, def, x, y, vx: 0, vy: 0, r: def.r,
      hp, maxHp: hp, dead: false,
      state: "chase", t: 0, cd: 0.6 + this.rand(),
      flash: 0, burn: 0, burnT: 0, slow: 0,
      affix: opts.affix || null, dr: opts.affix ? (opts.affix.dr || 0) : 0,
      speed: def.speed * (opts.affix ? (opts.affix.speed || 1) : 1),
      aimAng: 0, fuse: 0, phase: opts.phase || 0, boss: false,
    };
    this.enemies.push(e);
    return e;
  }

  updateEnemies(dt) {
    const p = this.player;
    for (const e of this.enemies) {
      if (e.dead) continue;
      if (e.boss) { this.updateBoss(e, dt); continue; }
      e.flash = Math.max(0, e.flash - dt * 3);
      if (e.burn > 0) {
        e.burnT -= dt;
        e.hp -= 3 * dt * (e.burn / 2.5);
        e.burn -= dt * 0.5;
        if (this.rand() < dt * 8) this.emit({ t: "burn", x: e.x + (this.rand() - 0.5) * 8, y: e.y - 4 });
        if (e.hp <= 0) { this.killEnemy(e); continue; }
      }
      const dx = p.x - e.x, dy = p.y - e.y;
      const d = Math.hypot(dx, dy) || 1;
      const ux = dx / d, uy = dy / d;
      e.cd -= dt;
      const def = e.def;
      switch (e.state) {
        case "chase": {
          let want = e.speed;
          if (def.ranged) {
            const keep = def.ranged.keep;
            if (d < keep) want = -e.speed * 0.9;
            else if (d < keep * 1.25) want = 0;
            if (d < def.ranged.range && e.cd <= 0) { e.state = "windup"; e.t = def.ranged.windup; break; }
          } else if (def.boom) {
            if (d < 44 && e.cd <= 0) { e.state = "fuse"; e.t = def.boom.windup; break; }
          } else if (d < e.r + p.r + 4 && e.cd <= 0) {
            e.state = "windup"; e.t = (def.touch && def.touch.windup) || 0.4; break;
          }
          e.x += ux * want * dt;
          e.y += uy * want * dt;
          break;
        }
        case "windup": {
          e.t -= dt;
          if (def.ranged) e.aimAng = Math.atan2(dy, dx);
          if (e.t <= 0) {
            if (def.ranged) {
              this.shootEnemy(e, def.ranged);
              e.state = "recover"; e.t = 0.35; e.cd = def.ranged.cd;
            } else {
              if (d < e.r + p.r + 8) this.hurtPlayer(def.dmg * this.phaseDef.dmg, e);
              e.state = "recover"; e.t = 0.3; e.cd = (def.touch && def.touch.cd) || 1;
            }
          }
          break;
        }
        case "fuse": {
          e.t -= dt;
          if (e.t <= 0) {
            this.explode(e.x, e.y, def.boom.radius, def.dmg * this.phaseDef.dmg);
            e.dead = true;
            this.emit({ t: "boom", x: e.x, y: e.y, r: def.boom.radius, big: false });
            this.gainXp(def.xp);
            this.kills++;
            this.scrap += def.scrap;
            for (let i = 0; i < def.scrap; i++) this.dropScrap(e.x, e.y);
            continue;
          }
          break;
        }
        case "recover": {
          e.t -= dt;
          if (e.t <= 0) e.state = "chase";
          break;
        }
        default: e.state = "chase"; break;
      }
      // 敌人之间轻微分离
      for (const o of this.enemies) {
        if (o === e || o.dead) continue;
        const ox = e.x - o.x, oy = e.y - o.y, od = Math.hypot(ox, oy);
        const min = e.r + o.r;
        if (od < min && od > 0.01) {
          const push = (min - od) * 0.5;
          e.x += (ox / od) * push;
          e.y += (oy / od) * push;
        }
      }
      e.aim = e.aimAng;
    }
    if (this.enemies.length > 0 && this.enemies.some((e) => e.dead)) {
      this.enemies = this.enemies.filter((e) => !e.dead);
    }
  }

  shootEnemy(e, spec) {
    const a = Math.atan2(this.player.y - e.y, this.player.x - e.x);
    this.ebullets.push({
      x: e.x + Math.cos(a) * 8, y: e.y + Math.sin(a) * 8,
      vx: Math.cos(a) * spec.speed, vy: Math.sin(a) * spec.speed,
      dmg: e.def.dmg * this.phaseDef.dmg, live: 3, r: 3, blast: spec.blast || 0,
    });
    this.emit({ t: "eshoot", x: e.x, y: e.y, a });
  }

  explode(x, y, radius, dmg) {
    const p = this.player;
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < radius + p.r) this.hurtPlayer(dmg * (1 - d / (radius + p.r)) * 0.85, null);
    this.shocks.push({ x, y, r: 4, max: radius, live: 0.45, t: 0, dmg: 0 });
  }

  hurtPlayer(dmg, src) {
    const p = this.player;
    if (this.state !== "fight" || p.iframe > 0 || this.state === "over") return;
    const real = dmg * (this.char.dmgTaken || 1) * (1 - this.armor);
    p.hp -= real;
    p.iframe = 0.55;
    p.flash = 1;
    this.hitStop = Math.max(this.hitStop, 0.08);
    this.emit({ t: "hurt", x: p.x, y: p.y, dmg: real });
    this.floats.push({ x: p.x, y: p.y - 18, vy: -30, live: 0.9, text: "-" + Math.round(real), crit: false, col: "#e0574f" });
    if (src) {
      const a = Math.atan2(p.y - src.y, p.x - src.x);
      p.x += Math.cos(a) * 7;
      p.y += Math.sin(a) * 7;
    }
    if (p.hp <= 0) {
      p.hp = 0;
      this.state = "over";
      this.emit({ t: "lose", x: p.x, y: p.y });
    }
  }

  // ------------------------------------------------------------ Boss
  spawnBoss() {
    const def = BOSSES[this.phase] || BOSSES[BOSSES.length - 1];
    // 240×480 的视野很窄：横向 150px 已经在屏幕外，玩家会以为没刷出来。
    // 放在偏上下方的位置，并夹进可视范围里。
    const ang = -Math.PI / 2 + (this.rand() - 0.5) * 1.5;
    const dist = 96;
    const bx = clamp(this.player.x + Math.cos(ang) * dist, this.player.x - 78, this.player.x + 78);
    const by = clamp(this.player.y + Math.sin(ang) * dist, this.player.y - 150, this.player.y + 150);
    const hp = def.hp;
    const e = {
      id: def.id, def, name: def.name, x: bx, y: by, r: def.r,
      hp, maxHp: hp, dead: false, boss: true, phase: this.phase,
      state: "idle", t: 1.2, cd: 1.6, flash: 0, burn: 0, burnT: 0,
      speed: def.speed, aimAng: 0, atkIdx: 0, chargeVX: 0, chargeVY: 0,
      trail: [], telegraph: null,
    };
    this.enemies.push(e);
    this.boss = e;
    this.emit({ t: "boss", x: bx, y: by, id: def.id, name: def.name });
    this.hitStop = 0.16;
  }

  updateBoss(e, dt) {
    const p = this.player;
    e.flash = Math.max(0, e.flash - dt * 3);
    e.cd -= dt;
    const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy) || 1;
    e.trail.push({ x: e.x, y: e.y, t: 0.3 });
    if (e.trail.length > 14) e.trail.shift();
    for (const tr of e.trail) tr.t -= dt;

    if (e.state === "idle") {
      // 缓慢逼近
      if (d > 70) { e.x += (dx / d) * e.speed * dt; e.y += (dy / d) * e.speed * dt; }
      e.aimAng = Math.atan2(dy, dx);
      if (e.cd <= 0) {
        const atk = e.def.atks[e.atkIdx % e.def.atks.length];
        e.atkIdx++;
        e.atk = atk;
        e.state = "windup";
        e.t = atk.windup;
        e.telegraph = { type: atk.type, t: 0, dur: atk.windup, ang: Math.atan2(dy, dx), atk };
        this.emit({ t: "boss-windup", x: e.x, y: e.y });
      }
      return;
    }
    if (e.state === "windup") {
      e.t -= dt;
      if (e.telegraph) { e.telegraph.t += dt; e.telegraph.ang = Math.atan2(p.y - e.y, p.x - e.x); }
      e.aimAng = Math.atan2(dy, dx);
      if (e.t <= 0) { this.bossAttack(e, e.atk); }
      return;
    }
    // 攻击中
    if (e.state === "charge") {
      e.t -= dt;
      e.x += e.chargeVX * dt;
      e.y += e.chargeVY * dt;
      if (d < e.r + p.r + 6) this.hurtPlayer(e.atk.dmg * this.phaseDef.dmg, e);
      if (e.t <= 0) { e.state = "recover"; e.t = 0.5; e.cd = e.atk.cd; }
      return;
    }
    if (e.state === "recover") {
      e.t -= dt;
      if (e.t <= 0) { e.state = "idle"; e.telegraph = null; }
    }
  }

  bossAttack(e, atk) {
    const p = this.player;
    const ang = Math.atan2(p.y - e.y, p.x - e.x);
    e.telegraph = null;
    switch (atk.type) {
      case "charge": {
        e.state = "charge"; e.t = atk.dur;
        e.chargeVX = Math.cos(ang) * atk.speed;
        e.chargeVY = Math.sin(ang) * atk.speed;
        this.emit({ t: "boss-charge", x: e.x, y: e.y });
        break;
      }
      case "slam": {
        // 跳到玩家位置再砸下
        this.emit({ t: "slam-warn", x: p.x, y: p.y, r: atk.radius });
        this.pendingSlams = this.pendingSlams || [];
        this.pendingSlams.push({ x: p.x, y: p.y, t: 0.75, atk, src: e });
        e.state = "recover"; e.t = 0.9; e.cd = atk.cd;
        break;
      }
      case "radial": {
        const n = atk.n;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU + this.rand() * 0.1;
          this.ebullets.push({
            x: e.x + Math.cos(a) * (e.r + 4), y: e.y + Math.sin(a) * (e.r + 4),
            vx: Math.cos(a) * atk.speed, vy: Math.sin(a) * atk.speed,
            dmg: atk.dmg * this.phaseDef.dmg, live: 4, r: 3.5, blast: 0,
          });
        }
        this.emit({ t: "radial", x: e.x, y: e.y, n });
        e.state = "recover"; e.t = 0.7; e.cd = atk.cd;
        break;
      }
      case "firewall": {
        for (let i = 0; i < (atk.waves || 2); i++) {
          this.shocks.push({ x: e.x, y: e.y, r: 8 + i * 26, max: atk.radius + i * 26, live: 1.2, t: -i * 0.35, dmg: atk.dmg * this.phaseDef.dmg, fire: true });
        }
        this.emit({ t: "wall", x: e.x, y: e.y, r: atk.radius });
        e.state = "recover"; e.t = 1.0; e.cd = atk.cd;
        break;
      }
      case "laser": {
        this.lasers = this.lasers || [];
        this.lasers.push({ x: e.x, y: e.y, ang, dur: 0.35, sweep: atk.sweep, t: 0, len: atk.len, dmg: atk.dmg * this.phaseDef.dmg, dir: this.rand() < 0.5 ? 1 : -1 });
        this.emit({ t: "laser", x: e.x, y: e.y, a: ang });
        e.state = "recover"; e.t = 1.6; e.cd = atk.cd;
        break;
      }
      case "summon": {
        for (let i = 0; i < atk.n; i++) {
          const a = this.rand() * TAU;
          this.spawnEnemy(atk.spawn, e.x + Math.cos(a) * 40, e.y + Math.sin(a) * 40);
          this.emit({ t: "summon", x: e.x + Math.cos(a) * 40, y: e.y + Math.sin(a) * 40 });
        }
        e.state = "recover"; e.t = 0.6; e.cd = atk.cd;
        break;
      }
      default: e.state = "recover"; e.t = 0.5; e.cd = atk.cd; break;
    }
  }

  onBossDead(e) {
    this.emit({ t: "boss-dead", x: e.x, y: e.y, id: e.id });
    this.boss = null;
    this.hitStop = 0.3;
    for (let i = 0; i < 26; i++) this.dropScrap(e.x, e.y);
    this.scrap += 60;
    this.gainXp(40);
    // Boss 掉两个箱子，逼玩家整理一次
    this.pendingCrate += 2;
    if (this.phase >= PHASES.length - 1) {
      this.state = "win";
      this.emit({ t: "win", x: e.x, y: e.y });
    } else {
      this.state = "workshop";
      this.workshop = this.makeWorkshop();
      this.emit({ t: "workshop" });
    }
  }

  makeWorkshop() {
    return [
      { key: "repair", name: "整备", desc: "修好所有武器，并补到 60% 耐久" },
      { key: "temper", name: "淬火", desc: "选一件武器 +1 阶（不消耗零件）" },
      { key: "plating", name: "加固", desc: "下个阶段受到伤害 -15%" },
    ];
  }

  applyWorkshop(key, targetUid) {
    if (key === "repair") {
      for (const w of this.bag.weapons()) w.dur = Math.max(w.dur, w.maxDur * 0.6);
      this.emit({ t: "repair-all", x: this.player.x, y: this.player.y });
    } else if (key === "temper") {
      const w = this.bag.weapons().find((x) => x.uid === targetUid) || this.bag.weapons()[0];
      if (w) {
        w.tier = Math.min(6, w.tier + 1);
        w.maxDur = Math.round(ITEMS[w.id].dur * (1 + 0.15 * (w.tier - 1)));
        w.dur = w.maxDur;
        this.emit({ t: "temper", x: this.player.x, y: this.player.y, id: w.id });
      }
    } else if (key === "plating") {
      this.armor = Math.min(0.45, this.armor + 0.15);
    }
    this.recompute();
    this.nextPhase();
  }

  nextPhase() {
    this.phase++;
    this.phaseT = 0;
    this.eliteT = 0;
    this.spawnT = 1.0;
    this.state = "fight";
    this.enemies = this.enemies.filter((e) => e.boss);
    this.emit({ t: "phase-start", phase: this.phase });
    // 玩家挪到新区域中心，镜头跟上
    this.player.x += 220;
    this.updateCamera(1);
  }

  // ------------------------------------------------------------ 子弹
  updateBullets(dt) {
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.x += b.vx * dt; b.y += b.vy * dt; b.live -= dt;
      let gone = b.live <= 0;
      for (const e of this.enemies) {
        if (e.dead) continue;
        if (b.hit && b.hit.has(e.uid || e)) continue;
        if (Math.hypot(e.x - b.x, e.y - b.y) < e.r + b.r) {
          if (b.blast) {
            this.explodeAt(b.x, b.y, b.blast, b.dmg);
            gone = true;
            break;
          }
          this.damageEnemy(e, b.dmg, b.crit, b.x - b.vx, b.y - b.vy, b.pierce);
          if (b.pierce > 0) { b.pierce--; (b.hit || (b.hit = new Set())).add(e.uid || e); }
          else { gone = true; break; }
        }
      }
      if (gone) this.bullets.splice(i, 1);
    }
  }

  explodeAt(x, y, r, dmg) {
    this.emit({ t: "boom", x, y, r, big: true });
    this.shocks.push({ x, y, r: 4, max: r, live: 0.3, t: 0, dmg: 0 });
    for (const e of this.enemies) {
      if (e.dead) continue;
      const d = Math.hypot(e.x - x, e.y - y);
      if (d < r + e.r) this.damageEnemy(e, dmg * (1 - (d / (r + e.r)) * 0.5), false, x, y, 0);
    }
  }

  updateEBullets(dt) {
    const p = this.player;
    for (let i = this.ebullets.length - 1; i >= 0; i--) {
      const b = this.ebullets[i];
      b.x += b.vx * dt; b.y += b.vy * dt; b.live -= dt;
      if (Math.hypot(p.x - b.x, p.y - b.y) < p.r + b.r) {
        this.hurtPlayer(b.dmg, { x: b.x, y: b.y });
        if (b.blast) this.explodeAt(b.x, b.y, b.blast, 4);
        this.ebullets.splice(i, 1);
        continue;
      }
      if (b.live <= 0) this.ebullets.splice(i, 1);
    }
  }

  updateShocks(dt) {
    const p = this.player;
    for (let i = this.shocks.length - 1; i >= 0; i--) {
      const s = this.shocks[i];
      s.t += dt;
      if (s.t < 0) continue;
      const k = clamp(s.t / s.live, 0, 1);
      s.r = 4 + (s.max - 4) * k;
      if (s.dmg > 0 && !s.hitPlayer) {
        const d = Math.hypot(p.x - s.x, p.y - s.y);
        if (Math.abs(d - s.r) < 10) { s.hitPlayer = true; this.hurtPlayer(s.dmg, s); }
      }
      if (s.t >= s.live) this.shocks.splice(i, 1);
    }
    // 延迟砸地
    if (this.pendingSlams && this.pendingSlams.length) {
      for (let i = this.pendingSlams.length - 1; i >= 0; i--) {
        const s = this.pendingSlams[i];
        s.t -= dt;
        if (s.t <= 0) {
          this.emit({ t: "slam", x: s.x, y: s.y, r: s.atk.radius });
          this.explodeAt(s.x, s.y, s.atk.radius, s.atk.dmg * this.phaseDef.dmg);
          for (let k = 0; k < (s.atk.shock || 0); k++) {
            this.shocks.push({ x: s.x, y: s.y, r: 10, max: 70 + k * 30, live: 0.5 + k * 0.2, t: -k * 0.12, dmg: 0 });
          }
          this.pendingSlams.splice(i, 1);
        }
      }
    }
    // 激光
    if (this.lasers) {
      for (let i = this.lasers.length - 1; i >= 0; i--) {
        const l = this.lasers[i];
        l.t += dt;
        l.ang += l.dir * l.sweep * dt * 0.35;
        const ex = l.x + Math.cos(l.ang) * l.len, ey = l.y + Math.sin(l.ang) * l.len;
        if (l.t < l.dur && segDist(l.x, l.y, ex, ey, p.x, p.y) < p.r + 4) this.hurtPlayer(l.dmg * dt * 2.2, null);
        if (l.t > l.dur + 0.5) this.lasers.splice(i, 1);
      }
    }
  }

  updateDrops(dt) {
    const p = this.player;
    const magnet = (this.stats.magnet || 40) + (this.bonusMagnet || 0);
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.t += dt;
      const dx = p.x - d.x, dy = p.y - d.y, dist = Math.hypot(dx, dy);
      if (dist < magnet) {
        const pull = Math.min(1, 4.5 * dt * (1.2 - dist / magnet) * 6);
        d.x += (dx / Math.max(1, dist)) * pull * 26;
        d.y += (dy / Math.max(1, dist)) * pull * 26;
      }
      if (dist < 12 + p.r) {
        this.collect(d);
        this.drops.splice(i, 1);
      }
    }
  }

  collect(d) {
    if (d.kind === "heal") {
      const p = this.player;
      p.hp = Math.min(p.maxHp, p.hp + d.value);
      this.floats.push({ x: d.x, y: d.y - 10, vy: -26, live: 0.9, text: "+" + d.value, crit: false, col: "#7fd08c" });
      this.emit({ t: "heal", x: p.x, y: p.y });
      return;
    }
    if (d.kind === "scrap") {
      this.scrap += d.value;
      this.emit({ t: "pickup", x: d.x, y: d.y, kind: "scrap" });
      return;
    }
    if (d.kind === "parts") {
      // 零件要进背包：能叠就叠进已有格子，否则新开一格
      const existing = this.bag.items.find((it) => it.id === "parts" && it.count < ITEMS.parts.stack);
      if (existing) { existing.count++; this.emit({ t: "pickup", x: d.x, y: d.y, kind: "parts" }); return; }
      const spots = this.bag.findSpots("parts", 0);
      if (spots.length) {
        this.bag.attach(makeItem("parts", { count: 1 }), spots[0][0], spots[0][1]);
        this.recompute();
        this.emit({ t: "pickup", x: d.x, y: d.y, kind: "parts" });
      } else {
        this.scrap += 6;
        this.floats.push({ x: d.x, y: d.y - 10, vy: -30, live: 1.1, text: "+6", crit: false, col: "#e0c04a" });
        this.emit({ t: "full", x: d.x, y: d.y });
      }
    }
  }

  updateFloats(dt) {
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      f.live -= dt;
      f.y += f.vy * dt;
      f.vy *= 1 - dt * 2.2;
      if (f.live <= 0) this.floats.splice(i, 1);
    }
  }

  // ------------------------------------------------------------ 刷怪与阶段
  updateSpawns(dt) {
    if (this.state !== "fight") return;
    const ph = this.phaseDef;
    if (this.pendingCrate > 0 && this.crates.every((c) => !c.landed)) {
      this.pendingCrate--;
      this.spawnCrate();
    }
    this.spawnT -= dt;
    const alive = this.enemies.filter((e) => !e.dead && !e.boss).length;
    if (this.spawnT <= 0 && alive < ph.maxAlive && !this.boss) {
      const prog = clamp(this.phaseT / ph.dur, 0, 1);
      const every = ph.spawnEvery[0] + (ph.spawnEvery[1] - ph.spawnEvery[0]) * prog;
      this.spawnT = every * (0.75 + this.rand() * 0.5);
      const n = 1 + (this.rand() < prog * 0.55 ? 1 : 0);
      for (let i = 0; i < n; i++) {
        const id = this.pickWeighted(ph.pool);
        const a = this.rand() * TAU;
        const dist = 230 + this.rand() * 90;
        this.spawnEnemy(id, this.player.x + Math.cos(a) * dist, this.player.y + Math.sin(a) * dist);
      }
    }
    // 精英
    if (this.phaseT > ph.eliteAt && this.eliteT <= 0 && !this.boss) {
      this.eliteT = 1e9;
      const id = this.pickWeighted(ph.pool);
      const a = this.rand() * TAU;
      const aff = AFFIXES[Math.floor(this.rand() * AFFIXES.length)];
      const e = this.spawnEnemy(id, this.player.x + Math.cos(a) * 200, this.player.y + Math.sin(a) * 200, { affix: aff });

      this.emit({ t: "elite", x: e.x, y: e.y });
    }
  }

  pickWeighted(pool) {
    let total = 0;
    for (const k in pool) total += pool[k];
    let r = this.rand() * total;
    for (const k in pool) { r -= pool[k]; if (r <= 0) return k; }
    return Object.keys(pool)[0];
  }

  updatePhase(dt) {
    if (this.state !== "fight") return;
    const ph = this.phaseDef;
    if (!this.boss && this.phaseT >= ph.dur) this.spawnBoss();
  }

  // ------------------------------------------------------------ 修理
  repair(item) {
    const it = typeof item === "number" ? this.bag.items.find((x) => x.uid === item) : item;
    if (!it || !ITEMS[it.id].dur) return false;
    const partsItem = this.bag.items.find((x) => x.id === "parts" && x.count > 0);
    if (!partsItem) return false;
    partsItem.count--;
    if (partsItem.count <= 0) this.bag.remove(partsItem);
    it.dur = Math.min(it.maxDur, Math.max(it.dur, 0) + it.maxDur * (0.4 + (this.char.repairBonus || 0)));
    this.recompute();
    this.emit({ t: "repair", x: this.player.x, y: this.player.y });
    return true;
  }

  // ------------------------------------------------------------ 结算
  /** 背包里的零件总数（修理要用）。 */
  partsCount() {
    let n = 0;
    for (const it of this.bag.items) if (it.id === "parts") n += it.count || 1;
    return n;
  }

  /** 顶部提示条（教程/阶段提示）。 */
  showTip(text, sec = 2.6) {
    this.tip = { text, live: sec, max: sec };
  }

  result() {
    const stage = this.phase + 1;
    const win = this.state === "win";
    const scrap = Math.round(this.scrap * (win ? 1.5 : 1) + stage * 20 + (win ? 80 : 0));
    return {
      win, stage, kills: this.kills, level: this.level, time: this.runTime, scrap,
      items: this.bag.items.length, zoneName: this.phaseDef.name,
    };
  }
}

function segDist(x0, y0, x1, y1, px, py) {
  const dx = x1 - x0, dy = y1 - y0;
  const len2 = dx * dx + dy * dy || 1;
  let t = ((px - x0) * dx + (py - y0) * dy) / len2;
  t = clamp(t, 0, 1);
  return Math.hypot(px - (x0 + dx * t), py - (y0 + dy * t));
}
