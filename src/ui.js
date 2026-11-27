// DOM 界面层：中文全部在这里（pixelfx 只有 ASCII 字模）。
// 分工：canvas 画世界 + 血条/计时等纯数字 HUD，DOM 画标题、背包、空投、工作台、结算。
import { ITEMS, CHARS, UNLOCKS } from "./content.js";
import { cellsOf, rotCells } from "./backpack.js";
import { itemSprite, SPR } from "./sprites.js";
import { spriteCanvas } from "./pixel.js";
import * as Save from "./save.js";
import { uiSfx } from "./audio.js";

const $ = (id) => document.getElementById(id);

export class UI {
  constructor(hooks) {
    this.hooks = hooks || {};
    this.g = null;
    this.sel = null;        // 选中物品 uid
    this.pending = null;    // 已从箱子里取出、还没放进背包的物品
    this.drag = null;       // {item, el, offX, offY, moved}
    this.screen = null;
    this.confirmDiscard = false;
    this.toastT = 0;
    this.wsMode = null;     // 工作台"淬火"选目标

    this.el = {
      stage: $("stage"), cv: $("cv"), hud: $("hud"),
      zone: $("zone"), zoneName: $("zone-name"), zoneSub: $("zone-sub"),
      bossbar: $("bossbar"), bossName: $("boss-name"), bossFill: $("boss-fill"),
      tip: $("tip"), overload: $("overload"),
      stick: $("stick"), stickKnob: $("stick-knob"),
      toast: $("toast"),
      scrTitle: $("scr-title"), scrHelp: $("scr-help"), scrUnlock: $("scr-unlock"),
      scrPlan: $("scr-plan"), scrWorkshop: $("scr-workshop"),
      scrPause: $("scr-pause"), scrEnd: $("scr-end"),
      charRow: $("char-row"), scrapN: $("scrap-n"), scrapN2: $("scrap-n2"), ttlArt: $("ttl-art"),
      ttlBag: $("ttl-bag"),
      unlockList: $("unlock-list"),
      planHint: $("plan-hint"), planClock: $("plan-clock"),
      crateOpts: $("crate-opts"),
      pendingSlot: $("pending-slot"), pendingItem: $("pending-item"),
      bag: $("bag"), dropzone: $("dropzone"),
      bagStats: $("bag-stats"), partsN: $("parts-n"),
      btnRot: $("btn-rot"), btnRepair: $("btn-repair"), btnDiscard: $("btn-discard"),
      btnResume: $("btn-resume"),
      wsOpts: $("ws-opts"), wsTargets: $("ws-targets"), wsHint: $("ws-hint"), wsBag: $("ws-bag"),
      endTitle: $("end-title"), endBody: $("end-body"),
      btnPause: $("btn-pause"),
    };
    this.allScreens = [this.el.scrTitle, this.el.scrHelp, this.el.scrUnlock, this.el.scrPlan,
      this.el.scrWorkshop, this.el.scrPause, this.el.scrEnd];
    this.bind();
  }

  // ------------------------------------------------------------ 绑定
  bind() {
    const h = this.hooks;
    $("btn-start").onclick = () => { uiSfx("click"); (h.onStart || (() => {}))(Save.load().char); };
    $("btn-help").onclick = () => { uiSfx("click"); this.show("help"); };
    $("btn-help-back").onclick = () => { uiSfx("click"); this.show("title"); };
    $("btn-unlock").onclick = () => { uiSfx("click"); this.renderUnlocks(); this.show("unlock"); };
    $("btn-unlock-back").onclick = () => { uiSfx("click"); this.renderTitle(); this.show("title"); };
    $("btn-resume").onclick = () => { uiSfx("click"); (h.onResume || (() => {}))(); };
    $("btn-resume-pause").onclick = () => { uiSfx("click"); (h.onResume || (() => {}))(); };
    $("btn-quit").onclick = () => { uiSfx("click"); (h.onQuit || (() => {}))(); };
    $("btn-again").onclick = () => { uiSfx("click"); (h.onStart || (() => {}))(Save.load().char); };
    $("btn-title").onclick = () => { uiSfx("click"); this.renderTitle(); this.show("title"); (h.onTitle || (() => {}))(); };
    $("btn-sound").onclick = (e) => {
      const m = !(h.isMuted || (() => false))();
      (h.setMuted || (() => {}))(m);
      e.target.textContent = "音效：" + (m ? "关" : "开");
      uiSfx("click");
    };
    this.el.btnPause.onclick = () => { uiSfx("click"); (h.onPause || (() => {}))(); };
    $("btn-rot").onclick = () => this.rotateSel();
    $("btn-repair").onclick = () => this.repairSel();
    $("btn-discard").onclick = () => this.discardSel();
    $("btn-auto-place").onclick = () => this.autoPlace();
    $("btn-discard-pending").onclick = () => this.dropPending();
    document.addEventListener("keydown", (e) => {
      if (e.key === "r" || e.key === "R") if (this.screen === "plan") this.rotateSel();
      if (e.key === "Escape" && this.screen === "plan") (h.onResume || (() => {}))();
    });

    // 背包拖拽：事件委托
    this.el.bag.addEventListener("pointerdown", (e) => this.onTileDown(e));
    window.addEventListener("pointermove", (e) => this.onDragMove(e));
    window.addEventListener("pointerup", (e) => this.onDragUp(e));
    window.addEventListener("pointercancel", () => this.cancelDrag());
  }

