'use strict';

/**
 * 埋点与漏斗统计
 *
 * 复盘报告（marketing/reports/2026-11-28-首日放量复盘.md）指出的三个口径问题：
 *   1. 日切用 UTC，本地「昨天」不在看板上 → 改用 Asia/Shanghai 自然日
 *   2. flush 覆盖整个快照，服务重启后当天数字回退 → 改成 append-only 事件日志，启动时重放
 *   3. 「开始播放」没有前置条件，漏斗出现 212.5% → 只在双方片源就绪后才算
 *
 * 另外补了来源归因（referrer / UTM），回答「这些房间从哪来」。
 */

const fs = require('node:fs');
const path = require('node:path');

const DATA_DIR = process.env.STATS_DIR || path.join(__dirname, '..', 'data');
const TIME_ZONE = process.env.STATS_TZ || 'Asia/Shanghai';
const FLUSH_MS = 30 * 1000;
const PLAY_DEEP_SECONDS = 600;

const dayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** 本地自然日（YYYY-MM-DD），不是 UTC 日。 */
function localDay(date = new Date()) {
  return dayFormatter.format(date);
}


/* ---------------- 内存状态 ---------------- */

let day = localDay();
let counts = new Map();
let rooms = new Map();
const pending = [];

function roomEntry(roomId) {
  let entry = rooms.get(roomId);
  if (!entry) {
    entry = { joined: 0, sourced: 0, played: false, activated: false, platforms: new Set(), source: '' };
    rooms.set(roomId, entry);
  }
  return entry;
}

function bump(key, amount = 1) {
  counts.set(key, (counts.get(key) || 0) + amount);
}

/** 记录一个事件：进内存、进待落盘队列。 */
function record(event, roomId = '', meta = {}) {
  const at = Date.now();
  bump(event);
  if (meta.platform) bump(`${event}:${meta.platform}`);
  pending.push({ t: at, ev: event, room: roomId, ...(Object.keys(meta).length ? { meta } : {}) });
}

/* ---------------- 对外接口（与调用方保持一致） ---------------- */

function track(event, meta = {}) {
  record(event, '', meta);
}

function trackRoomCreated(roomId, meta = {}) {
  record('room_created', roomId, meta);
  const entry = roomEntry(roomId);
  if (meta.source) entry.source = String(meta.source).slice(0, 60);
  return roomId;
}

function trackJoin(roomId) {
  const entry = roomEntry(roomId);
  const first = entry.joined === 0;
  entry.joined += 1;
  record('room_join', roomId);
  if (entry.joined === 2 && first) record('room_two_seats', roomId);
  else if (entry.joined === 2) {
    // 第二个人重新入座：单独计数，不再重复累加 room_two_seats
    record('room_reseat', roomId);
  }
}

function trackSource(roomId, platform) {
  const entry = roomEntry(roomId);
  entry.sourced += 1;
  if (platform) entry.platforms.add(platform);
  record('source_ready', roomId, platform ? { platform } : {});
  if (entry.sourced === 2) record('room_both_sources', roomId);
}

/**
 * 「开始播放」只在双方片源就绪后才计入 —— 否则房主单人试播也会计数，
 * 漏斗会出现后一步比前一步大的情况（报告 2.3）。
 */
function trackPlay(roomId) {
  const entry = roomEntry(roomId);
  if (entry.sourced < 2) return false;
  if (entry.played) return true;
  entry.played = true;
  record('room_played', roomId);
  return true;
}

function trackProgress(roomId, position) {
  const entry = roomEntry(roomId);
  if (entry.sourced < 2) return;
  trackPlay(roomId);
  if (entry.activated) return;
  if (position >= PLAY_DEEP_SECONDS) {
    entry.activated = true;
    record('room_activated', roomId);
  }
}

/* ---------------- 归因 ---------------- */

/** 归一化来源：优先 utm_source，其次 referrer 域名，再次 direct。 */
function cleanSource(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return '';
  if (/^[a-z0-9._-]{1,40}$/.test(raw)) return raw;
  try {
    const host = new URL(raw).hostname.replace(/^www\./, '');
    return host.split('.')[0].slice(0, 40);
  } catch {
    return raw.replace(/[^a-z0-9._-]/g, '').slice(0, 40);
  }
}

