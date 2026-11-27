// 局外存档：废料、解锁、最好成绩、选的角色。
// 只做"解锁 / 轻微数值"两层，避免变成刷子游戏：数值强化最多 3 级，且第一局就能通关。
const KEY = "backpackrogue.save.v1";

const DEFAULT = {
  scrap: 0,
  unlocked: [],          // 已解锁的解锁项 id
  char: "scavenger",     // 默认角色
  best: { stage: 0, kills: 0, level: 0, time: 0, win: false },
  runs: 0,
  seen: {},              // 已看过的提示 / 教程
};

let cache = null;

export function load() {
  if (cache) return cache;
  let raw = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch (e) {
    raw = null; // 隐私模式 / file:// 下会抛
  }
  if (raw) {
    try {
      const o = JSON.parse(raw);
      cache = { ...DEFAULT, ...o, best: { ...DEFAULT.best, ...(o.best || {}) } };
      if (!Array.isArray(cache.unlocked)) cache.unlocked = [];
      if (!cache.seen || typeof cache.seen !== "object") cache.seen = {};
      return cache;
    } catch (e) {
      // 存档坏了就当没有，不要卡住玩家
    }
  }
  cache = JSON.parse(JSON.stringify(DEFAULT));
  return cache;
}

export function flush() {
  if (!cache) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch (e) {
    /* 存不下就算了，不影响游戏 */
  }
}

export function isUnlocked(id) {
  return load().unlocked.includes(id);
}

export function spend(n) {
  const s = load();
  if (s.scrap < n) return false;
  s.scrap -= n;
  flush();
  return true;
}

export function unlock(id, cost) {
  const s = load();
  if (s.unlocked.includes(id)) return true;
  if (s.scrap < cost) return false;
  s.scrap -= cost;
  s.unlocked.push(id);
  flush();
  return true;
}

export function addScrap(n) {
  const s = load();
  s.scrap = Math.max(0, s.scrap + n);
  flush();
  return s.scrap;
}

/** 结算：写入最好成绩与废料。重置流程由 UI 控制。 */
export function settle(res) {
  const s = load();
  s.runs++;
  s.scrap += res.scrap;
  if (res.win) s.best.win = true;
  if (res.stage > s.best.stage) s.best.stage = res.stage;
  if (res.kills > s.best.kills) s.best.kills = res.kills;
  if (res.level > s.best.level) s.best.level = res.level;
  if (res.time > s.best.time) s.best.time = res.time;
  flush();
  return s;
}

export function markSeen(id) {
  const s = load();
  if (s.seen[id]) return false;
  s.seen[id] = 1;
  flush();
  return true;
}

export function hasSeen(id) {
  return !!load().seen[id];
}