  // ------------------------------------------------------------ 屏幕切换
  show(name) {
    this.screen = name;
    for (const s of this.allScreens) s.classList.add("hide");
    const map = {
      title: this.el.scrTitle, help: this.el.scrHelp, unlock: this.el.scrUnlock,
      plan: this.el.scrPlan, workshop: this.el.scrWorkshop,
      pause: this.el.scrPause, end: this.el.scrEnd,
    };
    // 只有真正在打的时候才显示战斗 HUD
    const playing = name === null;
    this.el.hud.classList.toggle("hide", !playing);
    this.el.btnPause.classList.toggle("hide", !playing);
    if (name && map[name]) {
      map[name].classList.remove("hide");
    }
  }

  setGame(g) { this.g = g; this.sel = null; this.pending = null; this.confirmDiscard = false; }

  toast(text, sec = 1.8) {
    this.el.toast.textContent = text;
    this.el.toast.classList.add("on");
    this.toastT = sec;
  }

  // ------------------------------------------------------------ 每帧
  update(g, dt) {
    if (this.toastT > 0) {
      this.toastT -= dt;
      if (this.toastT <= 0) this.el.toast.classList.remove("on");
    }
    if (!g) return;
    this.g = g;
    const ph = g.phaseDef;
    if (ph) {
      this.el.zoneName.textContent = ph.name;
      this.el.zoneSub.textContent = "第 " + (g.phase + 1) + " 区";
    }
    // 提示
    if (g.tip) {
      this.el.tip.textContent = g.tip.text;
      this.el.tip.classList.remove("hide");
    } else {
      this.el.tip.classList.add("hide");
    }
    // Boss 条：和区域名同一个槽位，同时只显示一个，避免和左上血条面板叠在一起
    const bossOn = !!g.boss;
    this.el.zone.classList.toggle("hide", bossOn);
    if (bossOn) {
      this.el.bossbar.classList.remove("hide");
      this.el.bossName.textContent = g.boss.def ? g.boss.def.name : "Boss";
      this.el.bossFill.style.width = Math.max(0, (g.boss.hp / g.boss.maxHp) * 100) + "%";
    } else {
      this.el.bossbar.classList.add("hide");
    }
    // 超载
    const st = g.stats;
    this.el.overload.classList.toggle("hide", !(st && st.overload) || g.state !== "fight");
    if (this.screen === "plan") {
      const left = Math.max(0, ph.dur - g.phaseT);
      this.el.planClock.textContent = fmt(left);
      this.el.bagStats.innerHTML = this.statsHtml(g);
      this.el.partsN.textContent = g.partsCount();
    }
  }

  statsHtml(g) {
    const st = g.stats;
    if (!st) return "";
    const worn = g.bag.weapons().filter((w) => w.dur <= 0).length;
    return `载重 <b class="${st.overload ? "warn" : ""}">${st.load}/${st.capacity}</b>` +
      ` · 武器 <b>${st.weapons.length}</b> 件` +
      (st.overload ? ' · <span class="warn">超载 -35% 射速</span>' : "") +
      (worn ? ` · <span class="warn">${worn} 件损坏</span>` : "");
  }

  // ------------------------------------------------------------ 标题
  renderTitle() {
    const s = Save.load();
    this.el.scrapN.textContent = s.scrap;
    // 标题上放一个放大的角色立绘（canvas 层只负责像素图，中文仍走 DOM）
    const art = this.el.ttlArt;
    if (art && !art.children.length) art.appendChild(spriteCanvas(SPR.player, 7, null));
    this.renderTitleBag();
    const row = this.el.charRow;
    row.innerHTML = "";
    for (const id of ["scavenger", "tinker", "miner"]) {
      const c = CHARS[id];
      const unlocked = id === "scavenger" || Save.isUnlocked("char_" + id);
      const el = document.createElement("div");
      el.className = "charcard" + (s.char === id ? " on" : "") + (unlocked ? "" : " locked");
      el.innerHTML = `<div class="cn">${c.name}${c.tag ? " · " + c.tag : ""}</div>
        <div class="cd">${unlocked ? c.desc : "未解锁（废料工坊 " + (UNLOCKS["char_" + id] || {}).cost + "）"}</div>`;
      el.onclick = () => {
        if (!unlocked) { uiSfx("deny"); this.toast("先去废料工坊解锁"); return; }
        s.char = id; Save.flush(); uiSfx("click"); this.renderTitle();
      };
      row.appendChild(el);
    }
  }