/* ---------------- 落盘：append-only ---------------- */

function filePath(forDay = day) {
  return path.join(DATA_DIR, `events-${forDay}.jsonl`);
}

function flush() {
  if (!pending.length) return;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const lines = pending.splice(0, pending.length).map((item) => JSON.stringify(item)).join('\n');
    fs.appendFileSync(filePath(), `${lines}\n`, 'utf8');
  } catch {
    // 落盘失败不能影响服务；未写成功的记录已经出队，宁可少记
  }
}

/** 启动时重放当天日志，避免重启后数字归零。 */
function replay() {
  const file = filePath();
  if (!fs.existsSync(file)) return;
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return;
  }
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let item;
    try {
      item = JSON.parse(line);
    } catch {
      continue;
    }
    if (!item || !item.ev) continue;
    applyEvent(item.ev, item.room || '', item.meta || {});
  }
}

function applyEvent(event, roomId, meta) {
  bump(event);
  if (meta.platform) bump(`${event}:${meta.platform}`);
  if (!roomId) return;
  const entry = roomEntry(roomId);
  if (event === 'room_join') entry.joined += 1;
  else if (event === 'room_two_seats') entry.joined = Math.max(entry.joined, 2);
  else if (event === 'source_ready') {
    entry.sourced += 1;
    if (meta.platform) entry.platforms.add(meta.platform);
  } else if (event === 'room_played') entry.played = true;
  else if (event === 'room_activated') {
    entry.activated = true;
    entry.played = true;
  } else if (event === 'room_created' && meta.source) {
    entry.source = String(meta.source).slice(0, 60);
  }
}

function rollDay() {
  const now = localDay();
  if (now === day) return;
  flush();
  day = now;
  counts = new Map();
  rooms = new Map();
}

/* ---------------- 快照 ---------------- */

function snapshot() {
  const list = [...rooms.values()];
  const pct = (value, base) => (base > 0 ? Math.round((value / base) * 1000) / 10 : 0);

  const created = list.length;
  const twoSeats = list.filter((room) => room.joined >= 2).length;
  const bothSources = list.filter((room) => room.sourced >= 2).length;
  const played = list.filter((room) => room.played).length;
  const activated = list.filter((room) => room.activated).length;

  const platforms = {};
  for (const room of list) {
    for (const platform of room.platforms) platforms[platform] = (platforms[platform] || 0) + 1;
  }

  const bySource = {};
  for (const room of list) {
    const key = room.source || 'direct';
    const entry = bySource[key] || { created: 0, twoSeats: 0, bothSources: 0, activated: 0 };
    entry.created += 1;
    if (room.joined >= 2) entry.twoSeats += 1;
    if (room.sourced >= 2) entry.bothSources += 1;
    if (room.activated) entry.activated += 1;
    bySource[key] = entry;
  }

  const start = new Date(`${day}T00:00:00`);
  const label = `${day} 00:00 – 24:00（${TIME_ZONE}）`;

  return {
    day,
    dayLabel: label,
    timeZone: TIME_ZONE,
    generatedAt: Date.now(),
    windowStart: start.getTime(),
    events: Object.fromEntries([...counts.entries()].sort((a, b) => b[1] - a[1])),
    platforms,
    sources: bySource,
    funnel: {
      created,
      twoSeats,
      bothSources,
      played,
      activated,
      seatRate: pct(twoSeats, created),
      sourceRate: pct(bothSources, twoSeats),
      playRate: pct(played, bothSources),
      activationRate: pct(activated, played),
      overallActivation: pct(activated, created),
    },
  };
}

/* ---------------- 生命周期 ---------------- */

replay();

const timer = setInterval(() => {
  rollDay();
  flush();
}, FLUSH_MS);
timer.unref();

process.on('exit', flush);

module.exports = {
  track,
  trackRoomCreated,
  trackJoin,
  trackSource,
  trackPlay,
  trackProgress,
  snapshot,
  flush,
  localDay,
  cleanSource,
};
