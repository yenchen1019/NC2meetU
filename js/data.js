'use strict';

/* ==========================================================
 * 常數：語言、程度、學習目標、交流方式、時段
 * ========================================================== */
const C = {
  LANGS: ['中文', '英文', '日文', '韓文', '法文', '德文', '西班牙文', '越南文', '泰文', '印尼文', '俄文', '義大利文'],
  LEVELS: ['', '入門', '初級', '中級', '中高級', '高級'], // 以 1–5 表示
  GOALS: ['日常會話', '學術/課業', '考試檢定', '商務職場', '旅遊', '文化交流', '交換/留學準備'],
  MODES: ['線上視訊', '線上文字', '校內面對面'],
  DAYS: ['週一', '週二', '週三', '週四', '週五', '週六', '週日'],
  HOURS: [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21], // 每格一小時：08:00–22:00
  LEGACY_SLOTS: ['09:00–11:00', '11:00–13:00', '13:00–15:00', '15:00–17:00', '17:00–19:00', '19:00–21:00'], // 舊版兩小時一格
  REPORT_REASONS: ['騷擾或不當言論', '假帳號或冒用身分', '廣告或詐騙', '不當使用個人資訊', '多次爽約或惡意失聯', '其他'],
  EMAIL_DOMAIN: '@g.nccu.edu.tw',
  EMAIL_RE: /^[^\s@]+@(g\.)?nccu\.edu\.tw$/i, // 也接受 @nccu.edu.tw
};

/* ---------- 時段 ----------
 * 一小時一格，代碼為「星期-h開始小時」，例如 0-h19 = 週一 19:00–20:00
 * 舊版資料是兩小時一格的「星期-格子序號」（例如 0-5 = 週一 19:00–21:00），讀取時會自動換算 */
const pad2 = n => String(n).padStart(2, '0');
const hourRange = (h, len = 1) => `${pad2(h)}:00–${pad2(h + len)}:00`;
const slotKey = (day, hour) => `${day}-h${hour}`;
const isLegacySlot = key => !String(key).includes('-h');
/** 回傳 [星期, 開始小時] */
const parseSlot = key => {
  const [d, s] = String(key).split('-');
  return isLegacySlot(key) ? [Number(d), 9 + Number(s) * 2] : [Number(d), Number(s.slice(1))];
};
/** 時間文字，例如 19:00–20:00（舊版資料顯示兩小時） */
const slotTime = key => {
  if (isLegacySlot(key)) return C.LEGACY_SLOTS[Number(String(key).split('-')[1])] || '';
  return hourRange(parseSlot(key)[1]);
};
const slotLabel = key => `${C.DAYS[parseSlot(key)[0]]} ${slotTime(key)}`;
const sortSlots = keys => [...keys].sort((a, b) => {
  const [da, ha] = parseSlot(a);
  const [db, hb] = parseSlot(b);
  return da - db || ha - hb;
});
/** 把舊版兩小時一格的時段換算成一小時一格 */
const normalizeSlots = keys => {
  const out = new Set();
  (keys || []).forEach(k => {
    if (isLegacySlot(k)) {
      const [d, h] = parseSlot(k);
      out.add(slotKey(d, h));
      out.add(slotKey(d, h + 1));
    } else out.add(k);
  });
  return sortSlots([...out]);
};
/** 把連續的小時合併成區段顯示，例如 週一 19:00–21:00 */
function slotRanges(keys) {
  const res = [];
  sortSlots(keys).forEach(k => {
    const [d, h] = parseSlot(k);
    const last = res[res.length - 1];
    if (last && last.d === d && last.h + last.len === h) last.len++;
    else res.push({ d, h, len: 1 });
  });
  return res.map(r => `${C.DAYS[r.d]} ${hourRange(r.h, r.len)}`);
}

/* ---------- 日期工具 ---------- */
function fmtDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const todayStr = () => fmtDate(new Date());

/** 從明天起，找出接下來 count 個符合指定星期（0 = 週一）的日期 */
function nextDatesForDay(day, count) {
  const res = [];
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 1);
  while (res.length < count) {
    if ((d.getDay() + 6) % 7 === day) res.push(fmtDate(d));
    d.setDate(d.getDate() + 1);
  }
  return res;
}