  /** 标题页的静态示例背包：不用解释"格子=武器槽"，直接摆出来。 */
  renderTitleBag() {
    const box = this.el.ttlBag;
    if (!box || box.children.length) return;
    const cols = 5, rows = 5;
    const demo = [
      { id: "pipe", x: 0, y: 0, rot: 0, kind: "w" },
      { id: "ammo", x: 1, y: 0, rot: 0, kind: "m" },
      { id: "nailgun", x: 2, y: 0, rot: 0, kind: "w" },
      { id: "gear", x: 0, y: 2, rot: 0, kind: "m" },
      { id: "revolver", x: 0, y: 1, rot: 0, kind: "w" },
      { id: "battery", x: 2, y: 1, rot: 0, kind: "w" },
    ];
    for (const d of demo) {
      const def = ITEMS[d.id];
      if (!def || !def.cells) continue;
      const cs = rotCells(def.cells, d.rot || 0);
      const xs = cs.map((c) => c[0]), ys = cs.map((c) => c[1]);
      const x0 = Math.min(...xs), y0 = Math.min(...ys);
      const w = Math.max(...xs) - x0 + 1, h = Math.max(...ys) - y0 + 1;
      const el = document.createElement("i");
      el.className = d.kind === "m" ? "m" : "w";
      el.style.left = ((d.x + x0) / cols) * 100 + "%";
      el.style.top = ((d.y + y0) / rows) * 100 + "%";
      el.style.width = (w / cols) * 100 + "%";
      el.style.height = (h / rows) * 100 + "%";
      const sc = Math.max(2, Math.min(4, Math.max(w, h) + 1));
      const ic = spriteCanvas(itemSprite(d.id), sc, null);
      el.appendChild(ic);
      el.title = def.name;
      box.appendChild(el);
    }
  }

  renderUnlocks() {
    const s = Save.load();
    this.el.scrapN2.textContent = s.scrap;
    const list = this.el.unlockList;
    list.innerHTML = "";
    for (const [id, u] of Object.entries(UNLOCKS)) {
      const done = s.unlocked.includes(id);
      const div = document.createElement("div");
      div.className = "uitem" + (done ? " done" : "");
      div.innerHTML = `<div class="uinfo"><div class="un">${u.name}</div><div class="ud">${u.desc}</div></div>`;
      const b = document.createElement("button");
      b.textContent = done ? "已解锁" : u.cost + " 废料";
      b.disabled = done || s.scrap < u.cost;
      b.onclick = () => {
        if (Save.unlock(id, u.cost)) { uiSfx("pick"); this.renderUnlocks(); this.renderTitle(); }
        else { uiSfx("deny"); }
      };
      div.appendChild(b);
      list.appendChild(div);
    }
  }

  // ------------------------------------------------------------ 空投/背包
  renderPlan(g) {
    this.g = g;
    this.show("plan");
    this.sel = null;
    this.renderCrateOpts(g);
    this.renderPending();
    this.renderBag(g);
  }

  renderCrateOpts(g) {
    const box = this.el.crateOpts;
    box.innerHTML = "";
    const c = g.planCrate;
    if (!c || c.taken >= 0) {
      box.classList.add("hide");
      this.el.planHint.textContent = this.pending
        ? "待放入：点「自动放」塞进背包（塞不下就先丢点东西）"
        : "点一下旋转 · 拖动换位 · 拖出背包放回原位";
      return;
    }
    box.classList.remove("hide");
    const anyFit = c.opts.some((o) => g.bag.findSpots(o.id, 0).length > 0);
    this.el.planHint.textContent = anyFit ? "三选一 · 选完再摆放" : "背包塞满了 · 先拖一件出来丢掉";
    c.opts.forEach((o, i) => {
      const def = ITEMS[o.id];
      if (!def) return;
      const cells = (def.cells || []).length;
      const fits = g.bag.findSpots(o.id, 0).length > 0;
      const el = document.createElement("div");
      el.className = "opt" + (fits ? "" : " disabled") + " t" + o.tier;
      const icon = spriteCanvas(itemSprite(o.id), 5, null);
      el.appendChild(icon);
      const stat = statLine(o.id, def);
      el.insertAdjacentHTML("beforeend", `<div class="oname tier${o.tier}">${def.name}${o.tier > 1 ? " ·" + o.tier : ""}</div>
        <div class="ostat">${stat}</div>
        <div class="oshape">${shapeHtml(def)}</div>
        <div class="badge">${cells} 格</div>`);
      el.onclick = () => {
        if (!fits) { uiSfx("deny"); this.toast("背包塞不下，先丢点东西"); return; }
        const it = g.takeCrateOption(i);
        if (!it) return;
        this.pending = it;
        uiSfx("pick");
        this.renderCrateOpts(g);
        this.renderPending();
        this.renderBag(g);
      };
      box.appendChild(el);
    });
  }

