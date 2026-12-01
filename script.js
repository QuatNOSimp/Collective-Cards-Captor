"use strict";

/* ---------- Tiện ích ---------- */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const nfInt = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });
const nfCompact = new Intl.NumberFormat("vi-VN", {
  notation: "compact",
  maximumFractionDigits: 2,
});
const fmt = (n) => {
  n = Math.floor(Number(n) || 0);
  return Math.abs(n) >= 1e6 ? nfCompact.format(n) : nfInt.format(n);
};
const fmtRate = (n) => {
  n = Number(n) || 0;
  if (n >= 1e6) return nfCompact.format(n);
  if (n >= 100) return nfInt.format(Math.round(n));
  return n.toLocaleString("vi-VN", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 5,
  });
};
function hexToHue(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  if (!m) return 200;
  const n = parseInt(m[1], 16),
    r = ((n >> 16) & 255) / 255,
    g = ((n >> 8) & 255) / 255,
    b = (n & 255) / 255;
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    d = max - min;
  if (!d) return 200;
  let h;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return Math.round((h * 60 + 360) % 360);
}
function shade(hex, amt) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  if (!m) return "#2ee6c8";
  const n = parseInt(m[1], 16);
  let r = (n >> 16) & 255,
    g = (n >> 8) & 255,
    b = n & 255;
  const t = amt < 0 ? 0 : 255,
    p = Math.abs(amt);
  r = Math.round((t - r) * p + r);
  g = Math.round((t - g) * p + g);
  b = Math.round((t - b) * p + b);
  return "#" + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
}
function rgbaHex(hex, a) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  if (!m) return `rgba(46,230,200,${a})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/* ---------- Trạng thái toàn cục (một nguồn dữ liệu) ---------- */
let CFG = null;
let state = null;
const DB = { packs: {}, chars: {}, byPack: {}, rarities: [] };
const ui = {
  view: "lobby",
  spread: 0,
  busy: false,
  busyFlip: false,
  revealAt: 0,
  questDone: new Set(),
  openNotified: new Set(),
  saveWarned: false,
  upgChar: null,
  gradeSpinning: false,
  gradeReel: null,
};
const SAVE_VERSION = 1;
const MAX_TICK_SECONDS = 3600;

/* ---------- Mua lẻ pack & hàng chờ khai mở ---------- */
const SHOP_PRICE_MULT = 1.1;
const MAX_OPENING = 6;
const OPEN_SECONDS = {
  ha_cap: 30,
  cong_chua: 120,
  tien_tran: 180,
  hoang_hau: 300,
  phu_thuy: 360,
  thanh_yen: 600,
  thien_than: 720,
  ac_quy: 840,
};
const RELIC_PRICE = {
  ha_cap: 2,
  cong_chua: 3,
  tien_tran: 4,
  hoang_hau: 6,
  phu_thuy: 7,
  thanh_yen: 11,
  thien_than: 12,
  ac_quy: 13,
};
const GRADES = [
  { id: "F", mult: 1, weight: 33.9, color: "#9aa7b8" },
  { id: "E", mult: 1.2, weight: 24, color: "#cdd6e4" },
  { id: "D", mult: 1.45, weight: 16, color: "#57c7a3" },
  { id: "C", mult: 1.75, weight: 10, color: "#35d98b" },
  { id: "B", mult: 2.1, weight: 6.5, color: "#7fd4ff" },
  { id: "A", mult: 3, weight: 4.2, color: "#6ea8ff" },
  { id: "S", mult: 4, weight: 2.5, color: "#f5c542" },
  { id: "SS", mult: 5.5, weight: 1.4, color: "#ffd76a" },
  { id: "SSS", mult: 6.25, weight: 0.75, color: "#ff9d47" },
  { id: "X", mult: 7.8, weight: 0.4, color: "#ff8fb8" },
  { id: "XX", mult: 8.5, weight: 0.2, color: "#ff5f7a" },
  { id: "Z", mult: 11, weight: 0.1, color: "#e879f9" },
  { id: "ZZ", mult: 15, weight: 0.05, color: "#ffe9a8" },
];
const GRADE_MAX = GRADES.length - 1;
const GRADE_PITY = 10;
const gradeOf = (entry) =>
  clamp(Math.floor(Number(entry?.grade) || 0), 0, GRADE_MAX);
const pityOf = (entry) =>
  clamp(Math.floor(Number(entry?.gradePity) || 0), 0, GRADE_PITY - 1);
const gradeChip = (g) =>
  `<span class="grade-chip" style="--gc:${GRADES[g].color}" title="Phẩm chữ ${GRADES[g].id} · hệ số sản xuất ×${GRADES[g].mult}">${GRADES[g].id}</span>`;
const gradeRollCost = (char, g) =>
  Math.round(DB.packs[char.packId].basePrice * 0.5 * Math.pow(1.9, g));
const rollGradeIdx = () =>
  weightedPick(
    GRADES.map((_, i) => i),
    (i) => GRADES[i].weight,
  );
const relicPriceFor = (packId) =>
  Math.max(1, Math.floor(RELIC_PRICE[packId] ?? 5));

const SKIP_SECONDS_PER_RC = 60;
const skipCostFor = (o) => {
  const leftSec = Math.max(0, (o.readyAt - Date.now()) / 1000);
  if (leftSec <= 0) return 0;
  return Math.max(1, Math.ceil(leftSec / SKIP_SECONDS_PER_RC));
};
const skipAllCost = () => state.opening.reduce((s, o) => s + skipCostFor(o), 0);
const openSecondsFor = (packId) => OPEN_SECONDS[packId] ?? 60;
const singlePriceFor = (packId) =>
  Math.round(priceFor(packId) * SHOP_PRICE_MULT);
const fmtOpenTime = (sec) =>
  sec >= 60
    ? `${Math.floor(sec / 60)} phút${sec % 60 ? ` ${sec % 60} giây` : ""}`
    : `${sec} giây`;
const fmtCountdown = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

let packArtUid = 0;
const PACK_EMBLEMS = {
  ha_cap: (id, c, light, dark) => `
    <path d="M52 22 C66 32 68 52 56 70 C52 76 46 77 43 72 C34 58 38 34 52 22 Z" fill="url(#${id}g)" stroke="${light}" stroke-width="1.4"/>
    <path d="M52 26 C54 42 54 58 49 73" fill="none" stroke="${dark}" stroke-width="1.6" stroke-linecap="round"/>
    <path d="M53 34 L44 39 M54 42 L43 48 M54 50 L44 56 M53 58 L46 63 M53 34 L60 39 M54 42 L62 48 M54 50 L61 55" stroke="rgba(255,255,255,0.5)" stroke-width="1.1" stroke-linecap="round"/>
    <circle cx="52" cy="22" r="2" fill="#fff"/>`,
  cong_chua: (id, c, light, dark) => `
    <path d="M30 62 C34 50 40 48 44 56 C46 44 48 38 50 32 C52 38 54 44 56 56 C60 48 66 50 68 62 Q50 70 30 62 Z" fill="url(#${id}g)" stroke="${light}" stroke-width="1.4"/>
    <path d="M31 63 Q50 71 69 63 L67 69 Q50 76 33 69 Z" fill="url(#${id}m)" stroke="#a5762a" stroke-width="1"/>
    <path d="M50 55 C46.5 50.5 43 50.5 43 47 C43 44.4 46 43.6 47.8 45.6 L50 48 L52.2 45.6 C54 43.6 57 44.4 57 47 C57 50.5 53.5 50.5 50 55 Z" fill="url(#${id}m)" stroke="${dark}" stroke-width="0.8"/>
    <circle cx="38" cy="58" r="2.2" fill="#fff" opacity="0.9"/>
    <circle cx="62" cy="58" r="2.2" fill="#fff" opacity="0.9"/>
    <circle cx="50" cy="30" r="2.4" fill="#fff"/>
    <circle cx="41" cy="67" r="1.3" fill="${dark}"/><circle cx="50" cy="69" r="1.5" fill="${dark}"/><circle cx="59" cy="67" r="1.3" fill="${dark}"/>`,

  tien_tran: (id, c, light, dark) => `
      <path d="M50 20 Q30 40 35 60 Q40 75 50 78 Q60 75 65 60 Q70 40 50 20 Z"
        fill="url(#${id}g)" stroke="${light}" stroke-width="1.4"/>
      <path d="M50 28 Q42 45 45 62 M50 28 Q58 45 55 62"
        fill="none" stroke="${dark}" stroke-width="1.2" stroke-linecap="round"/>
      <circle cx="50" cy="50" r="3" fill="#fff" opacity="0.9"/>
      <circle cx="38" cy="42" r="1.5" fill="${light}"/>
      <circle cx="62" cy="42" r="1.5" fill="${light}"/>`,

  hoang_hau: (id, c, light, dark) => `
    <path d="M28 60 L32 40 L42 52 L50 32 L58 52 L68 40 L72 60 Q50 68 28 60 Z" fill="url(#${id}g)" stroke="${light}" stroke-width="1.4"/>
    <path d="M28 60 Q50 68 72 60 L70 68 Q50 75 30 68 Z" fill="url(#${id}m)" stroke="#a5762a" stroke-width="1"/>
    <circle cx="32" cy="38" r="3" fill="url(#${id}m)" stroke="#a5762a" stroke-width="0.8"/>
    <circle cx="50" cy="30" r="3.5" fill="url(#${id}m)" stroke="#a5762a" stroke-width="0.8"/>
    <circle cx="68" cy="38" r="3" fill="url(#${id}m)" stroke="#a5762a" stroke-width="0.8"/>
    <rect x="46.5" y="48.5" width="7" height="7" transform="rotate(45 50 52)" fill="#fff" opacity="0.92"/>
    <circle cx="40" cy="66" r="1.6" fill="${dark}"/><circle cx="50" cy="68" r="1.9" fill="${dark}"/><circle cx="60" cy="66" r="1.6" fill="${dark}"/>`,

  phu_thuy: (id, c, light, dark) => `
    <path d="M30 65 L50 25 L70 65 Z" fill="url(#${id}g)" stroke="${light}" stroke-width="1.4"/>
    <ellipse cx="50" cy="66" rx="24" ry="5" fill="url(#${id}m)" stroke="${dark}" stroke-width="1"/>
    <circle cx="50" cy="50" r="3" fill="#fff"/>
    <path d="M44 58 L56 58" stroke="${dark}" stroke-width="1.2"/>`,
  thien_than: (id, c, light, dark) => `
  <circle cx="50" cy="50" r="18" fill="url(#${id}g)" stroke="${light}" stroke-width="1.4"/>
  <path d="M28 50 Q20 35 30 30 Q40 28 42 40 M72 50 Q80 35 70 30 Q60 28 58 40"
        fill="none" stroke="${light}" stroke-width="1.6" stroke-linecap="round"/>
  <circle cx="50" cy="28" r="6" fill="none" stroke="${light}" stroke-width="1.4"/>
  <circle cx="50" cy="50" r="3" fill="#fff"/>`,

  ac_quy: (id, c, light, dark) => `
  <path d="M35 35 L42 28 M65 35 L58 28" stroke="${dark}" stroke-width="2.5" stroke-linecap="round"/>
  <circle cx="50" cy="52" r="20" fill="url(#${id}g)" stroke="${light}" stroke-width="1.4"/>
  <circle cx="43" cy="48" r="3" fill="${dark}"/>
  <circle cx="57" cy="48" r="3" fill="${dark}"/>
  <path d="M42 60 Q50 65 58 60" fill="none" stroke="${dark}" stroke-width="1.6" stroke-linecap="round"/>`,

  thanh_yen: (id, c, light, dark) => {
    const petals = Array.from(
      { length: 8 },
      (_, i) =>
        `<path d="M50 15 C53.5 20 53.5 26 50 29.5 C46.5 26 46.5 20 50 15 Z" transform="rotate(${i * 45} 50 50)" fill="${rgbaHex(c, 0.32)}" stroke="${rgbaHex(light, 0.6)}" stroke-width="0.8"/>`,
    ).join("");
    return `${petals}
      <circle cx="50" cy="50" r="16" fill="url(#${id}g)" stroke="${light}" stroke-width="1"/>
      <path d="M50 34 A16 16 0 0 1 50 66 A8 8 0 0 1 50 50 A8 8 0 0 0 50 34 Z" fill="${dark}"/>
      <circle cx="50" cy="42" r="2.6" fill="${dark}"/>
      <circle cx="50" cy="58" r="2.6" fill="${light}"/>
      <circle cx="50" cy="50" r="16" fill="none" stroke="rgba(255,255,255,0.35)" stroke-width="0.8"/>`;
  },
};
function packArtSVG(pack, size = 48) {
  const id = "pa" + ++packArtUid;
  const c = pack.color || "#2ee6c8";
  const light = shade(c, 0.45),
    dark = shade(c, -0.42);
  const defs = `<defs>
    <radialGradient id="${id}g" cx="35%" cy="30%" r="80%">
      <stop offset="0%" stop-color="${light}"/><stop offset="55%" stop-color="${c}"/><stop offset="100%" stop-color="${dark}"/>
    </radialGradient>
    <radialGradient id="${id}h" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${rgbaHex(c, 0.45)}"/><stop offset="100%" stop-color="${rgbaHex(c, 0)}"/>
    </radialGradient>
    <linearGradient id="${id}m" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#fff0c8"/><stop offset="50%" stop-color="#f0c75e"/><stop offset="100%" stop-color="#a5762a"/>
    </linearGradient>
  </defs>`;
  const base = `
    <circle cx="50" cy="50" r="48" fill="url(#${id}h)"/>
    <circle cx="50" cy="50" r="44" fill="none" stroke="${rgbaHex(c, 0.55)}" stroke-width="1.5" stroke-dasharray="4 5"/>
    <circle cx="50" cy="50" r="38" fill="rgba(7,13,31,0.6)" stroke="${rgbaHex(c, 0.8)}" stroke-width="1.2"/>`;
  const emblem = PACK_EMBLEMS[pack.id]
    ? PACK_EMBLEMS[pack.id](id, c, light, dark)
    : `<rect x="38" y="38" width="24" height="24" transform="rotate(45 50 50)" fill="url(#${id}g)" stroke="${light}" stroke-width="1.4"/><circle cx="50" cy="50" r="4" fill="#fff"/>`;
  const sparks = `
    <circle cx="20" cy="26" r="1.6" fill="${light}"/><circle cx="80" cy="30" r="1.2" fill="#fff"/><circle cx="76" cy="74" r="1.4" fill="${light}"/>`;
  return `<svg class="pack-art" width="${size}" height="${size}" viewBox="0 0 100 100" role="img" aria-label="${esc(pack.name)}">${defs}${base}${emblem}${sparks}</svg>`;
}
function brandSigilSVG() {
  const id = "bs" + ++packArtUid;
  return `<svg class="pack-art" width="34" height="34" viewBox="0 0 100 100" aria-hidden="true">
    <defs><linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#fff0c8"/><stop offset=".5" stop-color="#f0c75e"/><stop offset="1" stop-color="#2ee6c8"/>
    </linearGradient></defs>
    <circle cx="50" cy="50" r="44" fill="none" stroke="rgba(46,230,200,.6)" stroke-width="2" stroke-dasharray="5 6"/>
    <path d="M50 12 L58 42 L88 50 L58 58 L50 88 L42 58 L12 50 L42 42 Z" fill="url(#${id}g)"/>
    <circle cx="50" cy="50" r="7" fill="#0b1530" stroke="#f0c75e" stroke-width="2"/>
    <circle cx="74" cy="26" r="3" fill="#fff"/><circle cx="26" cy="74" r="2.4" fill="#2ee6c8"/>
  </svg>`;
}

/* ---------- Kiểm tra & nạp cấu hình JSON ---------- */
function validateConfig() {
  const warns = [];
  if (!CFG || typeof CFG !== "object")
    throw new Error("cards.json không phải object hợp lệ.");
  if (!Array.isArray(CFG.packs) || CFG.packs.length !== 8)
    throw new Error("Cần đúng 4 pack trong cards.json.");
  if (!Array.isArray(CFG.rarities) || CFG.rarities.length !== 11)
    throw new Error("Cần đúng 11 phẩm chất trong cards.json.");
  if (!Array.isArray(CFG.characters) || CFG.characters.length !== 72)
    throw new Error("Cần đúng 36 nhân vật trong cards.json.");
  const ids = new Set();
  for (const p of CFG.packs) {
    if (!p.id || !p.name) throw new Error("Pack thiếu id hoặc name.");
    const chars = CFG.characters.filter((c) => c.packId === p.id);
    if (chars.length !== 9)
      throw new Error(
        `Pack "${p.name}" phải có đúng 9 nhân vật (hiện ${chars.length}).`,
      );
    normalizeWeights(
      chars,
      "dropWeight",
      `Tỉ lệ nhân vật pack ${p.name}`,
      warns,
    );
  }
  for (const c of CFG.characters) {
    if (!c.id || ids.has(c.id))
      throw new Error(`ID nhân vật thiếu hoặc trùng: "${c.id}".`);
    ids.add(c.id);
    if (!c.name) throw new Error(`Nhân vật "${c.id}" thiếu name.`);
    if (typeof c.image !== "string") c.image = "";
    if (!(Number(c.baseProduction) > 0)) c.baseProduction = 1;
  }
  normalizeWeights(CFG.packs, "appearWeight", "Tỉ lệ xuất hiện pack", warns);
  normalizeWeights(CFG.rarities, "weight", "Tỉ lệ phẩm chất", warns);
  return warns;
}
function normalizeWeights(list, key, label, warns) {
  const sum = list.reduce((s, x) => s + (Number(x[key]) || 0), 0);
  if (!(sum > 0)) throw new Error(`${label}: tổng trọng số phải > 0.`);
  if (Math.abs(sum - 100) > 0.01) {
    warns.push(`${label} có tổng ${sum}% ≠ 100% - đã tự chuẩn hóa về 100%.`);
    list.forEach((x) => {
      x[key] = ((Number(x[key]) || 0) * 100) / sum;
    });
  }
}
function buildDB() {
  CFG.packs.forEach((p) => {
    DB.packs[p.id] = p;
    DB.byPack[p.id] = CFG.characters.filter((c) => c.packId === p.id);
  });
  CFG.characters.forEach((c) => {
    DB.chars[c.id] = c;
  });
  DB.rarities = CFG.rarities;
}

/* ---------- Lưu / khôi phục LocalStorage ---------- */
function defaultState() {
  return {
    version: SAVE_VERSION,
    dollars: Number(CFG.currencies.startingDollars) || 500,
    relicCoins: Number(CFG.currencies.startingRelicCoins) || 0,
    bookSpread: 0,
    slots: null,
    opening: [],
    collection: {},
    pendingIncome: 0,
    lastTick: Date.now(),
    lastSaved: Date.now(),
    stats: {
      packsOpened: Object.fromEntries(CFG.packs.map((p) => [p.id, 0])),
      totalOpened: 0,
      totalRefreshes: 0,
      totalSkipped: 0,
      totalEarned: 0,
      rarityCounts: Array(CFG.rarities.length).fill(0),
      bestRarityIdx: -1,
      questsClaimed: {},
    },
    settings: { sound: true },
    daily: { day: dayKey(), stats: { opened: 0, earned: 0 }, claimed: {} },
  };
}
function loadState() {
  const base = defaultState();
  let raw = null;
  try {
    raw = localStorage.getItem(CFG.meta.saveKey);
  } catch (e) {
    toast("Không đọc được LocalStorage - chơi ở chế độ không lưu.", "warn");
    return base;
  }
  if (!raw) return base;
  let s;
  try {
    s = JSON.parse(raw);
  } catch (e) {
    toast("Dữ liệu lưu bị hỏng - đã tạo hồ sơ mới.", "warn");
    return base;
  }
  if (!s || typeof s !== "object") return base;
  const num = (v, d) =>
    Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d;
  base.dollars = num(s.dollars, base.dollars);
  base.relicCoins = Math.floor(num(s.relicCoins, base.relicCoins));
  base.bookSpread = clamp(
    Math.floor(num(s.bookSpread, 0)),
    0,
    CFG.packs.length / 2 - 1,
  );
  base.pendingIncome = num(s.pendingIncome, 0);
  base.lastTick = num(s.lastTick, Date.now());
  base.lastSaved = num(s.lastSaved, Date.now());
  if (Array.isArray(s.slots) && s.slots.length === CFG.summon.slots) {
    base.slots = s.slots.map((sl) => {
      if (
        !sl ||
        !DB.packs[sl.packId] ||
        !["pending", "opened", "skipped"].includes(sl.status)
      )
        return null;
      const out = {
        packId: sl.packId,
        price: num(sl.price, 0),
        status: sl.status,
        result: null,
      };
      if (sl.status === "opened") {
        if (
          sl.result &&
          DB.chars[sl.result.charId] &&
          Number.isInteger(sl.result.rarityIdx) &&
          sl.result.rarityIdx >= 0 &&
          sl.result.rarityIdx < 11
        ) {
          out.result = {
            charId: sl.result.charId,
            rarityIdx: sl.result.rarityIdx,
          };
        } else {
          out.status = "skipped";
        }
      }
      return out;
    });
    if (base.slots.some((x) => x === null)) base.slots = null;
  }
  if (Array.isArray(s.opening)) {
    const seen = new Set();
    for (const o of s.opening) {
      if (base.opening.length >= MAX_OPENING) break;
      if (!o || !DB.packs[o.packId]) continue;
      const uid = String(o.uid || "");
      const boughtAt = Number(o.boughtAt);
      const readyAt = Number(o.readyAt);
      if (
        !uid ||
        seen.has(uid) ||
        !Number.isFinite(boughtAt) ||
        !Number.isFinite(readyAt) ||
        readyAt <= boughtAt
      )
        continue;
      seen.add(uid);
      base.opening.push({
        uid,
        packId: o.packId,
        price: num(o.price, 0),
        boughtAt,
        readyAt,
      });
    }
  }
  if (s.collection && typeof s.collection === "object") {
    for (const [id, e] of Object.entries(s.collection)) {
      if (!DB.chars[id] || !e) continue;
      base.collection[id] = {
        rarity: clamp(Math.floor(num(e.rarity, 0)), 0, 10),
        level: clamp(
          Math.floor(num(e.level, 1)),
          1,
          CFG.economy.level.maxLevel,
        ),
        exp: num(e.exp, 0),
        grade: clamp(Math.floor(num(e.grade, 0)), 0, GRADE_MAX),
        gradePity: clamp(Math.floor(num(e.gradePity, 0)), 0, GRADE_PITY - 1),
        rolls: Math.floor(num(e.rolls, 0)),
      };
    }
  }
  if (s.stats && typeof s.stats === "object") {
    const st = base.stats;
    CFG.packs.forEach((p) => {
      st.packsOpened[p.id] = Math.floor(num(s.stats.packsOpened?.[p.id], 0));
    });
    ["totalOpened", "totalRefreshes", "totalSkipped", "totalEarned"].forEach(
      (k) => {
        st[k] = num(s.stats[k], 0);
      },
    );
    if (Array.isArray(s.stats.rarityCounts))
      st.rarityCounts = st.rarityCounts.map((_, i) =>
        Math.floor(num(s.stats.rarityCounts[i], 0)),
      );
    st.bestRarityIdx = clamp(
      Math.floor(num(s.stats.bestRarityIdx, -1)),
      -1,
      10,
    );
    if (s.stats.questsClaimed && typeof s.stats.questsClaimed === "object") {
      CFG.quests.forEach((q) => {
        if (s.stats.questsClaimed[q.id]) st.questsClaimed[q.id] = true;
      });
    }
  }
  if (s.settings && typeof s.settings === "object")
    base.settings.sound = s.settings.sound !== false;
  if (s.daily && s.daily.day === dayKey()) {
    base.daily.stats.opened = num(s.daily.stats?.opened, 0);
    base.daily.stats.earned = num(s.daily.stats?.earned, 0);
    CFG.quests.forEach((q) => {
      if (q.scope === "daily" && s.daily.claimed?.[q.id])
        base.daily.claimed[q.id] = true;
    });
  }
  return base;
}
function saveState() {
  if (!state) return;
  state.lastSaved = Date.now();
  try {
    localStorage.setItem(CFG.meta.saveKey, JSON.stringify(state));
  } catch (e) {
    if (!ui.saveWarned) {
      ui.saveWarned = true;
      toast("Không ghi được LocalStorage (bộ nhớ đầy hoặc bị chặn).", "error");
    }
  }
}

/* ---------- Kinh tế ---------- */
const PACK_PRICE_GROWTH = 1.25;
const SUMMON_BASE_COST = 100;
const SUMMON_COST_PER_CARD = 100;
const summonCost = () => SUMMON_BASE_COST + ownedCount() * SUMMON_COST_PER_CARD;

const ownedInPack = (packId) =>
  DB.byPack[packId].filter((c) => state.collection[c.id]).length;

function priceFor(packId) {
  return Math.round(
    DB.packs[packId].basePrice *
      Math.pow(PACK_PRICE_GROWTH, ownedInPack(packId)),
  );
}
function scarcityMult(dropWeight) {
  const sc = CFG.economy.scarcity;
  const v = Math.pow(
    sc.referenceWeight / Math.max(0.1, dropWeight),
    sc.exponent,
  );
  return clamp(v, sc.min, sc.max);
}
function expToNext(level) {
  const ex = CFG.economy.experience;
  return Math.round(ex.baseExpToLevel * Math.pow(ex.expGrowth, level - 1));
}
function productionOf(char, entry) {
  const pack = DB.packs[char.packId];
  const rar = DB.rarities[entry.rarity];
  const levelMult = 1 + (entry.level - 1) * CFG.economy.level.perLevelBonus;
  return (
    char.baseProduction *
    pack.productionMultiplier *
    rar.productionMultiplier *
    scarcityMult(char.dropWeight) *
    levelMult *
    GRADES[gradeOf(entry)].mult
  );
}
function totalRate() {
  let sum = 0;
  for (const [id, e] of Object.entries(state.collection))
    sum += productionOf(DB.chars[id], e);
  return sum;
}
function ownedCount() {
  return Object.keys(state.collection).length;
}

/* ---------- Random (weighted) ---------- */
function weightedPick(list, weightFn) {
  const total = list.reduce((s, x) => s + weightFn(x), 0);
  let r = Math.random() * total;
  for (const x of list) {
    r -= weightFn(x);
    if (r < 0) return x;
  }
  return list[list.length - 1];
}
const rollPack = () => weightedPick(CFG.packs, (p) => p.appearWeight);
const rollChar = (packId) =>
  weightedPick(DB.byPack[packId], (c) => c.dropWeight);
const rollRarityIdx = () =>
  weightedPick(
    DB.rarities.map((_, i) => i),
    (i) => DB.rarities[i].weight,
  );

/* ---------- Gacha ---------- */
function generateTrio() {
  return Array.from({ length: CFG.summon.slots }, () => {
    const p = rollPack();
    return {
      packId: p.id,
      price: priceFor(p.id),
      status: "pending",
      result: null,
    };
  });
}
function doSummon() {
  if (state.slots && state.slots.some((s) => s.status === "pending")) {
    toast(
      "Hãy mở hoặc bỏ qua các pack còn lại trước khi triệu hồi lượt mới.",
      "warn",
    );
    return;
  }
  const cost = summonCost();
  if (state.dollars < cost) {
    toast(
      `Không đủ Dollar! Triệu hồi cần ${fmt(cost)}$, bạn có ${fmt(state.dollars)}$.`,
      "error",
    );
    AudioSys.play("error");
    return;
  }
  state.dollars -= cost;
  state.slots = generateTrio();
  saveState();
  renderHUD();
  renderMachine();
  renderTrio(true);
  AudioSys.play("summon");
  toast(`Đã triệu hồi bộ ba mới (−${fmt(cost)}$).`, "gold");
}
function applyCharacter(charId, rarityIdx) {
  const out = {
    isNew: false,
    expGained: 0,
    levelsGained: 0,
    rarityUp: false,
    prevRarityIdx: -1,
  };
  let entry = state.collection[charId];
  if (!entry) {
    state.collection[charId] = {
      rarity: rarityIdx,
      level: 1,
      exp: 0,
      grade: 0,
      gradePity: 0,
      rolls: 0,
    };
    out.isNew = true;
    return out;
  }
  out.prevRarityIdx = entry.rarity;
  if (rarityIdx > entry.rarity) {
    entry.rarity = rarityIdx;
    out.rarityUp = true;
  }
  const gain = Math.round(
    CFG.economy.experience.baseDuplicateExp *
      DB.rarities[rarityIdx].expMultiplier,
  );
  out.expGained = gain;
  entry.exp += gain;
  const maxLv = CFG.economy.level.maxLevel;
  while (entry.level < maxLv && entry.exp >= expToNext(entry.level)) {
    entry.exp -= expToNext(entry.level);
    entry.level += 1;
    out.levelsGained += 1;
  }
  if (entry.level >= maxLv)
    entry.exp = Math.min(entry.exp, expToNext(entry.level));
  return out;
}
function openSlot(i) {
  if (ui.busy || !state.slots) return;
  const slot = state.slots[i];
  if (!slot || slot.status !== "pending") return;
  const slotEl = $(`.pack-slot[data-slot="${i}"]`);
  if (state.dollars < slot.price) {
    toast(
      `Không đủ Dollar! Cần ${fmt(slot.price)}$, bạn có ${fmt(state.dollars)}$.`,
      "error",
    );
    AudioSys.play("error");
    if (slotEl) {
      slotEl.classList.add("denied");
      slotEl.addEventListener(
        "animationend",
        () => slotEl.classList.remove("denied"),
        { once: true },
      );
    }
    return;
  }
  const pack = DB.packs[slot.packId];
  const char = rollChar(pack.id);
  const rIdx = rollRarityIdx();
  state.dollars -= slot.price;
  const outcome = applyCharacter(char.id, rIdx);
  slot.status = "opened";
  slot.result = { charId: char.id, rarityIdx: rIdx };
  state.stats.packsOpened[pack.id] += 1;
  state.stats.totalOpened += 1;
  state.daily.stats.opened += 1;
  state.stats.rarityCounts[rIdx] += 1;
  state.stats.bestRarityIdx = Math.max(state.stats.bestRarityIdx, rIdx);
  saveState();
  renderHUD();
  renderIncome();
  renderQuests();
  renderMachine();
  ui.busy = true;
  AudioSys.play("open");
  if (slotEl) slotEl.classList.add("opening");
  setTimeout(() => {
    renderTrio(false);
    showReveal({ char, rIdx, outcome, pack });
  }, 620);
}
function skipSlot(i) {
  if (!state.slots) return;
  const slot = state.slots[i];
  if (!slot || slot.status !== "pending") return;
  slot.status = "skipped";
  state.stats.totalSkipped += 1;
  saveState();
  renderTrio(false);
  renderMachine();
  AudioSys.play("skip");
}
function syncPendingPrices() {
  if (!state.slots) return;
  let changed = false;
  for (const s of state.slots) {
    if (s.status !== "pending") continue;
    const np = priceFor(s.packId);
    if (np !== s.price) {
      s.price = np;
      changed = true;
    }
  }
  if (changed) {
    saveState();
    renderTrio(false);
    renderMachine();
  }
}
function doRefresh() {
  const cost = Math.floor(Number(CFG.currencies.refreshCost) || 3);
  if (!state.slots || !state.slots.some((s) => s.status === "pending")) {
    toast("Không còn pack chưa mở nào để đổi mới.", "info");
    return;
  }
  if (state.relicCoins < cost) {
    toast(
      `Không đủ Relic Coin! Cần ${cost}, bạn có ${state.relicCoins}.`,
      "error",
    );
    AudioSys.play("error");
    return;
  }
  state.relicCoins -= cost;
  state.stats.totalRefreshes += 1;
  state.slots = state.slots.map((s) => {
    if (s.status !== "pending") return s;
    const p = rollPack();
    return {
      packId: p.id,
      price: priceFor(p.id),
      status: "pending",
      result: null,
    };
  });
  saveState();
  renderHUD();
  renderTrio(true);
  AudioSys.play("refresh");
  toast(`Đã đổi mới các pack chưa mở (−${cost} Relic Coin).`, "relic");
}

/* ---------- Mua lẻ & Ấn đang khai mở ---------- */
function buySingle(packId) {
  const pack = DB.packs[packId];
  if (!pack) return;
  if (state.opening.length >= MAX_OPENING) {
    toast(
      `Hàng chờ đã đầy (${MAX_OPENING} ấn) - hãy khai mở bớt trước khi mua thêm.`,
      "warn",
    );
    AudioSys.play("error");
    return;
  }
  const price = singlePriceFor(packId);
  if (state.dollars < price) {
    toast(
      `Không đủ Dollar! Mua lẻ ${pack.name} cần ${fmt(price)}$ (x1.1), bạn có ${fmt(state.dollars)}$.`,
      "error",
    );
    AudioSys.play("error");
    return;
  }
  const now = Date.now();
  const secs = openSecondsFor(packId);
  state.dollars -= price;
  state.opening.push({
    uid:
      "op_" +
      now.toString(36) +
      "_" +
      Math.floor(Math.random() * 1e6).toString(36),
    packId,
    price,
    boughtAt: now,
    readyAt: now + secs * 1000,
  });
  saveState();
  renderHUD();
  renderOpeningQueue();
  updateShopNavBadge();
  AudioSys.play("coin");
  toast(
    `Đã mua lẻ ${pack.name} (−${fmt(price)}$) - khai mở sau ${fmtOpenTime(secs)}.`,
    "gold",
  );
}

/* Trao thưởng 1 pack - dùng chung cho mọi nguồn mở pack */
function grantPack(packId) {
  const pack = DB.packs[packId];
  const char = rollChar(packId);
  const rIdx = rollRarityIdx();
  const outcome = applyCharacter(char.id, rIdx);
  state.stats.packsOpened[packId] += 1;
  state.stats.totalOpened += 1;
  state.daily.stats.opened += 1;
  state.stats.rarityCounts[rIdx] += 1;
  state.stats.bestRarityIdx = Math.max(state.stats.bestRarityIdx, rIdx);
  return { pack, char, rIdx, outcome };
}

/* Mua pack bằng Relic Coin -> mở ngay lập tức */
function buyWithRelic(packId) {
  if (ui.busy) return;
  const pack = DB.packs[packId];
  if (!pack) return;
  const cost = relicPriceFor(packId);
  if (state.relicCoins < cost) {
    toast(
      `Không đủ Relic Coin! ${pack.name} cần ${cost} Relic, bạn có ${state.relicCoins}.`,
      "error",
    );
    AudioSys.play("error");
    return;
  }
  state.relicCoins -= cost;
  const reward = grantPack(packId);
  saveState();
  renderHUD();
  renderIncome();
  renderQuests();
  renderQuestTab();
  renderShop();
  ui.busy = true;
  AudioSys.play("open");
  toast(
    `Đã mua ${pack.name} bằng ${cost} Relic Coin - khai mở tức thì!`,
    "relic",
  );
  showReveal(reward);
}

/* Bỏ qua thời gian chờ của 1 ấn bằng Relic Coin */
function finishOpening(uid) {
  const o = state.opening.find((x) => x.uid === uid);
  if (!o) return;
  const cost = skipCostFor(o);
  if (cost <= 0) {
    toast("Ấn này đã khai mở xong rồi.", "info");
    return;
  }
  if (state.relicCoins < cost) {
    toast(
      `Không đủ Relic Coin! Cần ${cost} Relic để hoàn tất ngay, bạn có ${state.relicCoins}.`,
      "error",
    );
    AudioSys.play("error");
    return;
  }
  state.relicCoins -= cost;
  // giữ readyAt > boughtAt để loadState không loại bản ghi này
  o.readyAt = Math.max(o.boughtAt + 1, Date.now());
  ui.openNotified.add(o.uid); // khỏi báo lại "đã khai mở xong"
  saveState();
  renderHUD();
  renderOpeningQueue();
  updateShopNavBadge();
  AudioSys.play("refresh");
  toast(
    `Ấn ${DB.packs[o.packId].name} đã khai mở tức thì (−${cost} Relic Coin).`,
    "relic",
  );
}

/* Bỏ qua thời gian chờ của TẤT CẢ ấn */
function finishAllOpening() {
  const waiting = state.opening.filter((o) => skipCostFor(o) > 0);
  if (!waiting.length) {
    toast("Không có ấn nào đang chờ khai mở.", "info");
    return;
  }
  const cost = waiting.reduce((s, o) => s + skipCostFor(o), 0);
  if (state.relicCoins < cost) {
    toast(
      `Không đủ Relic Coin! Cần ${cost} Relic cho ${waiting.length} ấn, bạn có ${state.relicCoins}.`,
      "error",
    );
    AudioSys.play("error");
    return;
  }
  const now = Date.now();
  state.relicCoins -= cost;
  waiting.forEach((o) => {
    o.readyAt = Math.max(o.boughtAt + 1, now);
    ui.openNotified.add(o.uid);
  });
  saveState();
  renderHUD();
  renderOpeningQueue();
  updateShopNavBadge();
  AudioSys.play("refresh");
  toast(
    `Đã hoàn tất ${waiting.length} ấn (−${cost} Relic Coin) - mở ngay thôi!`,
    "relic",
  );
}

/* Làm mờ nút khi không đủ Relic (gọi 4 lần/giây, chỉ khi ở Cửa hàng) */
function updateShopAffordUI() {
  const rc = state.relicCoins;
  $$(".btn-buy-relic").forEach((b) =>
    b.classList.toggle("cant-afford", rc < relicPriceFor(b.dataset.pack)),
  );
  $$(".btn-finish").forEach((b) => {
    const o = state.opening.find((x) => x.uid === b.dataset.uid);
    if (o) b.classList.toggle("cant-afford", rc < skipCostFor(o));
  });
  const all = $(".btn-finish-all");
  if (all) {
    const c = skipAllCost();
    const lbl = $(".finish-all-cost", all);
    if (lbl) lbl.textContent = c;
    all.classList.toggle("cant-afford", rc < c);
  }
  updateUpgradeAffordUI();
}

function openQueuedPack(uid) {
  if (ui.busy) return;
  const i = state.opening.findIndex((o) => o.uid === uid);
  if (i < 0) return;
  const entry = state.opening[i];
  if (Date.now() < entry.readyAt) {
    toast("Ấn vẫn đang khai mở - dùng Relic Coin để hoàn tất ngay.", "info");
    return;
  }
  const reward = grantPack(entry.packId);
  state.opening.splice(i, 1);
  ui.openNotified.delete(entry.uid);
  saveState();
  renderHUD();
  renderIncome();
  renderQuests();
  renderQuestTab();
  renderShop();
  ui.busy = true;
  AudioSys.play("open");
  showReveal(reward);
}

function renderOpeningQueue() {
  const wrap = $("#opening-queue");
  if (!wrap) return;
  if (!state.opening.length) {
    wrap.innerHTML = `<div class="opening-empty"><i class="fa-solid fa-hourglass"></i><p>Chưa có ấn nào đang khai mở. Mua lẻ pack bên dưới - ấn sẽ chờ ở đây và tự khai mở theo thời gian thực, kể cả khi bạn tắt web. Không muốn chờ? Dùng Relic Coin để hoàn tất ngay.</p></div>`;
    return;
  }
  const now = Date.now();
  const waiting = state.opening.filter((o) => o.readyAt > now);
  const toolbar = waiting.length
    ? `<div class="opening-toolbar">
         <span><i class="fa-solid fa-hourglass-half"></i>${waiting.length} ấn đang chờ · hàng chờ ${state.opening.length}/${MAX_OPENING}</span>
         <button class="btn btn-relic btn-finish-all" data-action="finish-all" title="Dùng Relic Coin bỏ qua toàn bộ thời gian chờ">
           <i class="fa-solid fa-bolt"></i> Hoàn tất tất cả · <b class="finish-all-cost">${skipAllCost()}</b> <i class="fa-solid fa-dharmachakra"></i>
         </button>
       </div>`
    : "";

  wrap.innerHTML =
    toolbar +
    state.opening
      .map((o) => {
        const p = DB.packs[o.packId];
        const left = Math.max(0, o.readyAt - now);
        const pct = clamp(
          ((now - o.boughtAt) / (o.readyAt - o.boughtAt)) * 100,
          0,
          100,
        );
        const ready = left <= 0;
        return `<div class="opening-card ${ready ? "ready" : ""}" style="--pc:${esc(p.color)}" data-uid="${esc(o.uid)}" data-ready="${ready ? 1 : 0}">
          <div class="oc-head"><span class="oc-logo">${packArtSVG(p, 44)}</span><div><b>${esc(p.name)}</b><small>Mua lẻ ${fmt(o.price)}$ · x1.1</small></div></div>
          <div class="oc-timer"><i class="fa-solid ${ready ? "fa-lock-open" : "fa-hourglass-half"}"></i><span class="oc-time">${ready ? "SẴN SÀNG!" : fmtCountdown(left)}</span></div>
          <div class="oc-track"><span class="oc-fill" style="width:${pct}%"></span></div>
          ${
            ready
              ? `<button class="btn btn-gold btn-open-pack" data-action="open-queued" data-uid="${esc(o.uid)}"><i class="fa-solid fa-box-open"></i> Khai Mở Ngay</button>`
              : `<button class="btn btn-relic btn-finish" data-action="finish-opening" data-uid="${esc(o.uid)}" title="Bỏ qua thời gian chờ bằng Relic Coin"><i class="fa-solid fa-bolt"></i> Hoàn tất ngay · <b class="finish-cost">${skipCostFor(o)}</b> <i class="fa-solid fa-dharmachakra"></i></button>
                 <span class="oc-wait"><i class="fa-solid fa-clock"></i> Đang khai mở - tắt web thời gian vẫn trôi</span>`
          }
        </div>`;
      })
      .join("");
  updateShopAffordUI();
}

function updateQuestNavBadge() {
  const btn = $(`.nav-btn[data-view="quests"]`);
  if (!btn) return;
  const n = CFG.quests.filter(
    (q) => !isClaimed(q) && questProgress(q) >= q.target,
  ).length;
  let badge = $(".nav-badge", btn);
  if (n > 0) {
    if (!badge) {
      badge = document.createElement("span");
      badge.className = "nav-badge";
      btn.appendChild(badge);
    }
    badge.textContent = n;
    badge.title = `${n} nhiệm vụ có thể nhận thưởng`;
  } else if (badge) badge.remove();
}

function updateShopNavBadge(readyCount) {
  const btn = $(`.nav-btn[data-view="shop"]`);
  if (!btn) return;
  if (readyCount === undefined) {
    const now = Date.now();
    readyCount = state.opening.reduce(
      (n, o) => n + (now >= o.readyAt ? 1 : 0),
      0,
    );
  }
  let badge = $(".nav-badge", btn);
  if (readyCount > 0) {
    if (!badge) {
      badge = document.createElement("span");
      badge.className = "nav-badge";
      btn.appendChild(badge);
    }
    badge.textContent = readyCount;
    badge.title = `${readyCount} ấn đã khai mở xong - bấm để mở`;
  } else if (badge) badge.remove();
}

function updateOpeningUI() {
  const now = Date.now();
  let readyCount = 0;
  let changed = false;
  for (const o of state.opening) {
    if (now >= o.readyAt) {
      readyCount += 1;
      if (!ui.openNotified.has(o.uid)) {
        ui.openNotified.add(o.uid);
        changed = true;
        toast(
          `Ấn ${DB.packs[o.packId].name} đã khai mở xong - sẵn sàng để mở!`,
          "success",
          "fa-box-open",
        );
        AudioSys.play("quest");
      }
    }
  }
  updateShopNavBadge(readyCount);
  if (ui.view !== "shop") return;
  updateShopAffordUI();
  if (changed) {
    renderOpeningQueue();
    return;
  }
  for (const o of state.opening) {
    const el = $(`.opening-card[data-uid="${o.uid}"]`);
    if (!el) continue;
    const left = o.readyAt - now;
    if (left > 0) {
      const t = $(".oc-time", el);
      if (t) t.textContent = fmtCountdown(left);
      const f = $(".oc-fill", el);
      if (f)
        f.style.width =
          clamp(((now - o.boughtAt) / (o.readyAt - o.boughtAt)) * 100, 0, 100) +
          "%";
      const c = $(".finish-cost", el);
      if (c) c.textContent = skipCostFor(o);
    } else if (el.dataset.ready !== "1") {
      renderOpeningQueue();
      return;
    }
  }
}

/* ---------- Thu nhập: CHỈ khi web đang mở ---------- */
function resetIncomeClock() {
  /* Mở / tải lại web: KHÔNG cộng thu nhập offline, chỉ đặt lại mốc thời gian */
  state.lastTick = Date.now();
}
function tickIncome() {
  const now = Date.now();
  let dt = (now - state.lastTick) / 1000;
  state.lastTick = now;
  if (dt <= 0) return;
  dt = Math.min(dt, MAX_TICK_SECONDS);
  state.pendingIncome += totalRate() * dt;
}
function collectIncome() {
  const amt = state.pendingIncome;
  if (amt < 1) {
    toast("Chưa có thu nhập để nhận.", "info");
    return;
  }
  state.dollars += amt;
  state.stats.totalEarned += amt;
  state.daily.stats.earned += amt;
  state.pendingIncome = 0;
  saveState();
  renderHUD();
  updateIncomeUI();
  const fl = document.createElement("span");
  fl.className = "float-gain";
  fl.textContent = `+${fmt(amt)}$`;
  $("#income-floats").appendChild(fl);
  fl.addEventListener("animationend", () => fl.remove(), { once: true });
  AudioSys.play("coin");
  toast(`Đã nhận ${fmt(amt)}$ thu nhập.`, "gold");
}

const dayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};
const isClaimed = (q) =>
  q.scope === "daily"
    ? !!state.daily.claimed[q.id]
    : !!state.stats.questsClaimed[q.id];

function ensureDaily() {
  if (state.daily.day === dayKey()) return;
  state.daily = { day: dayKey(), stats: { opened: 0, earned: 0 }, claimed: {} };
  CFG.quests.forEach((q) => {
    if (q.scope === "daily") ui.questDone.delete(q.id);
  });
  saveState();
  renderQuests();
  renderQuestTab();
  toast("Nhiệm vụ hằng ngày đã làm mới!", "success", "fa-calendar-day");
}

/* ---------- Nhiệm vụ ---------- */
function questProgress(q) {
  const daily = q.scope === "daily" ? state.daily.stats : null;
  if (q.type === "openPacks")
    return daily ? daily.opened : state.stats.totalOpened;
  if (q.type === "collectChars") return ownedCount();
  if (q.type === "earnDollars")
    return daily ? daily.earned : state.stats.totalEarned;
  if (q.type === "collectPack") return ownedInPack(q.packId);
  if (q.type === "ownChar") return state.collection[q.charId] ? 1 : 0;
  if (q.type === "ownRarity") {
    const minIdx = DB.rarities.findIndex((r) => r.id === q.rarityId);
    if (minIdx < 0) return 0;
    let n = 0;
    for (const e of Object.values(state.collection))
      if (e.rarity >= minIdx) n += 1;
    return n;
  }
  return 0;
}
function claimQuest(id) {
  const q = CFG.quests.find((x) => x.id === id);
  if (!q || isClaimed(q)) return;
  if (questProgress(q) < q.target) return;
  if (q.scope === "daily") state.daily.claimed[id] = true;
  else state.stats.questsClaimed[id] = true;
  const parts = [];
  if (q.reward.dollars) {
    state.dollars += q.reward.dollars;
    state.stats.totalEarned += q.reward.dollars;
    state.daily.stats.earned += q.reward.dollars;
    parts.push(`+${fmt(q.reward.dollars)}$`);
  }
  if (q.reward.relicCoins) {
    state.relicCoins += q.reward.relicCoins;
    parts.push(`+${q.reward.relicCoins} Relic Coin`);
  }
  saveState();
  renderHUD();
  renderQuests();
  renderQuestTab();
  updateIncomeUI();
  AudioSys.play("claim");
  toast(`Hoàn thành "${esc(q.title)}": ${parts.join(", ")}.`, "success");
}

/* ---------- Âm thanh WebAudio (tổng hợp, không file ngoài) ---------- */
const AudioSys = {
  ctx: null,
  master: null,
  ensure() {
    if (!state || !state.settings.sound) return false;
    if (!this.ctx) {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return false;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.5;
        this.master.connect(this.ctx.destination);
      } catch (e) {
        return false;
      }
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx.state === "running";
  },
  tone(freq, dur, type = "sine", vol = 0.18, at = 0, slideTo = 0) {
    const t = this.ctx.currentTime + at;
    const o = this.ctx.createOscillator(),
      g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  },
  noise(dur, vol = 0.12, at = 0, fc = 1400) {
    const t = this.ctx.currentTime + at;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++)
      d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const f = this.ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = fc;
    f.Q.value = 0.8;
    const g = this.ctx.createGain();
    g.gain.value = vol;
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    src.start(t);
  },
  play(name, arg = 0) {
    try {
      if (!this.ensure()) return;
      switch (name) {
        case "click":
          this.tone(520, 0.07, "triangle", 0.1);
          break;
        case "summon":
          this.noise(0.5, 0.14, 0, 900);
          this.tone(220, 0.3, "sine", 0.16, 0, 440);
          this.tone(330, 0.3, "sine", 0.14, 0.12, 660);
          this.tone(440, 0.42, "triangle", 0.14, 0.24, 880);
          break;
        case "open":
          this.noise(0.35, 0.16, 0, 1800);
          this.tone(300, 0.25, "sawtooth", 0.07, 0, 600);
          break;
        case "reveal": {
          const base = 300 + arg * 42;
          const steps = [0, 4, 7, 12, 16, 19, 24];
          const count = 2 + Math.min(arg, 5);
          for (let i = 0; i < count; i++)
            this.tone(
              base * Math.pow(2, steps[i] / 12),
              0.34,
              arg >= 8 ? "triangle" : "sine",
              0.16,
              0.1 + i * 0.085,
            );
          if (arg >= 6) this.noise(0.5, 0.08, 0.3, 3200);
          if (arg >= 9) {
            this.tone(90, 0.7, "sine", 0.2, 0.05);
            this.noise(0.8, 0.1, 0.4, 4200);
          }
          break;
        }
        case "coin":
          [880, 1175, 1568].forEach((f, i) =>
            this.tone(f, 0.12, "triangle", 0.14, i * 0.06),
          );
          break;
        case "level":
          [523, 659, 784, 1046].forEach((f, i) =>
            this.tone(f, 0.2, "triangle", 0.15, i * 0.09),
          );
          break;
        case "quality":
          [660, 880, 1100, 1320].forEach((f, i) =>
            this.tone(f, 0.24, "sine", 0.15, i * 0.08),
          );
          this.noise(0.4, 0.07, 0.2, 3600);
          break;
        case "error":
          this.tone(170, 0.14, "sawtooth", 0.12);
          this.tone(130, 0.18, "sawtooth", 0.12, 0.13);
          break;
        case "flip":
          this.noise(0.16, 0.1, 0, 700);
          break;
        case "refresh":
          [700, 900, 1150].forEach((f, i) =>
            this.tone(f, 0.12, "triangle", 0.12, i * 0.05),
          );
          break;
        case "skip":
          this.tone(300, 0.1, "sine", 0.09, 0, 200);
          break;
        case "claim":
          [660, 990].forEach((f, i) =>
            this.tone(f, 0.16, "triangle", 0.14, i * 0.09),
          );
          break;
        case "quest":
          this.tone(780, 0.14, "sine", 0.1);
          this.tone(1040, 0.16, "sine", 0.1, 0.1);
          break;
      }
    } catch (e) {
      /* âm thanh không được phá gameplay */
    }
  },
};

/* ---------- Hạt sáng nền ---------- */
function initParticles() {
  const cv = $("#bg-canvas");
  const ctx = cv.getContext("2d");
  if (!ctx) return;
  let w = 0,
    h = 0;
  const COLORS = [
    "46,230,200",
    "240,199,94",
    "143,123,255",
    "110,168,255",
    "245,234,209",
  ];
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const N = reduced ? 22 : 64;
  const motes = [];
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    w = window.innerWidth;
    h = window.innerHeight;
    cv.width = Math.floor(w * dpr);
    cv.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resize();
  window.addEventListener("resize", resize);
  for (let i = 0; i < N; i++) {
    motes.push({
      x: Math.random() * w,
      y: Math.random() * h,
      r: 0.8 + Math.random() * 2.1,
      s: 6 + Math.random() * 17,
      drift: (Math.random() - 0.5) * 9,
      c: COLORS[i % COLORS.length],
      tw: Math.random() * Math.PI * 2,
      ts: 0.5 + Math.random() * 1.4,
    });
  }
  let last = performance.now();
  function loop(t) {
    const dt = Math.min((t - last) / 1000, 0.1);
    last = t;
    if (!document.hidden) {
      ctx.clearRect(0, 0, w, h);
      for (const m of motes) {
        m.y -= m.s * dt;
        m.x += m.drift * dt;
        m.tw += m.ts * dt;
        if (m.y < -12) {
          m.y = h + 12;
          m.x = Math.random() * w;
        }
        if (m.x < -12) m.x = w + 12;
        else if (m.x > w + 12) m.x = -12;
        const a = 0.22 + (0.34 * (Math.sin(m.tw) + 1)) / 2;
        ctx.beginPath();
        ctx.fillStyle = `rgba(${m.c},${a.toFixed(3)})`;
        ctx.shadowColor = `rgba(${m.c},0.8)`;
        ctx.shadowBlur = 7;
        ctx.arc(m.x, m.y, m.r, 0, 6.2832);
        ctx.fill();
      }
      ctx.shadowBlur = 0;
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
}

/* ---------- HTML builders ---------- */
function artHTML(char, owned) {
  const pack = DB.packs[char.packId];
  const idx = DB.byPack[char.packId].indexOf(char);
  const hue = (hexToHue(pack.color) + idx * 11) % 360;
  const img =
    owned && char.image
      ? `<img class="art-img" src="${esc(char.image)}" alt="${esc(char.name)}" loading="lazy" data-fallback="1">`
      : "";
  return `<div class="card-art" style="--ah:${hue}">
    <div class="art-ph"><span class="art-ring"></span><span class="art-glow"></span><i class="fa-solid ${esc(char.icon || "fa-user")}"></i></div>
    ${img}<span class="art-vignette"></span></div>`;
}
function cardHTML(char, entry, mode) {
  const owned = !!entry;
  const rIdx = owned ? entry.rarity : -1;
  const pack = DB.packs[char.packId];
  const aura = owned && rIdx >= 7 ? '<span class="card-aura"></span>' : "";
  const clickable = mode !== "reveal";
  const prod = owned ? productionOf(char, entry) : 0;
  return `<article class="gcard ${owned ? "r" + rIdx : "locked"} mode-${mode}"
    ${clickable ? `data-action="card" data-char="${esc(char.id)}" role="button" tabindex="0" aria-label="${esc(char.name)}"` : ""}
    style="--pc:${esc(pack.color)}">${aura}
    <div class="card-frame">
      <span class="card-pack" title="${esc(pack.name)}">${packArtSVG(pack, 20)}</span>
      ${artHTML(char, owned)}
      <div class="card-name">${owned ? esc(char.name) : "???"}</div>
      ${
        owned
          ? `<div class="card-meta"><span class="rarity-chip r${rIdx}">${esc(DB.rarities[rIdx].name)}</span><span class="lv-chip">Lv ${entry.level}</span>${gradeChip(gradeOf(entry))}</div>
           <div class="card-prod"><i class="fa-solid fa-coins"></i>${fmtRate(prod)}$/s</div>`
          : `<div class="card-lock"><i class="fa-solid fa-lock"></i><span>Chưa khám phá</span></div>`
      }
    </div></article>`;
}
const rarityChip = (idx) =>
  `<span class="rarity-chip r${idx}">${esc(DB.rarities[idx].name)}</span>`;
const packChip = (pack) =>
  `<span class="pack-chip" style="--pc:${esc(pack.color)}">${packArtSVG(pack, 16)}${esc(pack.name)}</span>`;

/* ---------- Render: HUD ---------- */
function renderHUD() {
  $("#hud-dollar").textContent = fmt(state.dollars) + "$";
  $("#hud-relic").textContent = fmt(state.relicCoins);
  $("#hud-owned").textContent = `${ownedCount()}/${CFG.characters.length}`;
  $("#hud-pending").textContent = "+" + fmt(state.pendingIncome) + "$";
  const sbtn = $("#summon-btn");
  if (sbtn && !sbtn.disabled)
    sbtn.classList.toggle("cant-afford", state.dollars < summonCost());
}
function renderSound() {
  const on = state.settings.sound;
  const btn = $("#sound-btn");
  btn.classList.toggle("muted", !on);
  btn.setAttribute("aria-pressed", String(on));
  btn.title = on
    ? "Âm thanh đang BẬT - bấm để tắt toàn bộ"
    : "Âm thanh đang TẮT - bấm để bật";
  $("#sound-icon").className =
    "fa-solid " + (on ? "fa-volume-high" : "fa-volume-xmark");
}

/* ---------- Render: Lobby ---------- */
function renderMachine() {
  $("#machine-round").innerHTML =
    `<i class="fa-solid fa-book-open"></i> Giá tăng ×${PACK_PRICE_GROWTH} mỗi linh hồn sở hữu trong pack`;
  $("#price-strip").innerHTML = CFG.packs
    .map((p) => {
      const owned = ownedInPack(p.id);
      return `<span class="price-chip" style="--pc:${esc(p.color)}" title="Sở hữu ${owned}/9 · hệ số giá ×${Math.pow(PACK_PRICE_GROWTH, owned).toFixed(2)}">${packArtSVG(p, 18)}${esc(p.name)}<b>${fmt(priceFor(p.id))}$</b></span>`;
    })
    .join("");
  const pending =
    state.slots && state.slots.some((s) => s.status === "pending");
  const cost = summonCost();
  const btn = $("#summon-btn");
  btn.disabled = !!pending;
  btn.classList.toggle("ready", !!state.slots && !pending);
  btn.classList.toggle("cant-afford", !pending && state.dollars < cost);
  const sub = $(".summon-sub", btn);
  if (sub) sub.textContent = pending ? "ĐANG CHỜ" : `${fmt(cost)}$ / LƯỢT`;
  $("#summon-hint").textContent = pending
    ? "Mở hoặc bỏ qua các pack còn lại để triệu hồi lượt mới."
    : `Triệu hồi tốn ${fmt(cost)}$ (${fmt(SUMMON_BASE_COST)}$ + ${fmt(SUMMON_COST_PER_CARD)}$ × mỗi thẻ đã sở hữu) — tiền mua pack chỉ trừ khi bấm Mua & Mở.`;
  $("#refresh-cost").textContent = CFG.currencies.refreshCost;
  $("#refresh-btn").disabled = !pending;
  $("#refresh-btn").title = pending
    ? "Đổi mới các pack chưa mở bằng Relic Coin"
    : "Chỉ dùng được khi còn pack chưa mở";
}
function renderTrio(animate = false) {
  const wrap = $("#trio-slots");
  if (!state.slots) {
    wrap.innerHTML = `<div class="trio-empty"><i class="fa-solid fa-wand-sparkles"></i>
      <p>Nhấn <b>TRIỆU HỒI</b> để mở ra ba lựa chọn pack. Mỗi pack chứa đúng một thẻ bài - chỉ trừ tiền khi bạn bấm <b>Mua & Mở</b>.</p></div>`;
    return;
  }
  wrap.innerHTML = state.slots
    .map((slot, i) => {
      const p = DB.packs[slot.packId];
      const style = `--pc:${esc(p.color)};--i:${i};${animate ? "" : "animation:none;"}`;
      if (slot.status === "pending") {
        return `<div class="pack-slot st-pending" data-slot="${i}" style="${style}">
        <div class="slot-ribbon">${esc(p.name)}</div>
        <div class="pack-logo">${packArtSVG(p, 68)}</div>
        <div class="pack-rate"><i class="fa-solid fa-percent"></i>${fmtRate(p.appearWeight)}% xuất hiện</div>
        <div class="pack-price">${fmt(slot.price)}$</div>
        <button class="btn btn-gold btn-buy" data-action="buy" data-slot="${i}"><i class="fa-solid fa-cart-shopping"></i> Mua & Mở</button>
        <button class="slot-skip" data-action="skip" data-slot="${i}"><i class="fa-solid fa-ban"></i> Bỏ qua</button>
      </div>`;
      }
      if (slot.status === "opened" && slot.result) {
        const c = DB.chars[slot.result.charId];
        const r = slot.result.rarityIdx;
        return `<div class="pack-slot st-opened r${r}" data-slot="${i}" style="${style}">
        <div class="slot-ribbon">${esc(p.name)}</div>
        <button class="slot-result" data-action="card" data-char="${esc(c.id)}" title="Xem chi tiết thẻ">
          <span class="result-sigil"><i class="fa-solid ${esc(c.icon || "fa-user")}"></i></span>
          <b>${esc(c.name)}</b>${rarityChip(r)}
        </button>
        <span class="slot-stamp"><i class="fa-solid fa-check"></i> Đã mở</span>
      </div>`;
      }
      return `<div class="pack-slot st-skipped" data-slot="${i}" style="${style}">
      <div class="slot-ribbon">${esc(p.name)}</div>
      <div class="skipped-mark"><i class="fa-solid fa-ban"></i></div>
      <span class="slot-stamp"><i class="fa-solid fa-ban"></i> Đã bỏ qua</span>
    </div>`;
    })
    .join("");
}
function renderIncome() {
  updateIncomeUI();
}
function updateIncomeUI() {
  const rate = totalRate();
  $("#hud-pending").textContent = "+" + fmt(state.pendingIncome) + "$";
  $("#income-pending").textContent = fmt(state.pendingIncome) + "$";
  $("#income-rate-s").textContent = fmtRate(rate) + "$/s";
  $("#income-rate-m").textContent = fmt(rate * 60) + "$/phút";
  $("#collect-btn").disabled = state.pendingIncome < 1;
  updateQuestProgressUI();
}

/* ---------- Render: Nhiệm vụ ---------- */
function questIcon(type) {
  if (type === "openPacks") return "fa-box-open";
  if (type === "collectChars") return "fa-book-open";
  if (type === "collectPack") return "fa-layer-group";
  if (type === "ownChar") return "fa-user-check";
  if (type === "ownRarity") return "fa-gem";
  return "fa-sack-dollar";
}
function rewardHTML(q) {
  let h = "";
  if (q.reward.dollars)
    h += `<span class="rw rw-dollar"><i class="fa-solid fa-coins"></i>+${fmt(q.reward.dollars)}</span>`;
  if (q.reward.relicCoins)
    h += `<span class="rw rw-relic"><i class="fa-solid fa-dharmachakra"></i>+${q.reward.relicCoins}</span>`;
  return h;
}
function questItemHTML(q) {
  const claimed = isClaimed(q);
  const prog = questProgress(q);
  const done = prog >= q.target;
  if (done && !claimed) ui.questDone.add(q.id);
  const pct = clamp((prog / q.target) * 100, 0, 100);

  let qIcon = questIcon(q.type);
  let accent = null;
  let portrait = "";
  let tag = "";

  if (q.type === "collectPack") {
    const pack = DB.packs[q.packId];
    qIcon = pack?.icon || "fa-layer-group";
    accent = pack?.color || null;
  } else if (q.type === "ownChar") {
    const char = DB.chars[q.charId];
    const pack = char ? DB.packs[char.packId] : null;
    qIcon = char?.icon || "fa-user-check";
    accent = pack?.color || null;
    if (char?.image)
      portrait = `<img src="${esc(char.image)}" alt="" loading="lazy" data-fallback="1" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border-radius:inherit;">`;
    if (pack) tag = packChip(pack);
  } else if (q.type === "ownRarity") {
    const idx = DB.rarities.findIndex((r) => r.id === q.rarityId);
    if (idx >= 0) {
      accent = DB.rarities[idx].color;
      tag = rarityChip(idx);
    }
  }

  const iconStyles = [];
  if (accent)
    iconStyles.push(
      `color:${esc(accent)}`,
      `text-shadow:0 0 10px ${rgbaHex(accent, 0.55)}`,
    );
  if (portrait) iconStyles.push("position:relative", "overflow:hidden");
  const iconStyle = iconStyles.length ? ` style="${iconStyles.join(";")}"` : "";

  return `<div class="quest-item ${claimed ? "claimed" : done ? "claimable" : ""}" data-qid="${esc(q.id)}">
    <span class="quest-icon"${iconStyle}><i class="fa-solid ${esc(qIcon)}"></i>${portrait}</span>
    <div class="quest-body">
      <b>${esc(q.title)}</b><small>${esc(q.desc)}</small>
      ${tag ? `<div class="quest-tags" style="display:flex;flex-wrap:wrap;gap:6px;margin:3px 0 5px">${tag}</div>` : ""}
      <div class="quest-bar"><span class="quest-fill" style="width:${pct}%"></span></div>
      <div class="quest-foot">
        <span class="quest-count">${fmt(Math.min(prog, q.target))}/${fmt(q.target)}</span>
        <span class="quest-reward">${rewardHTML(q)}</span>
      </div>
    </div>
    <button class="btn-quest" data-action="claim" data-quest="${esc(q.id)}" ${claimed || !done ? "disabled" : ""}>${claimed ? '<i class="fa-solid fa-check"></i>' : done ? "Nhận" : '<i class="fa-solid fa-lock"></i>'}</button>
  </div>`;
}
function renderQuests() {
  $("#quest-list").innerHTML = CFG.quests
    .filter((q) => q.scope === "daily")
    .map(questItemHTML)
    .join("");
}
function renderQuestTab() {
  $("#daily-quest-list").innerHTML = CFG.quests
    .filter((q) => q.scope === "daily")
    .map(questItemHTML)
    .join("");
  const allFixed = CFG.quests.filter((q) => q.scope === "fixed");
  const fixedLeft = allFixed.filter((q) => !state.stats.questsClaimed[q.id]);
  $("#fixed-quest-list").innerHTML = fixedLeft.length
    ? fixedLeft.map(questItemHTML).join("")
    : `<div class="empty-note">Đã hoàn thành toàn bộ nhiệm vụ cố định - vinh danh nhà sưu tập!</div>`;
  const flc = $("#fixed-left-count");
  if (flc) flc.textContent = `${fixedLeft.length}/${allFixed.length}`;
}

