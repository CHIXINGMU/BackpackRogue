// WebAudio 实时合成音效：不加载任何音频文件，全部用振荡器 + 噪声现场搓。
// 目的是"有反馈"而不是"好听"：每种事件给一个能被记住的音色，
// 同类音效在一帧里只放一次，否则密集战斗会糊成噪音墙。
let ctx = null;
let master = null;
let muted = false;
let frameBudget = 0;
const lastAt = new Map();

export function initAudio() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0.5;
  master.connect(ctx.destination);
  return ctx;
}

export function resumeAudio() {
  if (ctx && ctx.state === "suspended") ctx.resume();
}

export function setMuted(m) {
  muted = m;
  if (master) master.gain.value = m ? 0 : 0.5;
}

export function isMuted() { return muted; }

export function tickAudio() { frameBudget = 4; }

function gate(kind, ms = 45) {
  if (muted || !ctx || frameBudget <= 0) return false;
  const now = ctx.currentTime * 1000;
  const prev = lastAt.get(kind) || -1e9;
  if (now - prev < ms) return false;
  lastAt.set(kind, now);
  frameBudget--;
  return true;
}

function tone(o) {
  const t0 = ctx.currentTime + (o.delay || 0);
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = o.type || "square";
  osc.frequency.setValueAtTime(o.f, t0);
  if (o.f2) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.f2), t0 + o.dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(o.gain ?? 0.12, t0 + (o.attack ?? 0.006));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
  osc.connect(g);
  const pan = o.pan ?? 0;
  if (pan && ctx.createStereoPanner) {
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    g.connect(p);
    p.connect(master);
  } else {
    g.connect(master);
  }
  osc.start(t0);
  osc.stop(t0 + o.dur + 0.02);
}

function noise(o) {
  const t0 = ctx.currentTime + (o.delay || 0);
  const dur = o.dur ?? 0.12;
  const n = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** (o.decay ?? 2);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const flt = ctx.createBiquadFilter();
  flt.type = o.filter || "bandpass";
  flt.frequency.setValueAtTime(o.hz || 900, t0);
  if (o.hz2) flt.frequency.exponentialRampToValueAtTime(Math.max(40, o.hz2), t0 + dur);
  flt.Q.value = o.q ?? 1.2;
  const g = ctx.createGain();
  g.gain.value = o.gain ?? 0.16;
  src.connect(flt);
  flt.connect(g);
  g.connect(master);
  src.start(t0);
}