  renderPending() {
    const slot = this.el.pendingSlot;
    if (!this.pending) { slot.classList.add("hide"); return; }
    slot.classList.remove("hide");
    const box = this.el.pendingItem;
    box.innerHTML = "";
    box.className = "pitem t" + this.pending.tier;
    box.appendChild(spriteCanvas(itemSprite(this.pending.id), 3, null));
    box.ondblclick = () => this.autoPlace();
  }

  renderBag(g) {
    this.g = g;
    const bag = g.bag;
    const grid = this.el.bag;
    const cw = 100 / bag.cols, chh = 100 / bag.rows;
    // 图标按格子的实际像素尺寸定倍率：格子大就给大图，否则 10×10 的字符图标在格子里小得看不见
    const rect = grid.getBoundingClientRect();
    const cellPx = rect.width > 0 ? Math.min(rect.width / bag.cols, rect.height / bag.rows) : 60;
    grid.style.aspectRatio = bag.cols + "/" + bag.rows;
    grid.style.backgroundImage =
      `repeating-linear-gradient(to right, transparent 0 ${cw - 0.7}%, #3d3762 ${cw - 0.7}% ${cw}%),` +
      `repeating-linear-gradient(to bottom, transparent 0 ${chh - 0.7}%, #3d3762 ${chh - 0.7}% ${chh}%)`;
    grid.querySelectorAll(".itile").forEach((n) => n.remove());

    for (const it of bag.items) {
      const def = ITEMS[it.id];
      if (!def) continue;
      const b = this.boxOf(it);
      const { x0, y0, w, h } = b;
      const el = document.createElement("div");
      el.className = "itile t" + it.tier + (it.dur <= 0 && def.w ? " dead" : "") + (this.sel === it.uid ? " sel" : "");
      el.style.left = (it.x + x0) * cw + "%";
      el.style.top = (it.y + y0) * chh + "%";
      el.style.width = w * cw + "%";
      el.style.height = h * chh + "%";
      el.dataset.uid = it.uid;
      const minPx = Math.min(w, h) * cellPx;
      const sc = Math.max(2, Math.min(8, Math.floor((minPx * 0.66) / 10)));
      el.appendChild(spriteCanvas(itemSprite(it.id), sc, null));
      const tag = document.createElement("div");
      tag.className = "tl";
      tag.textContent = tierMark(it.tier);
      el.appendChild(tag);
      if (def.w) {
        const d = document.createElement("div");
        d.className = "dur";
        const i = document.createElement("i");
        i.style.width = Math.max(0, Math.min(100, (it.dur / it.maxDur) * 100)) + "%";
        i.style.background = it.dur <= 0 ? "#c96a3a" : (it.dur / it.maxDur < 0.3 ? "#e8c33a" : "#79cf86");
        d.appendChild(i);
        el.appendChild(d);
      }
      if (def.util && def.stack) {
        const c = document.createElement("div");
        c.className = "cnt";
        c.textContent = "x" + it.count;
        el.appendChild(c);
      }
      if (def.mod) {
        const m = document.createElement("div");
        m.className = "modtag";
        m.textContent = "⌁";
        el.appendChild(m);
      }
      grid.appendChild(el);
    }
    this.syncTools();
  }

  syncTools() {
    const g = this.g;
    const it = g && this.sel ? g.bag.items.find((i) => i.uid === this.sel) : null;
    const def = it ? ITEMS[it.id] : null;
    this.el.btnRot.disabled = !it;
    this.el.btnRepair.disabled = !(it && def && def.w && it.dur < it.maxDur && g.partsCount() > 0);
    this.el.btnDiscard.disabled = !it;
    // 手里还攥着空投物品时不能走：必须放进背包（或主动丢掉）
    if (this.el.btnResume) {
      this.el.btnResume.disabled = !!this.pending;
      this.el.btnResume.textContent = this.pending ? "先放下补给" : "继续战斗";
    }
    this.el.btnDiscard.textContent = this.confirmDiscard ? "确认丢弃" : "丢弃";
    this.el.partsN.textContent = g ? g.partsCount() : 0;
    if (g) this.el.bagStats.innerHTML = this.statsHtml(g);
  }

  select(uid) {
    if (this.sel === uid) return;
    this.sel = uid;
    this.confirmDiscard = false;
    this.paintSel();
  }

  /** 只改类名，不重建：重建会把正在拖的那个节点换掉，手指动了物品却不动。 */
  paintSel() {
    for (const el of this.el.bag.querySelectorAll(".itile")) {
      el.classList.toggle("sel", Number(el.dataset.uid) === this.sel);
    }
    this.syncTools();
  }