function updateQuestProgressUI() {
  const s = Math.max(
    0,
    Math.floor((new Date().setHours(24, 0, 0, 0) - Date.now()) / 1000),
  );
  const pad = (n) => String(n).padStart(2, "0");
  const txt = `Làm mới sau ${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
  $$(".daily-reset").forEach((el) => (el.textContent = txt));
  for (const q of CFG.quests) {
    const els = $$(`.quest-item[data-qid="${q.id}"]`);
    if (!els.length || isClaimed(q)) continue;
    const prog = questProgress(q);
    const done = prog >= q.target;
    for (const el of els) {
      $(".quest-fill", el).style.width =
        clamp((prog / q.target) * 100, 0, 100) + "%";
      $(".quest-count", el).textContent =
        `${fmt(Math.min(prog, q.target))}/${fmt(q.target)}`;
      if (done) {
        el.classList.add("claimable");
        const btn = $(".btn-quest", el);
        btn.disabled = false;
        btn.textContent = "Nhận";
      }
    }
    if (done && !ui.questDone.has(q.id)) {
      ui.questDone.add(q.id);
      toast(
        `Nhiệm vụ hoàn thành: "${esc(q.title)}" - bấm Nhận để lấy thưởng!`,
        "success",
        "fa-gift",
      );
      AudioSys.play("quest");
    }
  }
  updateQuestNavBadge();
}

/* ---------- Render: Sách sưu tập ---------- */
function pageHTML(pi) {
  const pack = CFG.packs[pi];
  const chars = DB.byPack[pack.id];
  const owned = chars.filter((c) => state.collection[c.id]).length;
  return `<div class="page-head" style="--pc:${esc(pack.color)}">
      <span class="page-logo">${packArtSVG(pack, 40)}</span>
      <div><b>${esc(pack.name)}</b><small>${owned}/9 linh hồn đã thức tỉnh</small></div>
      <span class="page-num">Trang ${pi + 1}</span>
    </div>
    <div class="page-grid">${chars.map((c) => cardHTML(c, state.collection[c.id], "book")).join("")}</div>`;
}
function renderBookPages() {
  $("#book-left").innerHTML = pageHTML(ui.spread * 2);
  $("#book-right").innerHTML = pageHTML(ui.spread * 2 + 1);
}
function renderBook() {
  renderBookPages();
  const owned = ownedCount();
  const totalChars = CFG.characters.length;
  const totalSpreads = CFG.packs.length;
  $("#book-progress-fill").style.width = (owned / totalChars) * 100 + "%";
  $("#book-progress-text").textContent = `${owned}/${totalChars}`;
  $("#book-indicator").textContent =
    `Trang ${ui.spread * 2 + 1}–${ui.spread * 2 + 2} / ${totalSpreads}`;
  $("#book-prev").disabled = ui.spread === 0 || ui.busyFlip;
  $("#book-next").disabled = ui.spread === totalSpreads - 1 || ui.busyFlip;
}
function flipBook(dir) {
  if (ui.busyFlip) return;
  const target = ui.spread + dir;
  if (target < 0 || target > CFG.packs.length / 2 - 1) return;
  ui.busyFlip = true;
  $("#book-prev").disabled = true;
  $("#book-next").disabled = true;
  AudioSys.play("flip");
  const outEl = dir > 0 ? $("#book-right") : $("#book-left");
  const outCls = dir > 0 ? "flip-out-next" : "flip-out-prev";
  const inCls = dir > 0 ? "flip-in-next" : "flip-in-prev";
  outEl.classList.add(outCls);
  setTimeout(() => {
    ui.spread = target;
    state.bookSpread = target;
    saveState();
    renderBookPages();
    outEl.classList.remove(outCls);
    const inEl = dir > 0 ? $("#book-right") : $("#book-left");
    inEl.classList.add(inCls);
    setTimeout(() => {
      inEl.classList.remove(inCls);
      ui.busyFlip = false;
      renderBook();
    }, 390);
  }, 385);
}

/* ---------- Máy gacha phẩm chữ ---------- */
function renderUpgradeMachine() {
  const wrap = $("#upgrade-body");
  if (!wrap) return;
  const ownedIds = Object.keys(state.collection);
  if (!ownedIds.length) {
    ui.upgChar = null;
    wrap.innerHTML = `<div class="empty-note">Chưa có nhân vật nào để quay phẩm — hãy triệu hồi ở Sảnh trước.</div>`;
    return;
  }
  if (!ui.upgChar || !state.collection[ui.upgChar]) {
    let best = ownedIds[0],
      bestRate = -1;
    for (const id of ownedIds) {
      const r = productionOf(DB.chars[id], state.collection[id]);
      if (r > bestRate) {
        bestRate = r;
        best = id;
      }
    }
    ui.upgChar = best;
    ui.gradeReel = null;
  }
  const char = DB.chars[ui.upgChar];
  const entry = state.collection[ui.upgChar];
  const g = gradeOf(entry);
  const pity = pityOf(entry);
  const pack = DB.packs[char.packId];
  const maxed = g >= GRADE_MAX;
  const cost = maxed ? 0 : gradeRollCost(char, g);
  const dis = ui.gradeSpinning ? "disabled" : "";

  const ladder = GRADES.map((gr, i) => {
    const st =
      i < g ? "passed" : i === g ? "current" : i === g + 1 ? "next" : "future";
    return `<span class="upg-step ${st}" style="--gc:${gr.color}" title="Phẩm ${gr.id} · ×${gr.mult} sản lượng"><b>${gr.id}</b><small>×${gr.mult}</small></span>`;
  }).join(`<i class="upg-arrow fa-solid fa-angle-right"></i>`);

  const reel =
    ui.gradeReel && ui.gradeReel.charId === ui.upgChar ? ui.gradeReel : null;
  const shown = reel ? reel.idx : g;
  const reelNote = reel
    ? reel.forced
      ? `<span class="gr-note forced"><i class="fa-solid fa-shield-heart"></i> BẢO HIỂM KÍCH HOẠT — +1 bậc!</span>`
      : reel.improved
        ? `<span class="gr-note up"><i class="fa-solid fa-angles-up"></i> LÊN PHẨM! ${GRADES[reel.from].id} → ${GRADES[reel.idx].id}</span>`
        : `<span class="gr-note stay">Chưa vượt phẩm ${GRADES[g].id} — bảo hiểm ${pity}/${GRADE_PITY}</span>`
    : maxed
      ? `<span class="gr-note forced"><i class="fa-solid fa-crown"></i> Phẩm chữ tối đa!</span>`
      : `<span class="gr-note idle">Phẩm hiện tại — quay để thử vận may</span>`;

  const odds = GRADES.map(
    (gr, i) =>
      `<span class="go-chip ${i > g ? "win" : ""}" style="--gc:${gr.color}" title="Tỉ lệ quay ra ${gr.id} · ×${gr.mult} sản lượng"><b>${gr.id}</b><small>${fmtRate(gr.weight)}%</small></span>`,
  ).join("");

  wrap.innerHTML = `<div class="upg-left">
    <span class="upg-label"><i class="fa-solid fa-user-pen"></i> Linh hồn đang chọn</span>
    <div class="upg-preview" id="upg-preview">
      <button type="button" class="upg-preview-btn" data-action="open-picker" ${dis} title="Nhấn để chọn nhân vật khác" aria-label="Đổi nhân vật để quay phẩm chữ">
        ${cardHTML(char, entry, "reveal")}
        <span class="upg-swap-badge"><i class="fa-solid fa-repeat"></i> Đổi nhân vật</span>
      </button>
    </div>
    <p class="hint upg-pick-hint"><i class="fa-solid fa-hand-pointer"></i> Nhấn vào thẻ để mở danh sách linh hồn.</p>
    <div class="upg-mini-meta">
      <span><i class="fa-solid fa-coins"></i>Sản lượng: <b>${fmtRate(productionOf(char, entry))}$/s</b></span>
      <span><i class="fa-solid fa-dice"></i>Đã quay <b>${fmt(entry.rolls || 0)}</b> lần</span>
    </div>
  </div>
  <div class="upg-right">
    <div class="upg-name-row"><b>${esc(char.name)}</b>${packChip(pack)}${rarityChip(entry.rarity)}<span class="lv-chip">Lv ${entry.level}</span>${gradeChip(g)}</div>
    <div class="upg-ladder">${ladder}</div>
    <div class="grade-reel ${reel ? "landed" : ""}" id="grade-reel" style="--gc:${GRADES[shown].color}">
      <span class="gr-letter" id="grade-reel-letter">${GRADES[shown].id}</span>
      ${reelNote}
    </div>
    ${
      maxed
        ? `<div class="upg-max"><i class="fa-solid fa-crown"></i> Đã đạt <b>ZZ</b> — phẩm chữ tối đa, sản lượng ×${GRADES[GRADE_MAX].mult}!</div>`
        : `<div class="gacha-odds">${odds}</div>
    <div class="pity-row" title="Quay ${GRADE_PITY} lần liên tiếp không vượt phẩm hiện tại sẽ được tự động nâng 1 bậc. Lên phẩm sẽ reset bảo hiểm.">
      <span><i class="fa-solid fa-shield-heart"></i> Bảo hiểm</span>
      <span class="pity-track"><span class="pity-fill" style="width:${(pity / GRADE_PITY) * 100}%"></span></span>
      <b>${pity}/${GRADE_PITY}</b>
    </div>
    <div class="gacha-btns">
      <button class="btn btn-gold btn-gacha" id="gacha-btn-1" data-action="grade-roll" data-n="1" ${dis}>
        <i class="fa-solid fa-dice"></i> QUAY · ${fmt(cost)}$
      </button>
      <button class="btn btn-gacha x10" id="gacha-btn-10" data-action="grade-roll" data-n="10" ${dis}>
        <i class="fa-solid fa-dice"></i> QUAY ×10 · ${fmt(cost * 10)}$ <small>đảm bảo ≥1 bậc</small>
      </button>
    </div>
    <p class="hint gacha-scale-hint"><i class="fa-solid fa-circle-info"></i> Chữ quay ra cao hơn sẽ thay thế phẩm hiện tại — không bao giờ tụt. Giá quay theo pack & phẩm chữ (×1.9 mỗi bậc): pack càng cao, chữ càng cao, quay càng đắt.</p>`
    }
  </div>`;
  updateUpgradeAffordUI();
}
function updateUpgradeAffordUI() {
  const b1 = $("#gacha-btn-1");
  if (!b1 || !ui.upgChar || !state.collection[ui.upgChar]) return;
  const g = gradeOf(state.collection[ui.upgChar]);
  if (g >= GRADE_MAX) return;
  const cost = gradeRollCost(DB.chars[ui.upgChar], g);
  b1.classList.toggle("cant-afford", state.dollars < cost);
  const b10 = $("#gacha-btn-10");
  if (b10) b10.classList.toggle("cant-afford", state.dollars < cost * 10);
  /* ---------- Bộ chọn linh hồn: nhấn vào thẻ ở Máy Phẩm Chữ ---------- */
  ui.pickerPack = "all";
  ui.pickerQuery = "";
  ui.pickerOpen = false;

  const foldVN = (s) =>
    String(s)
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d");

  function ensureCharPicker() {
    let ov = $("#char-picker-overlay");
    if (!ov) {
      ov = document.createElement("div");
      ov.id = "char-picker-overlay";
      ov.className = "overlay hidden";
      ov.setAttribute("role", "dialog");
      ov.setAttribute("aria-modal", "true");
      ov.setAttribute("aria-label", "Chọn nhân vật để quay phẩm chữ");
      document.body.appendChild(ov);
      ov.addEventListener("click", (e) => {
        if (e.target === e.currentTarget) closeCharPicker();
      });
    }
    return ov;
  }

  function openCharPicker() {
    if (ui.pickerOpen) return;
    if (ui.gradeSpinning) {
      toast("Đang quay — chờ kết quả đã nhé.", "info");
      return;
    }
    if (!Object.keys(state.collection).length) {
      toast(
        "Chưa có linh hồn nào để chọn — hãy triệu hồi ở Sảnh trước.",
        "info",
      );
      return;
    }
    if (ui.pickerPack !== "all" && !DB.packs[ui.pickerPack])
      ui.pickerPack = "all";
    const ov = ensureCharPicker();
    ui.pickerOpen = true;
    ov.innerHTML = `<div class="picker-box">
    <button class="overlay-close" data-action="close-picker" aria-label="Đóng"><i class="fa-solid fa-xmark"></i></button>
    <div class="picker-head">
      <span class="picker-sigil">${brandSigilSVG()}</span>
      <div><b>Chọn Linh Hồn Quay Phẩm</b><small>Nhấn vào một nhân vật để đưa vào Máy Gacha Phẩm Chữ — chỉ linh hồn đã thức tỉnh mới quay được phẩm.</small></div>
    </div>
    <label class="picker-search-wrap"><i class="fa-solid fa-magnifying-glass"></i><input id="picker-search" type="search" placeholder="Tìm linh hồn... (gõ không dấu cũng được)" autocomplete="off" aria-label="Tìm nhân vật"></label>
    <div class="picker-packs" id="picker-packs"></div>
    <div class="picker-grid" id="picker-grid"></div>
    <div class="picker-foot"><span id="picker-count"></span><span class="hint"><i class="fa-solid fa-keyboard"></i> Esc để đóng</span></div>
  </div>`;
    ov.classList.remove("hidden");
    const inp = $("#picker-search");
    if (inp) inp.value = ui.pickerQuery;
    updateCharPickerGrid();
    AudioSys.play("flip");
    if (inp) inp.focus();
    const sel = $(".pick-tile.selected", ov);
    if (sel) sel.scrollIntoView({ block: "nearest" });
  }

  function pickerTileHTML(c) {
    const e = state.collection[c.id];
    const p = DB.packs[c.packId];
    const g = gradeOf(e);
    const sel = c.id === ui.upgChar;
    return `<button type="button" class="pick-tile r${e.rarity} ${sel ? "selected" : ""}" data-action="pick-char" data-char="${esc(c.id)}" style="--pc:${esc(p.color)}" aria-pressed="${sel}" aria-label="${esc(c.name)}, phẩm ${GRADES[g].id}, cấp ${e.level}" title="${esc(c.name)} · phẩm ${GRADES[g].id} · Lv ${e.level}">
    <span class="pick-art">${artHTML(c, true)}
      <span class="pick-pack">${packArtSVG(p, 16)}</span>
      <span class="pick-grade" style="--gc:${GRADES[g].color}">${GRADES[g].id}</span>
      ${sel ? `<span class="pick-check"><i class="fa-solid fa-check"></i></span>` : ""}
    </span>
    <span class="pick-name">${esc(c.name)}</span>
    <span class="pick-meta">${rarityChip(e.rarity)}<span class="lv-chip">Lv ${e.level}</span></span>
    <span class="pick-prod"><i class="fa-solid fa-coins"></i>${fmtRate(productionOf(c, e))}$/s</span>
  </button>`;
  }

  function updateCharPickerGrid() {
    const grid = $("#picker-grid");
    if (!grid) return;
    const q = foldVN(ui.pickerQuery.trim());
    const list = [];
    for (const p of CFG.packs) {
      if (ui.pickerPack !== "all" && ui.pickerPack !== p.id) continue;
      for (const c of DB.byPack[p.id]) {
        if (!state.collection[c.id]) continue;
        if (q && !foldVN(c.name).includes(q)) continue;
        list.push(c);
      }
    }
    const packsEl = $("#picker-packs");
    if (packsEl) {
      packsEl.innerHTML =
        `<button type="button" class="picker-chip ${ui.pickerPack === "all" ? "active" : ""}" data-action="picker-pack" data-pack="all"><i class="fa-solid fa-layer-group"></i>Tất cả<b>${ownedCount()}</b></button>` +
        CFG.packs
          .map((p) => {
            const n = ownedInPack(p.id);
            return `<button type="button" class="picker-chip ${ui.pickerPack === p.id ? "active" : ""} ${n ? "" : "none"}" data-action="picker-pack" data-pack="${esc(p.id)}" style="--pc:${esc(p.color)}" title="${esc(p.name)} · ${n}/9 linh hồn">${packArtSVG(p, 16)}${esc(p.name)}<b>${n}</b></button>`;
          })
          .join("");
    }
    grid.innerHTML = list.length
      ? list.map(pickerTileHTML).join("")
      : `<div class="picker-empty"><i class="fa-solid fa-ghost"></i><p>${
          q
            ? `Không tìm thấy linh hồn nào khớp “${esc(ui.pickerQuery.trim())}”.`
            : ui.pickerPack !== "all"
              ? `Chưa thức tỉnh linh hồn nào thuộc pack ${esc(DB.packs[ui.pickerPack].name)} — hãy mở pack này trước.`
              : "Chưa có linh hồn nào."
        }</p></div>`;
    const cnt = $("#picker-count");
    if (cnt)
      cnt.innerHTML = `Đang hiển thị <b>${list.length}</b> / ${ownedCount()} linh hồn đã thức tỉnh`;
  }

  function closeCharPicker(silent = false) {
    const ov = $("#char-picker-overlay");
    if (!ov || ov.classList.contains("hidden")) return;
    ov.classList.add("hidden");
    ov.innerHTML = "";
    ui.pickerOpen = false;
    if (!silent) AudioSys.play("click");
    const btn = $("#upg-preview .upg-preview-btn");
    if (btn) btn.focus({ preventScroll: true });
  }

  function choosePickerChar(id) {
    if (ui.gradeSpinning) {
      toast("Đang quay — chờ kết quả đã nhé.", "info");
      return;
    }
    if (!id || !state.collection[id]) return;
    const changed = ui.upgChar !== id;
    ui.upgChar = id;
    ui.gradeReel = null;
    closeCharPicker(true);
    renderUpgradeMachine();
    if (changed) {
      const pv = $("#upg-preview");
      if (pv) {
        pv.classList.remove("upg-flash");
        void pv.offsetWidth;
        pv.classList.add("upg-flash");
        setTimeout(() => pv.classList.remove("upg-flash"), 900);
      }
      AudioSys.play("refresh");
    } else {
      AudioSys.play("click");
    }
  }

  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-action]");
    if (!el || el.disabled) return;
    switch (el.dataset.action) {
      case "open-picker":
        openCharPicker();
        break;
      case "close-picker":
        closeCharPicker();
        break;
      case "pick-char":
        choosePickerChar(el.dataset.char);
        break;
      case "picker-pack":
        ui.pickerPack = el.dataset.pack;
        updateCharPickerGrid();
        AudioSys.play("click");
        break;
    }
  });

  document.addEventListener("input", (e) => {
    if (e.target && e.target.id === "picker-search") {
      ui.pickerQuery = e.target.value;
      updateCharPickerGrid();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (!ui.pickerOpen) return;
    if (e.key === "Escape") {
      closeCharPicker();
      return;
    }
    if (e.key === "Tab") {
      const ov = $("#char-picker-overlay");
      if (!ov) return;
      const focusables = $$("button, input", ov).filter(
        (el) => !el.disabled && el.offsetParent !== null,
      );
      if (!focusables.length) return;
      const first = focusables[0],
        last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        last.focus();
        e.preventDefault();
      } else if (!e.shiftKey && document.activeElement === last) {
        first.focus();
        e.preventDefault();
      }
    }
  });
}
/* Hiệu ứng quay: chữ chạy nhanh rồi chậm dần, kết quả đã chốt trong state */
function spinGradeReel(done) {
  let ticks = 0,
    finished = false;
  const finish = () => {
    if (!finished) {
      finished = true;
      done();
    }
  };
  const step = () => {
    const el = $("#grade-reel-letter");
    const box = $("#grade-reel");
    if (!el || !box) return finish();
    ticks++;
    if (ticks >= 14) {
      box.classList.remove("spinning");
      return finish();
    }
    const r = Math.floor(Math.random() * GRADES.length);
    el.textContent = GRADES[r].id;
    box.style.setProperty("--gc", GRADES[r].color);
    if (ticks % 2 === 0) AudioSys.play("click");
    setTimeout(step, 40 + ticks * ticks * 1.1);
  };
  const box = $("#grade-reel");
  if (box) box.classList.add("spinning");
  step();
}
function doGradeRoll(n) {
  if (ui.gradeSpinning) return;
  const id = ui.upgChar;
  const entry = id && state.collection[id];
  if (!entry) {
    toast("Hãy chọn một nhân vật đã sở hữu.", "info");
    return;
  }
  const char = DB.chars[id];
  const from = gradeOf(entry);
  if (from >= GRADE_MAX) {
    toast("Nhân vật này đã đạt phẩm chữ ZZ tối đa!", "info");
    return;
  }
  n = Number(n) === 10 ? 10 : 1;
  const unit = gradeRollCost(char, from);
  if (state.dollars < unit * n) {
    toast(
      `Không đủ Dollar! Quay ${n > 1 ? "×10" : "1 lần"} cần ${fmt(unit * n)}$, bạn có ${fmt(state.dollars)}$.`,
      "error",
    );
    AudioSys.play("error");
    return;
  }
  ui.gradeSpinning = true;
  state.dollars -= unit * n;
  let ups = 0,
    forced = 0,
    performed = 0,
    lastRolled = from,
    lastForced = false;
  for (let i = 0; i < n; i++) {
    const g = gradeOf(entry);
    if (g >= GRADE_MAX) break;
    performed++;
    entry.rolls = (entry.rolls || 0) + 1;
    const r = rollGradeIdx();
    lastRolled = r;
    lastForced = false;
    if (r > g) {
      entry.grade = r;
      entry.gradePity = 0;
      ups++;
    } else {
      entry.gradePity = (entry.gradePity || 0) + 1;
      if (entry.gradePity >= GRADE_PITY) {
        entry.grade = g + 1;
        entry.gradePity = 0;
        ups++;
        forced++;
        lastForced = true;
        lastRolled = g + 1;
      }
    }
  }
  if (performed < n) state.dollars += unit * (n - performed); // chạm ZZ giữa chừng → hoàn tiền phần dư
  const finalG = gradeOf(entry);
  const improved = finalG > from;
  ui.gradeReel = {
    charId: id,
    idx: improved ? finalG : lastRolled,
    from,
    improved,
    forced: n === 1 && lastForced,
  };
  saveState();
  renderHUD();
  const sel = $("#upg-select");
  if (sel) sel.disabled = true;
  const b1 = $("#gacha-btn-1");
  if (b1) b1.disabled = true;
  const b10 = $("#gacha-btn-10");
  if (b10) b10.disabled = true;
  spinGradeReel(() => {
    ui.gradeSpinning = false;
    renderHUD();
    renderIncome();
    renderUpgradeMachine();
    if (improved) {
      const pv = $("#upg-preview");
      if (pv) pv.classList.add("upg-flash");
      AudioSys.play("reveal", finalG);
      toast(
        n > 1
          ? `Quay ×${performed}: ${esc(char.name)} ${GRADES[from].id} → ${GRADES[finalG].id} — ${ups} lần lên phẩm${forced ? ` (${forced} bảo hiểm)` : ""}!`
          : lastForced
            ? `BẢO HIỂM! ${esc(char.name)} được nâng lên phẩm ${GRADES[finalG].id}!`
            : `${esc(char.name)} quay ra ${GRADES[finalG].id} — LÊN PHẨM! Sản lượng ×${GRADES[finalG].mult}.`,
        finalG >= 9 ? "relic" : "gold",
        "fa-dice",
      );
    } else {
      AudioSys.play("skip");
      toast(
        `Quay ra ${GRADES[lastRolled].id} — chưa vượt phẩm ${GRADES[from].id}. Bảo hiểm ${pityOf(entry)}/${GRADE_PITY}.`,
        "info",
        "fa-dice",
      );
    }
  });
}

/* ---------- Render: Shop ---------- */
function renderShop() {
  $("#shop-packs").innerHTML = CFG.packs
    .map((p) => {
      const chars = DB.byPack[p.id];
      const rc = relicPriceFor(p.id);
      const sigils = chars
        .map((c) => {
          const e = state.collection[c.id];
          return `<span class="mini-sigil ${e ? "owned r" + e.rarity : ""}" title="${e ? esc(c.name) : "???"}"><i class="fa-solid ${esc(c.icon || "fa-user")}"></i></span>`;
        })
        .join("");
      return `<div class="panel shop-pack" style="--pc:${esc(p.color)}">
        <div class="shop-pack-head"><span class="pack-logo">${packArtSVG(p, 62)}</span><div><b>${esc(p.name)}</b><small>${esc(p.tagline || "")}</small></div></div>
        <div class="shop-rows">
          <span>Giá cơ bản</span><b>${fmt(p.basePrice)}$</b>
          <span>Giá hiện tại (theo sở hữu)</span><b class="price-now">${fmt(priceFor(p.id))}$</b>
          <span>Sở hữu trong pack</span><b>${ownedInPack(p.id)}/9 · ×${Math.pow(PACK_PRICE_GROWTH, ownedInPack(p.id)).toFixed(2)}</b>
          <span>Giá mua lẻ (x1.1)</span><b class="price-single">${fmt(singlePriceFor(p.id))}$</b>
          <span>Giá Relic (mở ngay)</span><b class="price-relic">${rc} Relic</b>
          <span>Thời gian khai mở</span><b>${fmtOpenTime(openSecondsFor(p.id))}</b>
          <span>Tỉ lệ xuất hiện</span><b>${fmtRate(p.appearWeight)}%</b>
          <span>Nhân vật độc quyền</span><b>${chars.length}</b>
          <span>Hệ số sản xuất</span><b>×${p.productionMultiplier}</b>
        </div>
        <div class="sigil-strip">${sigils}</div>
        <div class="shop-buy-row">
          <button class="btn btn-gold" data-action="buy-single" data-pack="${esc(p.id)}"><i class="fa-solid fa-cart-shopping"></i> Mua lẻ x1.1</button>
          <button class="btn btn-ghost" data-action="goto-lobby"><i class="fa-solid fa-wand-sparkles"></i> Sảnh</button>
        </div>
        <button class="btn btn-relic btn-buy-relic" data-action="buy-relic" data-pack="${esc(p.id)}" title="Mua bằng Relic Coin - khai mở tức thì, không cần chờ">
          <i class="fa-solid fa-dharmachakra"></i> ${rc} Relic · Mở ngay
        </button>
      </div>`;
    })
    .join("");

  const maxW = Math.max(...DB.rarities.map((r) => r.weight));
  $("#rarity-table").innerHTML =
    `<div class="odd-row odd-head"><span>Phẩm chất</span><span>Tỉ lệ</span><span class="odd-pct">Xuất hiện</span><span class="odd-mult">Hệ số $</span></div>` +
    DB.rarities
      .map(
        (r, i) =>
          `<div class="odd-row r${i}"> <span>${rarityChip(i)}</span> <span class="odd-bar"><span style="width:${clamp((r.weight / maxW) * 100, 2, 100)}%"></span></span> <span class="odd-pct">${fmtRate(r.weight)}%</span> <span class="odd-mult">×${r.productionMultiplier}</span> </div>`,
      )
      .join("");

  renderOpeningQueue();
  renderUpgradeMachine();
  updateShopNavBadge();
  updateShopAffordUI();
}

/* ---------- Render: Statistics ---------- */
function renderStats() {
  const rate = totalRate();
  const tiles = [
    {
      icon: "fa-book-open",
      label: "Nhân vật đã khám phá",
      value: `${ownedCount()}/${CFG.characters.length}`,
      c: "#6ea8ff",
    },
    {
      icon: "fa-sack-dollar",
      label: "Tổng Dollar đã kiếm",
      value: fmt(state.stats.totalEarned) + "$",
      c: "#f0c75e",
    },
    {
      icon: "fa-bolt",
      label: "Tổng sản lượng",
      value: fmtRate(rate) + "$/s",
      c: "#35d98b",
    },
    {
      icon: "fa-rotate",
      label: "Lần đổi mới bộ ba",
      value: fmt(state.stats.totalRefreshes),
      c: "#ff8fb8",
    },
  ];
  $("#stats-grid").innerHTML = tiles
    .map(
      (t) =>
        `<div class="stat-tile" style="--tc:${t.c}"><i class="fa-solid ${t.icon}"></i><b>${t.value}</b><small>${t.label}</small></div>`,
    )
    .join("");

  const counts = CFG.packs.map((p) => state.stats.packsOpened[p.id] || 0);
  const maxC = Math.max(1, ...counts);
  $("#stats-pack-bars").innerHTML = CFG.packs
    .map(
      (p, i) =>
        `<div class="bar-row" style="--pc:${esc(p.color)}">
      <span class="bar-label">${packArtSVG(p, 20)}${esc(p.name)}</span>
      <span class="bar-track"><span style="width:${(counts[i] / maxC) * 100}%;background:linear-gradient(90deg,${esc(p.color)},#f0c75e);box-shadow:0 0 8px ${esc(p.color)}"></span></span>
      <span class="bar-val">${fmt(counts[i])}</span>
    </div>`,
    )
    .join("");

  const rc = state.stats.rarityCounts;
  const total = state.stats.totalOpened;
  const maxR = Math.max(1, ...rc);
  $("#stats-rarity-dist").innerHTML =
    total === 0
      ? `<div class="empty-note">Chưa mở pack nào - hãy triệu hồi ở sảnh để bắt đầu thống kê.</div>`
      : DB.rarities
          .map(
            (r, i) =>
              `<div class="dist-row r${i}">
        <span>${rarityChip(i)}</span>
        <span class="bar-track"><span style="width:${(rc[i] / maxR) * 100}%;background:linear-gradient(90deg,var(--rc2),var(--rc));box-shadow:0 0 8px var(--rc)"></span></span>
        <span class="bar-val"><b>${fmt(rc[i])}</b> · ${total ? fmtRate((rc[i] / total) * 100) : "0,0"}%</span>
      </div>`,
          )
          .join("");

  let bestId = null,
    bestRate = -1;
  for (const [id, e] of Object.entries(state.collection)) {
    const r = productionOf(DB.chars[id], e);
    if (r > bestRate) {
      bestRate = r;
      bestId = id;
    }
  }
  $("#stats-best-char").innerHTML = bestId
    ? (() => {
        const c = DB.chars[bestId],
          e = state.collection[bestId];
        return `<div class="best-char-wrap">${cardHTML(c, e, "mini")}
          <div class="best-char-info"><b>${esc(c.name)}</b>
            <span>${packChip(DB.packs[c.packId])} ${rarityChip(e.rarity)} <span class="lv-chip">Lv ${e.level}</span></span>
            <span class="big-rate"><i class="fa-solid fa-coins"></i> ${fmtRate(bestRate)}$/s</span>
            <span class="hint">Bấm vào thẻ để xem chi tiết.</span>
          </div></div>`;
      })()
    : `<div class="empty-note">Chưa sở hữu nhân vật nào.</div>`;

  const bi = state.stats.bestRarityIdx;
  $("#stats-best-rarity").innerHTML =
    bi >= 0
      ? `<div class="best-rarity-wrap r${bi}">${rarityChip(bi)}
        <span class="hint">Đã nhận ${fmt(state.stats.rarityCounts[bi])} lần · hệ số sản xuất ×${DB.rarities[bi].productionMultiplier}</span>
        <span class="hint">Bậc ${bi + 1}/11 trong thang phẩm chất.</span></div>`
      : `<div class="empty-note">Chưa nhận phẩm chất nào - mở pack đầu tiên đi!</div>`;
}

/* ---------- Overlay: kết quả mở pack ---------- */
function showReveal({ char, rIdx, outcome, pack }) {
  const rar = DB.rarities[rIdx];
  const entry = state.collection[char.id];
  const need = expToNext(entry.level);
  const pct = clamp((entry.exp / need) * 100, 0, 100);
  const ov = $("#reveal-overlay");
  ov.style.setProperty("--rc", rar.color);
  const badges = [];
  if (outcome.isNew) {
    badges.push(
      `<div class="rv-badge rv-new"><i class="fa-solid fa-star"></i> NHÂN VẬT MỚI! Đã ghi vào Sách Sưu Tập.</div>`,
    );
  } else {
    badges.push(
      `<div class="rv-badge rv-exp"><i class="fa-solid fa-bolt"></i> Bản sao → +${fmt(outcome.expGained)} EXP</div>`,
    );
    if (outcome.rarityUp) {
      badges.push(
        `<div class="rv-badge rv-quality"><i class="fa-solid fa-gem"></i> NÂNG PHẨM CHẤT: ${esc(DB.rarities[outcome.prevRarityIdx].name)} → ${esc(rar.name)}!</div>`,
      );
    }
    if (outcome.levelsGained > 0) {
      badges.push(
        `<div class="rv-badge rv-level"><i class="fa-solid fa-angles-up"></i> LEVEL UP! +${outcome.levelsGained} cấp → Lv ${entry.level}</div>`,
      );
    }
  }
  ov.innerHTML = `
    <div class="reveal-fx"><div class="reveal-rays"></div><div class="reveal-flash"></div></div>
    <div class="reveal-body">
      <div class="reveal-card-wrap"><div class="reveal-inner">
        <div class="reveal-face reveal-back" style="--pc:${esc(pack.color)}">${packArtSVG(pack, 96)}<span>${esc(pack.name)}</span></div>
        <div class="reveal-face reveal-front">${cardHTML(char, entry, "reveal")}</div>
      </div></div>
      <div class="reveal-info">
        <div class="reveal-name">${esc(char.name)}</div>
        <div class="reveal-title">${esc(char.title || "")}</div>
        <div class="reveal-chips">${packChip(pack)} <span class="rarity-chip r${rIdx}">${esc(rar.name)}</span> <span class="lv-chip">Lv ${entry.level}</span></div>
        <div class="reveal-prod"><i class="fa-solid fa-coins"></i>Sản lượng: <b>${fmtRate(productionOf(char, entry))}$/s</b></div>
        <div class="reveal-badges">${badges.join("")}</div>
        ${
          !outcome.isNew
            ? `<div><div class="exp-track"><span class="exp-fill" data-w="${pct}"></span></div>
          <div class="exp-label">EXP ${fmt(entry.exp)} / ${fmt(need)} (Lv ${entry.level})</div></div>`
            : ""
        }
        <div class="reveal-actions">
          <button class="btn btn-gold" data-action="close-reveal"><i class="fa-solid fa-check"></i> Tiếp tục</button>
          <button class="btn btn-ghost" data-action="reveal-book" data-char="${esc(char.id)}"><i class="fa-solid fa-book-open"></i> Xem trong sách</button>
        </div>
      </div>
    </div>`;
  ov.classList.remove("hidden");
  ui.revealAt = Date.now();
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const f = $(".exp-fill", ov);
      if (f) f.style.width = f.dataset.w + "%";
    }),
  );
  AudioSys.play("reveal", rIdx);
  if (outcome.levelsGained > 0) setTimeout(() => AudioSys.play("level"), 650);
  if (outcome.rarityUp) setTimeout(() => AudioSys.play("quality"), 900);
}
function hideReveal() {
  const ov = $("#reveal-overlay");
  ov.classList.add("hidden");
  ov.innerHTML = "";
  ui.busy = false;
  syncPendingPrices();
  renderMachine();
}

/* ---------- Overlay: chi tiết thẻ ---------- */
function showDetail(charId) {
  const char = DB.chars[charId];
  if (!char) return;
  const entry = state.collection[charId];
  const pack = DB.packs[char.packId];
  const ov = $("#detail-overlay");
  let info;
  if (entry) {
    const rar = DB.rarities[entry.rarity];
    const need = expToNext(entry.level);
    const pct = clamp((entry.exp / need) * 100, 0, 100);
    const lm = 1 + (entry.level - 1) * CFG.economy.level.perLevelBonus;
    const gr = GRADES[gradeOf(entry)];
    info = `<div class="detail-name">${esc(char.name)}</div>
      <div class="detail-title">${esc(char.title || "")}</div>
      <div class="reveal-chips">${packChip(pack)} <span class="rarity-chip r${entry.rarity}">${esc(rar.name)}</span></div>
      <div class="detail-rows">
        <span>Level</span><b>Lv ${entry.level}${entry.level >= CFG.economy.level.maxLevel ? " (MAX)" : ""}</b>
        <span>Phẩm chữ</span><b style="color:${gr.color}">${gr.id} · ×${gr.mult}</b>
        <span>EXP</span><b>${fmt(entry.exp)} / ${fmt(need)}</b>
        <span>Tỉ lệ rơi trong pack</span><b>${fmtRate(char.dropWeight)}%</b>
        <span>Sản lượng</span><b class="detail-rate">${fmtRate(productionOf(char, entry))}$/s</b>
      </div>
      <div class="exp-track"><span class="exp-fill" data-w="${pct}"></span></div>
      <div class="formula-chips">
        <span class="f-chip">Cơ bản ${char.baseProduction}</span>
        <span class="f-chip">Pack ×${pack.productionMultiplier}</span>
        <span class="f-chip">Phẩm ×${rar.productionMultiplier}</span>
        <span class="f-chip">Hiếm ×${scarcityMult(char.dropWeight).toFixed(2)}</span>
        <span class="f-chip">Level ×${lm.toFixed(2)}</span>
        <span class="f-chip">Phẩm chữ ×${gr.mult}</span>
      </div>
      <p class="hint">Bản sao trùng sẽ chuyển thành EXP; phẩm chất cao hơn sẽ nâng cấp thẻ, không bao giờ hạ cấp. Thu nhập chỉ chạy khi web đang mở.</p>
      <div><button class="btn btn-relic" data-action="goto-upgrade" data-char="${esc(char.id)}"><i class="fa-solid fa-angles-up"></i> Nâng phẩm chữ tại Cửa Hàng</button></div>`;
  } else {
    info = `<div class="detail-name">???</div>
      <div class="detail-title">Linh hồn chưa thức tỉnh</div>
      <div class="reveal-chips">${packChip(pack)}</div>
      <div class="detail-rows">
        <span>Trạng thái</span><b>Chưa khám phá</b>
        <span>Tỉ lệ rơi trong pack</span><b>${fmtRate(char.dropWeight)}%</b>
        <span>Giá pack hiện tại</span><b>${fmt(priceFor(pack.id))}$</b>
      </div>
      <p class="hint">Triệu hồi pack <b style="color:${esc(pack.color)}">${esc(pack.name)}</b> tại sảnh để có cơ hội đánh thức linh hồn này.</p>
      <div><button class="btn btn-gold" data-action="goto-lobby"><i class="fa-solid fa-wand-sparkles"></i> Đến Máy Triệu Hồi</button></div>`;
  }
  ov.innerHTML = `<div class="detail-box">
    <button class="overlay-close" data-action="close-detail" aria-label="Đóng"><i class="fa-solid fa-xmark"></i></button>
    ${cardHTML(char, entry, "detail")}
    <div class="detail-info">${info}</div>
  </div>`;
  ov.classList.remove("hidden");
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const f = $(".exp-fill", ov);
      if (f) f.style.width = f.dataset.w + "%";
    }),
  );
}
function hideDetail() {
  const ov = $("#detail-overlay");
  ov.classList.add("hidden");
  ov.innerHTML = "";
}

/* ---------- Overlay: xác nhận ---------- */
function showConfirmReset() {
  const ov = $("#confirm-overlay");
  ov.innerHTML = `<div class="confirm-box">
    <button class="overlay-close" data-action="close-confirm" aria-label="Đóng"><i class="fa-solid fa-xmark"></i></button>
    <h3><i class="fa-solid fa-triangle-exclamation" style="color:var(--danger)"></i> Xóa toàn bộ dữ liệu?</h3>
    <p>Toàn bộ Dollar, Relic Coin, bộ sưu tập, cấp độ và thống kê sẽ bị xóa vĩnh viễn khỏi trình duyệt này. Hành động không thể hoàn tác.</p>
    <div class="confirm-actions">
      <button class="btn btn-ghost" data-action="close-confirm"><i class="fa-solid fa-xmark"></i> Hủy</button>
      <button class="btn btn-danger" data-action="confirm-reset"><i class="fa-solid fa-trash-can"></i> Xóa vĩnh viễn</button>
    </div>
  </div>`;
  ov.classList.remove("hidden");
}
function hideConfirm() {
  const ov = $("#confirm-overlay");
  ov.classList.add("hidden");
  ov.innerHTML = "";
}
function doReset() {
  try {
    localStorage.removeItem(CFG.meta.saveKey);
  } catch (e) {}
  location.reload();
}

/* ---------- Toast ---------- */
function toast(msg, type = "info", icon) {
  const icons = {
    info: "fa-circle-info",
    success: "fa-circle-check",
    warn: "fa-triangle-exclamation",
    error: "fa-circle-xmark",
    gold: "fa-coins",
    relic: "fa-dharmachakra",
  };
  const stack = $("#toast-stack");
  if (!stack) return;
  const el = document.createElement("div");
  el.className = "toast t-" + type;
  el.innerHTML = `<i class="fa-solid ${icon || icons[type] || icons.info}"></i><span>${msg}</span>`;
  stack.appendChild(el);
  while (stack.children.length > 5) stack.firstChild.remove();
  setTimeout(() => {
    el.classList.add("out");
    setTimeout(() => el.remove(), 320);
  }, 3800);
}

/* ---------- Điều hướng ---------- */
function setView(v) {
  if (!["lobby", "book", "shop", "quests", "stats"].includes(v)) return;
  ui.view = v;
  $$(".view").forEach((s) =>
    s.classList.toggle("active", s.id === "view-" + v),
  );
  $$(".nav-btn").forEach((b) =>
    b.classList.toggle("active", b.dataset.view === v),
  );
  if (v === "book") renderBook();
  if (v === "shop") renderShop();
  if (v === "stats") renderStats();
  if (v === "quests") renderQuestTab();
  if (v === "lobby") {
    renderMachine();
    renderTrio(false);
    updateIncomeUI();
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

/* ---------- Render tổng ---------- */
function renderAll() {
  renderHUD();
  renderSound();
  renderMachine();
  renderTrio(false);
  renderIncome();
  renderQuests();
  renderQuestTab();
  renderBook();
  renderShop();
  renderStats();
}

/* ---------- Sự kiện (delegation) ---------- */
const ACTIONS = {
  nav: (el) => {
    AudioSys.play("click");
    setView(el.dataset.view);
  },
  "goto-lobby": () => {
    hideDetail();
    AudioSys.play("click");
    setView("lobby");
  },
  summon: () => doSummon(),
  buy: (el) => openSlot(Number(el.dataset.slot)),
  skip: (el) => skipSlot(Number(el.dataset.slot)),
  refresh: () => doRefresh(),
  "buy-single": (el) => buySingle(el.dataset.pack),
  "open-queued": (el) => openQueuedPack(el.dataset.uid),
  "buy-relic": (el) => buyWithRelic(el.dataset.pack),
  "finish-opening": (el) => finishOpening(el.dataset.uid),
  "finish-all": () => finishAllOpening(),
  "grade-roll": (el) => doGradeRoll(el.dataset.n),
  "goto-upgrade": (el) => {
    if (ui.gradeSpinning) {
      toast("Đang quay — chờ kết quả đã nhé.", "info");
      return;
    }
    hideDetail();
    ui.upgChar = el.dataset.char;
    ui.gradeReel = null;
    setView("shop");
    $("#upgrade-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
  },
  collect: () => collectIncome(),
  claim: (el) => claimQuest(el.dataset.quest),
  card: (el) => {
    AudioSys.play("click");
    showDetail(el.dataset.char);
  },
  "flip-next": () => flipBook(1),
  "flip-prev": () => flipBook(-1),
  sound: () => {
    state.settings.sound = !state.settings.sound;
    saveState();
    renderSound();
    if (state.settings.sound) AudioSys.play("click");
    toast(
      state.settings.sound ? "Âm thanh đã BẬT." : "Âm thanh đã TẮT.",
      "info",
      state.settings.sound ? "fa-volume-high" : "fa-volume-xmark",
    );
  },
  "close-reveal": () => hideReveal(),
  "reveal-book": (el) => {
    const id = el.dataset.char;
    hideReveal();
    const pi = CFG.packs.findIndex((p) => p.id === DB.chars[id].packId);
    ui.spread = Math.floor(pi / 2);
    state.bookSpread = ui.spread;
    saveState();
    setView("book");
    showDetail(id);
  },
  "close-detail": () => hideDetail(),
  "close-confirm": () => hideConfirm(),
  "ask-reset": () => showConfirmReset(),
  "confirm-reset": () => doReset(),
  reload: () => location.reload(),
};
function bindEvents() {
  document.addEventListener("click", (e) => {
    const el = e.target.closest("[data-action]");
    if (!el || el.disabled) return;
    const fn = ACTIONS[el.dataset.action];
    if (fn) fn(el, e);
  });
  document.addEventListener("change", (e) => {
    if (e.target && e.target.id === "upg-select") {
      if (ui.gradeSpinning) {
        e.target.value = ui.upgChar;
        return;
      }
      ui.upgChar = e.target.value;
      ui.gradeReel = null;
      AudioSys.play("click");
      renderUpgradeMachine();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!$("#reveal-overlay").classList.contains("hidden")) {
        if (Date.now() - ui.revealAt > 400) hideReveal();
        return;
      }
      if (!$("#detail-overlay").classList.contains("hidden")) {
        hideDetail();
        return;
      }
      if (!$("#confirm-overlay").classList.contains("hidden")) {
        hideConfirm();
        return;
      }
    }
    if (e.key === "Enter") {
      const el = e.target.closest?.("[data-action]");
      if (el && el.tagName !== "BUTTON" && el.tagName !== "A") {
        el.click();
        e.preventDefault();
      }
    }
  });
  $("#reveal-overlay").addEventListener("click", (e) => {
    if (e.target === e.currentTarget && Date.now() - ui.revealAt > 600)
      hideReveal();
  });
  $("#detail-overlay").addEventListener("click", (e) => {
    if (e.target === e.currentTarget) hideDetail();
  });
  $("#confirm-overlay").addEventListener("click", (e) => {
    if (e.target === e.currentTarget) hideConfirm();
  });
  /* logo.png lỗi → thay bằng ấn vẽ JS; ảnh nhân vật lỗi → gỡ img, placeholder tự lộ ra */
  document.addEventListener(
    "error",
    (e) => {
      const t = e.target;
      if (!t || t.tagName !== "IMG") return;
      if (t.dataset.logo) {
        const span = document.createElement("span");
        span.className = "brand-sigil brand-sigil-fallback";
        span.innerHTML = brandSigilSVG();
        t.replaceWith(span);
        return;
      }
      if (t.dataset.fallback) t.remove();
    },
    true,
  );
  document.addEventListener(
    "load",
    (e) => {
      const t = e.target;
      if (t && t.tagName === "IMG" && t.dataset.fallback)
        t.classList.add("loaded");
    },
    true,
  );
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      saveState();
    } else {
      tickIncome();
      updateIncomeUI();
    }
  });
  window.addEventListener("beforeunload", saveState);
}

/* ---------- Vòng lặp ---------- */
function startLoops() {
  setInterval(() => {
    ensureDaily();
    tickIncome();
    updateIncomeUI();
    updateOpeningUI();
  }, 250);
  setInterval(
    saveState,
    Math.max(2, Number(CFG.currencies.autosaveSeconds) || 5) * 1000,
  );
}

/* ---------- Khởi động ---------- */
function hideLoading() {
  const ls = $("#loading-screen");
  ls.classList.add("done");
  setTimeout(() => ls.remove(), 600);
}
function showFatal(err) {
  const ls = $("#loading-screen");
  if (ls) ls.remove();
  $("#fatal-msg").textContent = String(err && err.message ? err.message : err);
  $("#fatal-panel").classList.remove("hidden");
}
async function init() {
  try {
    const res = await fetch("cards.json", { cache: "no-store" });
    if (!res.ok)
      throw new Error("Không tải được cards.json (HTTP " + res.status + ").");
    CFG = await res.json();
    const warns = validateConfig();
    buildDB();
    state = loadState();
    ui.spread = state.bookSpread;
    resetIncomeClock();
    bindEvents();
    initParticles();
    renderAll();
    syncPendingPrices();
    startLoops();
    saveState();
    hideLoading();
    warns.forEach((w) => toast(esc(w), "warn"));
  } catch (err) {
    console.error(err);
    showFatal(err);
  }
}
init();
