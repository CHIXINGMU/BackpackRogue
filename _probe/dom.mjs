// 极简 DOM 桩：只为在 node 里跑 main.js 做冒烟测试，不是浏览器实现。
// 支持：getElementById（id 从 index.html 里抓）、createElement、classList、style、
// appendChild、innerHTML、addEventListener、getBoundingClientRect、canvas 2d 空实现。
import fs from "node:fs";
import path from "node:path";

class ClassList {
  constructor(el) { this.el = el; this.set = new Set(); }
  add(...c) { for (const x of c) this.set.add(x); this.el.className = [...this.set].join(" "); }
  remove(...c) { for (const x of c) this.set.delete(x); this.el.className = [...this.set].join(" "); }
  toggle(c, on) {
    const want = on === undefined ? !this.set.has(c) : !!on;
    if (want) this.add(c); else this.remove(c);
    return want;
  }
  contains(c) { return this.set.has(c); }
}

function stubCtx() {
  return {
    imageSmoothingEnabled: false,
    fillStyle: "#000",
    createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    putImageData() {},
    drawImage() {},
    fillRect() {},
    clearRect() {},
  };
}

export class El {
  constructor(tag, id) {
    this.tagName = (tag || "div").toUpperCase();
    this.id = id || "";
    this.children = [];
    this.classList = new ClassList(this);
    this._cls = "";
    this.style = new Proxy({}, { set: (t, k, v) => { t[k] = v; return true; }, get: (t, k) => t[k] });
    this.dataset = {};
    this._html = "";
    this.textContent = "";
    this.onclick = null;
    this.ondblclick = null;
    this.disabled = false;
    this.listeners = {};
    this.width = 0; this.height = 0;
  }
  // className 与 classList 必须双向同步：代码里两种写法都有
  get className() { return this._cls; }
  set className(v) {
    this._cls = String(v == null ? "" : v);
    this.classList.set = new Set(this._cls.split(/\s+/).filter(Boolean));
  }
  get className_() { return this.className; }
  set innerHTML(v) { this._html = v; this.children = []; }
  get innerHTML() { return this._html; }
  appendChild(c) { c.parent = this; this.children.push(c); return c; }
  removeChild(c) { this.children = this.children.filter((x) => x !== c); }
  remove() { if (this.parent) this.parent.removeChild(this); }
  insertAdjacentHTML(pos, html) { this._html += html; }
  addEventListener(t, fn) { (this.listeners[t] ||= []).push(fn); }
  removeEventListener() {}
  setPointerCapture() {}
  releasePointerCapture() {}
  querySelectorAll(sel) {
    const out = [];
    const want = sel.replace(/^\./, "");
    const walk = (n) => {
      for (const c of n.children) {
        if (sel.startsWith(".") && c.classList.contains(want)) out.push(c);
        else if (c.tagName === sel.toUpperCase()) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  closest(sel) {
    let n = this;
    const want = sel.replace(/^\./, "");
    while (n) { if (n.classList.contains(want)) return n; n = n.parent; }
    return null;
  }
  getBoundingClientRect() {
    // 假布局：给 #bag 和 .itile 真几何，否则拖拽的格子数学会退化成除法 0。
    // bag 固定在 (20,300) 处、250×300；itile 的 left/top/width/height 是百分比。
    if (this.id === "bag" || this.__isBag) {
      const r = { left: 20, top: 300, width: 250, height: 300 };
      return { ...r, right: r.left + r.width, bottom: r.top + r.height };
    }
    if (this.classList.contains("itile")) {
      const bagEl = this.parent ? this.parent : registry.get("bag");
      const br = bagEl ? bagEl.getBoundingClientRect() : { left: 20, top: 300, width: 250, height: 300 };
      const num = (v) => parseFloat(String(v || "0")) || 0;
      const left = br.left + num(this.style.left) / 100 * br.width;
      const top = br.top + num(this.style.top) / 100 * br.height;
      const width = num(this.style.width) / 100 * br.width;
      const height = num(this.style.height) / 100 * br.height;
      return { left, top, width, height, right: left + width, bottom: top + height };
    }
    const w = this === stageEl ? 240 : (this._w ?? 240);
    const h = this === stageEl ? 480 : (this._h ?? 480);
    return { left: 0, top: 0, right: w, bottom: h, width: w, height: h };
  }
  getContext() { return this._ctx || (this._ctx = stubCtx()); }
  focus() {}
  click() { if (this.onclick) this.onclick({ target: this, preventDefault() {} }); }
}

const registry = new Map();
let stageEl = null;

export function installDOM(root = process.cwd()) {
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const ids = [...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]);
  for (const id of ids) registry.set(id, new El("div", id));
  stageEl = registry.get("stage");
  const canvas = registry.get("cv");
  canvas.width = 240; canvas.height = 480;

  const doc = {
    documentElement: new El("html"),
    body: new El("body"),
    getElementById: (id) => registry.get(id) || null,
    createElement: (tag) => {
      const el = new El(tag);
      el.parent = null;
      return el;
    },
    addEventListener(t, fn) { (this._l ||= {})[t] = fn; },
    querySelector: (s) => registry.get(s.replace(/^#/, "")) || null,
    querySelectorAll: () => [],
    hidden: false,
  };
  doc.documentElement.style.setProperty = () => {};

  const store = new Map();
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };

  let rafCb = null;
  let vt = Date.now();
  const winListeners = {};
  const win = {
    addEventListener(t, fn) { (winListeners[t] ||= []).push(fn); },
    removeEventListener() {},
    requestAnimationFrame: (cb) => { rafCb = cb; return 1; },
    cancelAnimationFrame() {},
    ResizeObserver: class { constructor(cb) { this.cb = cb; } observe() {} disconnect() {} },
    performance: { now: () => Date.now() },
    localStorage,
    innerWidth: 390,
    innerHeight: 844,
    devicePixelRatio: 2,
  };

  globalThis.window = win;
  globalThis.location = { search: "", href: "http://localhost/", hash: "" };
  globalThis.document = doc;
  globalThis.localStorage = localStorage;
  globalThis.performance = win.performance;
  globalThis.requestAnimationFrame = win.requestAnimationFrame;
  globalThis.cancelAnimationFrame = win.cancelAnimationFrame;
  globalThis.ResizeObserver = win.ResizeObserver;
  // node 24 的 navigator 是只读 getter，用 defineProperty 覆盖
  try {
    Object.defineProperty(globalThis, "navigator", {
      value: { userAgent: "node", maxTouchPoints: 1 }, configurable: true, writable: true,
    });
  } catch (e) { /* 覆盖不了就算了，没有代码依赖它 */ }

  return {
    registry, doc, win, stageEl,
    /** 触发挂在 window 上的事件（pointermove/pointerup 之类） */
    emitWin(type, ev) {
      for (const fn of winListeners[type] || []) fn(ev);
    },
    /** 手动推进 n 帧，每帧 dtms 毫秒 */
    step(n = 1, dtms = 16.7) {
      for (let i = 0; i < n; i++) {
        if (!rafCb) throw new Error("no RAF callback registered");
        const cb = rafCb; rafCb = null;
        vt += dtms;
        cb(vt);
      }
    },
    get rafArmed() { return !!rafCb; },
  };
}

export function el(id) { return registry.get(id); }