  /**
   * 把物品挪到 (x,y,rot)——**改锚点必须同时更新格子表**。
   * bag.grid 里存的是物品对象引用，只改 it.x/it.y 会让 validate() 立刻报
   * "grid mismatch"，表现出来的就是"拖了又弹回去 / 转了没反应"。
   */
  tryPlace(it, x, y, rot = it.rot) {
    const bag = this.g.bag;
    if (!bag.canPlace(it.id, x, y, rot, it)) return false;
    const old = { x: it.x, y: it.y, rot: it.rot };
    bag.remove(it);
    bag.attach(it, x, y, rot);
    if (bag.validate()) {
      bag.remove(it);
      bag.attach(it, old.x, old.y, old.rot);
      return false;
    }
    return true;
  }

  rotateSel() {
    const it = this.g && this.sel ? this.g.bag.items.find((i) => i.uid === this.sel) : null;
    if (it) this.rotateItem(it);
  }

  rotateItem(it) {
    const ok = this.fitRotate(it);
    if (!ok) {
      uiSfx("deny");
      this.toast("这里转不开 · 旁边留点空");
      this.shakeTile(it.uid);
      return false;
    }
    uiSfx("rotate");
    this.g.recompute();
    this.renderBag(this.g);
    return true;
  }

  /** 原地旋转：先试原位，再试周围几格；都不行就返回 false。 */
  fitRotate(it) {
    const rot = (it.rot + 1) % 4;
    const tries = [[it.x, it.y]];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [2, 0], [0, 2], [-2, 0], [0, -2]]) {
      tries.push([it.x + dx, it.y + dy]);
    }
    for (const [x, y] of tries) if (this.tryPlace(it, x, y, rot)) return true;
    return false;
  }

  shakeTile(uid) {
    const el = [...this.el.bag.querySelectorAll(".itile")].find((n) => Number(n.dataset.uid) === uid);
    if (!el) return;
    el.classList.remove("shake");
    el.classList.add("shake");
    setTimeout(() => el.classList.remove("shake"), 300);
  }

  repairSel() {
    const g = this.g;
    if (!g || !this.sel) return;
    const it = g.bag.items.find((i) => i.uid === this.sel);
    if (!it) return;
    const before = it.dur;
    g.repair(it);
    if (it.dur > before + 0.01) { uiSfx("pick"); g.recompute(); this.toast("修好了"); }
    else { uiSfx("deny"); this.toast("修不了（没零件或没损坏）"); }
    this.renderBag(g);
  }

  discardSel() {
    const g = this.g;
    if (!g || !this.sel) return;
    if (!this.confirmDiscard) {
      this.confirmDiscard = true;
      uiSfx("click");
      this.syncTools();
      this.toast("再点一次就扔掉");
      return;
    }
    const it = g.bag.items.find((i) => i.uid === this.sel);
    // 丢掉最后一把武器 = 永远打不出伤害、也拿不到下一个空投 = 死局
    if (it && ITEMS[it.id] && ITEMS[it.id].w && !this.pending && g.bag.weapons().length <= 1) {
      uiSfx("deny");
      this.toast("至少留一把武器 · 不然再也打不响");
      return;
    }
    if (it) {
      g.bag.remove(it);
      g.recompute();
      uiSfx("drop");
      this.toast("扔掉了");
    }
    this.sel = null;
    this.confirmDiscard = false;
    this.renderBag(g);
    this.renderCrateOpts(g);
  }

  autoPlace() {
    const g = this.g;
    if (!g || !this.pending) return;
    const spots = g.bag.findSpots(this.pending.id, this.pending.rot);
    if (!spots.length) { uiSfx("deny"); this.toast("没有空位了"); return; }
    // 选最靠上左的位置，保证"自动放"结果稳定可预期
    spots.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    const [x, y] = spots[0];
    g.bag.attach(this.pending, x, y);
    const merged = g.bag.tryMerge(this.pending);
    g.recompute();
    uiSfx("pick");
    if (merged) this.toast("合成！升到 " + merged.tier + " 阶");
    this.pending = null;
    this.renderPending();
    this.renderBag(g);
    this.renderCrateOpts(g);
  }

  dropPending() {
    if (!this.pending) return;
    this.pending = null;
    uiSfx("drop");
    this.renderPending();
    this.renderCrateOpts(this.g);
  }

  // ------------------------------------------------------------ 背包手势
  // 只有三个动作：拖 = 换位（带落点预览）、点一下 = 旋转、拖出背包 = 放回原位。
  onTileDown(e) {
    const el = e.target.closest(".itile");
    if (!el || this.drag) return;
    const g = this.g;
    if (!g || g.state !== "plan") return;
    const it = g.bag.items.find((i) => i.uid === Number(el.dataset.uid));
    if (!it) return;
    const r = el.getBoundingClientRect();
    this.drag = {
      it, el,
      offX: e.clientX - r.left, offY: e.clientY - r.top,
      sx: e.clientX, sy: e.clientY, t0: Date.now(),
      moved: false, ghost: null, out: false, tx: it.x, ty: it.y,
    };
    this.select(it.uid);
    el.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  }

  /** 物品占的格子包围盒（相对锚点）。 */
  boxOf(it) {
    let x0 = 99, y0 = 99, x1 = 0, y1 = 0;
    for (const [cx, cy] of cellsOf(it)) {
      x0 = Math.min(x0, cx); y0 = Math.min(y0, cy);
      x1 = Math.max(x1, cx); y1 = Math.max(y1, cy);
    }
    return { x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }

  onDragMove(e) {
    const d = this.drag;
    if (!d) return;
    if (!d.moved) {
      // 阈值给 9px：小于它的抖动算"点击"，否则手机上很难点中旋转
      if (Math.abs(e.clientX - d.sx) + Math.abs(e.clientY - d.sy) <= 9) return;
      d.moved = true;
      const r = d.el.getBoundingClientRect();
      // 关键：先量尺寸，再挂到 body 上。
      // .screen.plan 有 backdrop-filter，会让 position:fixed 以它为参照系，
      // 面板一滚动，手指位置和元素位置就错开——所以拖拽层必须脱离面板。
      d.el.classList.add("drag");
      d.el.style.width = r.width + "px";
      d.el.style.height = r.height + "px";
      d.el.style.left = "0px";
      d.el.style.top = "0px";
      d.el.style.transform = `translate(${r.left}px,${r.top}px)`;
      document.body.appendChild(d.el);
    }
    d.el.style.transform = `translate(${e.clientX - d.offX}px,${e.clientY - d.offY}px)`;
    this.updateGhost(d, e);
  }

  /** 落点预览：绿色=放得下/能换位，红色=放不下；拖出背包时亮出提示条。 */
  updateGhost(d, e) {
    const g = this.g, bag = g.bag;
    const rect = this.el.bag.getBoundingClientRect();
    const cw = rect.width / bag.cols, chh = rect.height / bag.rows;
    if (!(cw > 0 && chh > 0)) return;
    const px = e.clientX - d.offX, py = e.clientY - d.offY;
    d.tx = Math.round((px - rect.left) / cw);
    d.ty = Math.round((py - rect.top) / chh);
    d.out = e.clientX < rect.left - 24 || e.clientX > rect.right + 24 ||
      e.clientY < rect.top - 24 || e.clientY > rect.bottom + 24;
    const mode = d.out ? null : this.resolveDrop(d.it, d.tx, d.ty);
    d.mode = mode ? mode.kind : null;

    if (!d.ghost) {
      d.ghost = document.createElement("div");
      d.ghost.className = "tghost";
      document.body.appendChild(d.ghost);
    }
    const b = this.boxOf(d.it);
    // 预览框和被拖的元素必须在同一坐标系（视口 fixed + px），否则会和手指对不上
    d.ghost.style.left = rect.left + (d.tx + b.x0) * cw + "px";
    d.ghost.style.top = rect.top + (d.ty + b.y0) * chh + "px";
    d.ghost.style.width = b.w * cw + "px";
    d.ghost.style.height = b.h * chh + "px";
    d.ghost.style.display = d.out ? "none" : "";
    d.ghost.classList.toggle("bad", !d.mode);
    d.ghost.classList.toggle("swap", d.mode === "swap");
    this.el.dropzone.classList.toggle("hide", !d.out);
    if (d.out) this.el.dropzone.textContent = "松手 · 放回原位";
  }

  /** 收尾：预览框与被拖的元素都在 body 上，必须手动摘掉 */
  clearDragEl(d) {
    if (!d) return;
    if (d.ghost) { d.ghost.remove?.(); d.ghost = null; }
    if (d.el) d.el.remove?.();
    this.el.dropzone.classList.add("hide");
  }

  /** 落点能不能放：{"kind":"move"} / {"kind":"swap",other} / null */
  resolveDrop(it, tx, ty) {
    const bag = this.g.bag;
    if (bag.canPlace(it.id, tx, ty, it.rot, it)) return { kind: "move" };
    const other = bag.at(tx, ty);
    if (other && other !== it && this.canSwap(it, other, tx, ty)) return { kind: "swap", other };
    return null;
  }

  /** 目标格被别人占着时，两人交换锚点是否**同时**都合法（必须一起验证，分开验会漏碰撞）。 */
  canSwap(a, b, ax, ay) {
    const st = this.swapSnap(a, b);
    const ok = this.swapRaw(a, b, ax, ay) && !this.g.bag.validate();
    this.swapRestore(st, a, b);
    return ok;
  }

  doSwap(a, b, ax, ay) {
    const st = this.swapSnap(a, b);
    this.swapRaw(a, b, ax, ay);
    if (!this.g.bag.validate()) return true;
    this.swapRestore(st, a, b);
    return false;
  }

  swapSnap(a, b) {
    const bag = this.g.bag;
    return {
      grid: bag.grid.slice(),
      items: bag.items.slice(),
      a: { x: a.x, y: a.y, rot: a.rot },
      b: { x: b.x, y: b.y, rot: b.rot },
    };
  }

  swapRestore(st, a, b) {
    const bag = this.g.bag;
    bag.grid = st.grid;
    bag.items.length = 0;
    for (const it of st.items) bag.items.push(it);
    Object.assign(a, st.a);
    Object.assign(b, st.b);
  }

  swapRaw(a, b, ax, ay) {
    const bag = this.g.bag;
    const sa = { x: a.x, y: a.y };
    bag.remove(a);
    bag.remove(b);
    // attach() 不检查边界/占格，越界写会把格子表写坏，所以每步都先 canPlace
    if (!bag.canPlace(b.id, sa.x, sa.y, b.rot)) return false;
    bag.attach(b, sa.x, sa.y, b.rot);
    if (!bag.canPlace(a.id, ax, ay, a.rot)) return false;
    bag.attach(a, ax, ay, a.rot);
    return bag.validate() === null;
  }

  onDragUp(e) {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    const g = this.g;
    if (!g) return;

    if (!d.moved) {
      // 点一下 = 旋转：把"选中 → 找按钮 → 旋转"压成一步，且可逆、无成本
      if (Date.now() - d.t0 < 700) this.rotateItem(d.it);
      return;
    }

    this.clearDragEl(d);

    if (d.out) {
      uiSfx("drop");
      this.toast("拖出背包不会丢东西 · 要丢请按「丢弃」");
      this.renderBag(g);
      return;
    }
    const res = this.resolveDrop(d.it, d.tx, d.ty);
    if (res && res.kind === "swap" && this.doSwap(d.it, res.other, d.tx, d.ty)) {
      uiSfx("click");
      g.recompute();
      this.renderBag(g);
      return;
    }
    if (res && res.kind === "move" && this.tryPlace(d.it, d.tx, d.ty)) {
      uiSfx("click");
      const merged = g.bag.tryMerge(d.it);
      if (merged) { this.toast("合成！升到 " + merged.tier + " 阶"); uiSfx("pick"); }
      g.recompute();
      this.renderBag(g);
      return;
    }
    uiSfx("deny");
    this.toast(this.whyNot(d.it, d.tx, d.ty));
    this.renderBag(g);
    this.shakeTile(d.it.uid);
  }

  /** 放不下时给一句人话，别让物品默默弹回去。 */
  whyNot(it, tx, ty) {
    const bag = this.g.bag;
    const b = this.boxOf(it);
    if (tx + b.x0 < 0 || ty + b.y0 < 0 || tx + b.x0 + b.w > bag.cols || ty + b.y0 + b.h > bag.rows) {
      return "超出背包边界";
    }
    return "这里被别的东西占着";
  }

  cancelDrag() {
    const d = this.drag;
    this.drag = null;
    this.clearDragEl(d);
    if (this.g) this.renderBag(this.g);
  }

  // ------------------------------------------------------------ 工作台
  renderWorkshop(g) {
    this.g = g;
    this.wsMode = null;
    this.show("workshop");
    this.el.wsHint.textContent = "三选一，带到下一个区";
    this.el.wsTargets.classList.add("hide");
    // 先把手上有什么摆出来，否则"整备/淬火"是盲选
    const list = this.el.wsBag;
    list.innerHTML = "";
    for (const w of g.bag.weapons()) {
      const def = ITEMS[w.id];
      const pct = Math.round((w.dur / w.maxDur) * 100);
      const row = document.createElement("div");
      row.className = "wsline" + (w.dur <= 0 ? " dead" : "");
      row.innerHTML = `<span class="wn tier${w.tier}">${def.name} · ${w.tier} 阶</span>
        <span class="wd">耐久 ${Math.round(w.dur)}/${Math.round(w.maxDur)}（${pct}%）</span>`;
      list.appendChild(row);
    }
    const box = this.el.wsOpts;
    box.innerHTML = "";
    for (const o of g.workshop || []) {
      const el = document.createElement("div");
      el.className = "opt";
      el.innerHTML = `<div class="oname">${o.name}</div><div class="ostat">${o.desc}</div>`;
      el.onclick = () => {
        if (o.key === "temper") { uiSfx("click"); this.pickTemperTarget(g); return; }
        uiSfx("pick");
        (this.hooks.onWorkshop || (() => {}))(o.key, null);
      };
      box.appendChild(el);
    }
  }

  pickTemperTarget(g) {
    this.el.wsHint.textContent = "选一件武器升阶";
    const box = this.el.wsTargets;
    box.innerHTML = "";
    box.classList.remove("hide");
    const ws = g.bag.weapons();
    if (!ws.length) {
      this.el.wsHint.textContent = "三选一，带到下一个区";
      box.classList.add("hide");
      this.toast("手里没有武器可升 · 换一张");
      return;
    }
    for (const w of ws) {
      const def = ITEMS[w.id];
      const row = document.createElement("div");
      row.className = "wsrow";
      row.appendChild(spriteCanvas(itemSprite(w.id), 3, null));
      row.insertAdjacentHTML("beforeend",
        `<div><div class="un tier${w.tier}">${def.name} · ${w.tier} 阶</div>
         <div class="ud">伤害 ${Math.round((w.dps || 0) * 10) / 10} · 耐久 ${Math.round(w.dur)}/${Math.round(w.maxDur)}</div></div>`);
      row.onclick = () => {
        uiSfx("pick");
        (this.hooks.onWorkshop || (() => {}))("temper", w.uid);
      };
      box.appendChild(row);
    }
  }

  // ------------------------------------------------------------ 结算
  renderEnd(g, res, freshUnlocks) {
    this.g = g;
    this.show("end");
    this.el.endTitle.textContent = res.win ? "通关" : "阵亡";
    const total = res.time;
    const items = g.bag.items.filter((i) => ITEMS[i.id].w).length;
    this.el.endBody.innerHTML = `
      <div class="big-stat"><span>到达</span><b>第 ${res.stage} 区 · ${res.zoneName}</b></div>
      <div class="big-stat"><span>存活</span><b>${fmt(total)}</b></div>
      <div class="big-stat"><span>击杀</span><b>${res.kills}</b></div>
      <div class="big-stat"><span>等级 / 武器</span><b>L${res.level} · ${items} 把枪</b></div>
      <div class="big-stat"><span>废料</span><b>+${res.scrap}</b> <span>(总 ${Save.load().scrap})</span></div>
      ${freshUnlocks && freshUnlocks.length ? `<div class="unlocks">已解锁：${freshUnlocks.join("、")}</div>` : ""}
      <div class="note">${
        res.win ? "你把三个区的 Boss 都清了。下一局试试别的构型。"
          : res.stage >= 2 ? "离终点就差一步。注意别在空投后硬撑 —— 背包满的时候先扔。"
          : "被贴脸了？把武器摆成能覆盖背后的形状，或者加一件电池压超载。"}</div>`;
  }
}

