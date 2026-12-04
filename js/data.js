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
  SLOTS: ['09:00–11:00', '11:00–13:00', '13:00–15:00', '15:00–17:00', '17:00–19:00', '19:00–21:00'],
  REPORT_REASONS: ['騷擾或不當言論', '假帳號或冒用身分', '廣告或詐騙', '不當使用個人資訊', '多次爽約或惡意失聯', '其他'],
  EMAIL_DOMAIN: '@g.nccu.edu.tw',
  EMAIL_RE: /^[^\s@]+@(g\.)?nccu\.edu\.tw$/i, // 也接受 @nccu.edu.tw
};

const slotKey = (day, slot) => `${day}-${slot}`;
const parseSlot = key => key.split('-').map(Number);
const slotLabel = key => {
  const [d, s] = parseSlot(key);
  return `${C.DAYS[d]} ${C.SLOTS[s]}`;
};
const sortSlots = keys => [...keys].sort((a, b) => {
  const [da, sa] = parseSlot(a);
  const [db, sb] = parseSlot(b);
  return da - db || sa - sb;
});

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