/** 把 game 事件翻译成音效（和 fxmap 同源，但独立判断，避免画面/声音互相牵制）。 */
export function sfxEvent(e) {
  if (!ctx) return;
  switch (e.t) {
    case "hit":
      if (!gate(e.crit ? "crit" : "hit", 40)) return;
      noise({ dur: e.crit ? 0.16 : 0.07, gain: e.crit ? 0.2 : 0.1, hz: e.crit ? 1600 : 2400, hz2: 300, decay: 2.5 });
      if (e.crit) tone({ f: 220, f2: 90, dur: 0.16, type: "square", gain: 0.1 });
      break;
    case "shoot":
      if (!gate("shoot-" + (e.id || "x"), 55)) return;
      if (e.id === "railgun") tone({ f: 880, f2: 120, dur: 0.22, type: "sawtooth", gain: 0.14 });
      else if (e.id === "shotgun") noise({ dur: 0.14, gain: 0.16, hz: 700, hz2: 200 });
      else if (e.id === "pipe") noise({ dur: 0.09, gain: 0.1, hz: 400, hz2: 160 });
      else noise({ dur: 0.06, gain: 0.07, hz: 1800, hz2: 900 });
      break;
    case "swing":
      noise({ dur: 0.12, gain: 0.1, hz: 500, hz2: 260, filter: "lowpass", q: 0.7 });
      break;
    case "boom":
      if (!gate("boom", 70)) return;
      noise({ dur: e.big ? 0.5 : 0.28, gain: e.big ? 0.3 : 0.18, hz: 420, hz2: 60, filter: "lowpass", q: 0.8, decay: 1.6 });
      tone({ f: 120, f2: 40, dur: e.big ? 0.4 : 0.22, type: "triangle", gain: 0.16 });
      break;
    case "slam":
    case "crate-land":
      noise({ dur: 0.4, gain: 0.22, hz: 260, hz2: 50, filter: "lowpass", q: 0.8 });
      tone({ f: 90, f2: 38, dur: 0.35, type: "sine", gain: 0.22 });
      break;
    case "hurt":
      if (!gate("hurt", 90)) return;
      tone({ f: 300, f2: 70, dur: 0.22, type: "sawtooth", gain: 0.16 });
      noise({ dur: 0.18, gain: 0.12, hz: 600, hz2: 120, filter: "lowpass" });
      break;
    case "kill":
      tone({ f: 520, f2: 260, dur: 0.1, type: "square", gain: 0.05 });
      break;
    case "pickup":
      if (!gate("pickup", 30)) return;
      tone({ f: e.kind === "parts" ? 900 : 1180, f2: e.kind === "parts" ? 1300 : 1500, dur: 0.06, type: "square", gain: 0.05 });
      break;
    case "heal":
      tone({ f: 660, f2: 990, dur: 0.16, type: "sine", gain: 0.08 });
      break;
    case "levelup":
      tone({ f: 523, dur: 0.1, type: "square", gain: 0.1 });
      tone({ f: 784, dur: 0.12, type: "square", gain: 0.1, delay: 0.09 });
      tone({ f: 1046, dur: 0.2, type: "square", gain: 0.09, delay: 0.19 });
      break;
    case "plan-open":
      tone({ f: 180, f2: 90, dur: 0.4, type: "triangle", gain: 0.12 });
      break;
    case "plan-close":
      tone({ f: 340, f2: 680, dur: 0.16, type: "triangle", gain: 0.09 });
      break;
    case "boss":
      tone({ f: 70, f2: 46, dur: 1.1, type: "sawtooth", gain: 0.18 });
      noise({ dur: 0.9, gain: 0.12, hz: 200, hz2: 60, filter: "lowpass" });
      break;
    case "boss-dead":
    case "win":
      tone({ f: 523, dur: 0.16, type: "square", gain: 0.11 });
      tone({ f: 659, dur: 0.16, type: "square", gain: 0.11, delay: 0.14 });
      tone({ f: 784, dur: 0.3, type: "square", gain: 0.11, delay: 0.28 });
      break;
    case "lose":
      tone({ f: 330, f2: 110, dur: 0.9, type: "sawtooth", gain: 0.14 });
      break;
    case "workshop":
    case "temper":
    case "repair":
    case "repair-all":
      tone({ f: 700, f2: 1100, dur: 0.14, type: "square", gain: 0.08 });
      break;
    case "phase-start":
      noise({ dur: 0.6, gain: 0.14, hz: 300, hz2: 900, filter: "bandpass" });
      break;
    case "break":
      noise({ dur: 0.3, gain: 0.16, hz: 900, hz2: 120, decay: 3 });
      break;
    default:
      break;
  }
}

/** UI 用的小音效。 */
export function uiSfx(kind) {
  if (!ctx || muted) return;
  if (kind === "click") tone({ f: 720, dur: 0.04, type: "square", gain: 0.05 });
  else if (kind === "pick") tone({ f: 880, f2: 1320, dur: 0.09, type: "square", gain: 0.07 });
  else if (kind === "deny") tone({ f: 200, f2: 140, dur: 0.14, type: "square", gain: 0.08 });
  else if (kind === "rotate") tone({ f: 1200, dur: 0.03, type: "square", gain: 0.04 });
  else if (kind === "drop") noise({ dur: 0.1, gain: 0.08, hz: 500, hz2: 200 });
}