function tierMark(tier) {
  return ["", "I", "II", "III", "IV", "V", "VI"][tier] || "";
}

function fmt(sec) {
  const s = Math.max(0, Math.floor(sec));
  return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
}

function shapeHtml(def) {
  const cells = def.cells || [];
  if (!cells.length) return "";
  const w = Math.max(...cells.map((c) => c[0])) + 1;
  const h = Math.max(...cells.map((c) => c[1])) + 1;
  const set = new Set(cells.map((c) => c[0] + "," + c[1]));
  let out = "";
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      out += set.has(x + "," + y) ? '<i style="background:#8a7f6a"></i>' : '<i style="background:transparent"></i>';
    }
  }
  return `<div style="display:grid;grid-template-columns:repeat(${w},1fr);gap:1px">${out}</div>`;
}

function statLine(id, def) {
  if (def.w) {
    const w = def.w;
    const bits = [`伤害 ${w.dmg}`, `射速 ${w.rate}/s`];
    if (w.type === "beam") bits.push("穿透直线");
    if (w.type === "chain") bits.push("连锁 " + (w.chains || 2));
    if (w.type === "cone") bits.push("锥形");
    if (w.type === "aura") bits.push("环绕");
    if (w.blast) bits.push("爆炸");
    if (w.burn) bits.push("点燃");
    return bits.join(" · ");
  }
  if (def.mod) {
    const m = def.mod;
    const bits = [];
    if (m.dmg) bits.push("伤害 +" + Math.round(m.dmg * 100) + "%");
    if (m.rate) bits.push("射速 +" + Math.round(m.rate * 100) + "%");
    if (m.pierce) bits.push("穿透 +" + m.pierce);
    if (m.crit) bits.push("暴击 +" + Math.round(m.crit * 100) + "%");
    if (m.range) bits.push("射程 +" + Math.round(m.range * 100) + "%");
    return "相邻武器：" + bits.join(" / ");
  }
  if (def.util) {
    const u = def.util;
    const bits = [];
    if (u.power) bits.push("电源 +" + u.power);
    if (u.repair) bits.push("修理 " + u.repair + " 件");
    if (u.maxHp) bits.push("最大生命 +" + u.maxHp);
    if (u.magnet) bits.push("拾取 +" + u.magnet);
    if (u.stack) bits.push("可叠 " + u.stack);
    return bits.join(" · ");
  }
  return "";
}
