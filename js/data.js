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
  EMAIL_DOMAIN: '@nccu.edu.tw',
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

/* ==========================================================
 * 資料儲存層（以 localStorage 模擬後端資料庫）
 * ========================================================== */
const Store = (() => {
  const KEY = 'linguamate-db-v1';
  const SESSION_KEY = 'linguamate-session';
  let db = null;

  const uid = prefix => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

  function makeUser(fields) {
    return {
      role: 'user',
      status: 'active',
      department: '',
      bio: '',
      native: [],
      learning: [],
      goals: [],
      modes: [],
      availability: [],
      contact: '',
      privacy: { searchable: true, showDepartment: true, showBio: true, showAvailability: true },
      blocked: [],
      notices: [],
      createdAt: Date.now(),
      ...fields,
    };
  }

  function seed() {
    const now = Date.now();
    const H = 3600 * 1000;
    const users = [
      makeUser({ id: 'u_admin', role: 'admin', name: '平台管理者', email: 'admin@nccu.edu.tw', password: 'admin123' }),
      makeUser({
        id: 'u_ming', name: '王小明', email: '111356001@nccu.edu.tw', password: 'demo123',
        department: '資訊管理學系 碩一',
        bio: '想在去日本交換前多練習日文口說，也很樂意分享台灣文化與中文！喜歡動漫、咖啡和攝影。',
        native: ['中文'], learning: [{ lang: '日文', level: 3 }, { lang: '英文', level: 4 }],
        goals: ['日常會話', '交換/留學準備', '文化交流'], modes: ['線上視訊', '校內面對面'],
        availability: ['0-4', '0-5', '2-2', '2-5', '4-3', '5-0', '5-1'],
        contact: 'LINE ID：ming_nccu',
      }),
      makeUser({
        id: 'u_yuki', name: '佐藤 由紀', email: '113ex001@nccu.edu.tw', password: 'demo123',
        department: '日本交換生・日本語文學系',
        bio: 'はじめまして！來台灣交換一學期，想把中文練得更自然，也可以教你日文和介紹日本文化。',
        native: ['日文'], learning: [{ lang: '中文', level: 2 }],
        goals: ['日常會話', '文化交流', '旅遊'], modes: ['校內面對面', '線上視訊'],
        availability: ['0-5', '2-5', '3-4', '5-1'],
        contact: 'Instagram：@yuki_in_taipei',
      }),
      makeUser({
        id: 'u_hana', name: '田中 花', email: '113ex002@nccu.edu.tw', password: 'demo123',
        department: '日本交換生・企業管理學系',
        bio: '主修企管，希望能練習商務中文與學術討論，也可以幫你看日文報告。',
        native: ['日文'], learning: [{ lang: '中文', level: 4 }, { lang: '英文', level: 3 }],
        goals: ['學術/課業', '商務職場'], modes: ['線上文字', '線上視訊'],
        availability: ['1-5', '3-5', '4-3'],
        contact: 'LINE ID：hana_t',
      }),
      makeUser({
        id: 'u_emma', name: 'Emma Johnson', email: '113ex003@nccu.edu.tw', password: 'demo123',
        department: '英國交換生・外交學系',
        bio: 'Hi! I am from Manchester. I want to improve my Mandarin for class discussions. Happy to help with English writing & speaking.',
        native: ['英文'], learning: [{ lang: '中文', level: 3 }],
        goals: ['學術/課業', '日常會話'], modes: ['線上視訊', '線上文字'],
        availability: ['0-4', '1-5', '4-3'],
        contact: 'Email：emma.j@nccu.edu.tw',
      }),
      makeUser({
        id: 'u_minjun', name: '金敏俊', email: '113ex004@nccu.edu.tw', password: 'demo123',
        department: '韓國交換生・韓國語文學系',
        bio: '準備華語文能力測驗（TOCFL），也在學日文。可以教韓文！',
        native: ['韓文'], learning: [{ lang: '中文', level: 3 }, { lang: '日文', level: 2 }],
        goals: ['考試檢定', '日常會話'], modes: ['校內面對面'],
        availability: ['2-2', '2-5', '5-0'],
        contact: 'KakaoTalk：minjun_k',
      }),
      makeUser({
        id: 'u_lucas', name: 'Lucas Martin', email: '113ex005@nccu.edu.tw', password: 'demo123',
        department: '法國交換生・國際經營與貿易學系',
        bio: 'Bonjour ! 剛開始學中文，希望找有耐心的夥伴。週末很有空。',
        native: ['法文'], learning: [{ lang: '中文', level: 1 }, { lang: '英文', level: 4 }],
        goals: ['旅遊', '文化交流'], modes: ['線上視訊', '校內面對面'],
        availability: ['4-3', '5-0', '5-1'],
        contact: 'Instagram：@lucas.mtn',
      }),
      makeUser({
        id: 'u_yijun', name: '陳怡君', email: '110102033@nccu.edu.tw', password: 'demo123',
        department: '日本語文學系 大四',
        bio: '正在準備 JLPT N2，想找一起練日文的夥伴，互相抽考單字、練習口說。',
        native: ['中文'], learning: [{ lang: '日文', level: 3 }],
        goals: ['考試檢定', '交換/留學準備'], modes: ['線上視訊'],
        availability: ['0-5', '2-5'],
        contact: 'LINE ID：yijun_c',
      }),
      makeUser({
        id: 'u_anna', name: 'Anna Schmidt', email: '113ex006@nccu.edu.tw', password: 'demo123',
        department: '德國交換生・傳播學院',
        bio: 'Hallo! 對台灣媒體產業很有興趣，想練習中文閱讀與討論。',
        native: ['德文'], learning: [{ lang: '中文', level: 3 }, { lang: '英文', level: 4 }],
        goals: ['學術/課業', '商務職場'], modes: ['線上文字', '線上視訊'],
        availability: ['1-2', '3-2'],
        contact: 'Email：anna.s@nccu.edu.tw',
      }),
      makeUser({
        id: 'u_linh', name: 'Nguyễn Thị Linh', email: '112ex007@nccu.edu.tw', password: 'demo123',
        department: '越南國際生・教育學系 碩二',
        bio: '在台灣讀研究所第二年，想加強學術中文寫作，也可以教越南文。',
        native: ['越南文'], learning: [{ lang: '中文', level: 4 }, { lang: '英文', level: 3 }],
        goals: ['學術/課業', '商務職場'], modes: ['校內面對面'],
        availability: ['0-4', '4-3', '4-4'],
        contact: 'Zalo：linh.nguyen',
      }),
      makeUser({
        id: 'u_guanyu', name: '林冠宇', email: '112101045@nccu.edu.tw', password: 'demo123',
        department: '韓國語文學系 大二',
        bio: '喜歡韓劇和 K-pop，想練習韓文會話。',
        native: ['中文'], learning: [{ lang: '韓文', level: 2 }],
        goals: ['日常會話', '文化交流'], modes: ['校內面對面'],
        availability: ['2-2', '5-0'],
        contact: 'LINE ID：guanyu_lin',
      }),
      makeUser({
        id: 'u_sofia', name: 'Sofía García', email: '113ex008@nccu.edu.tw', password: 'demo123',
        department: '西班牙交換生・外交學系',
        bio: '¡Hola! 想在台灣旅行時能用中文點餐、問路，也可以教你西班牙文。',
        native: ['西班牙文'], learning: [{ lang: '中文', level: 2 }, { lang: '英文', level: 4 }],
        goals: ['旅遊', '日常會話'], modes: ['線上視訊'],
        availability: ['0-5', '6-1'],
        contact: 'WhatsApp：+34 600 000 000',
      }),
      makeUser({
        id: 'u_kevin', name: 'Kevin Lee', email: '113ex009@nccu.edu.tw', password: 'demo123',
        department: '未填寫',
        bio: '想認識新朋友～加我 LINE 有好康投資機會，穩賺不賠！',
        native: ['英文'], learning: [{ lang: '中文', level: 1 }],
        goals: ['日常會話'], modes: ['線上文字'],
        availability: ['0-5', '2-5'],
        contact: 'LINE ID：kevin_invest',
      }),
    ];

    // 王小明 → 佐藤由紀（已配對）、Emma → 王小明（待回覆）、王小明 → Lucas（待回覆）
    const invitations = [
      { id: 'inv_seed1', fromId: 'u_ming', toId: 'u_yuki', status: 'accepted',
        message: '你好！我是資管所的小明，正在學日文（中級），也很樂意陪你練中文。我們週一、週三晚上的時間好像都可以，要不要試試看？',
        createdAt: now - 72 * H, updatedAt: now - 60 * H },
      { id: 'inv_seed2', fromId: 'u_emma', toId: 'u_ming', status: 'pending',
        message: 'Hi Ming! I saw that you are learning English. Would you like to do a Mandarin–English exchange on Monday evenings?',
        createdAt: now - 5 * H, updatedAt: now - 5 * H },
      { id: 'inv_seed3', fromId: 'u_ming', toId: 'u_lucas', status: 'pending',
        message: '嗨 Lucas，我週六早上有空，可以陪你練中文，也想聽聽法國的文化！',
        createdAt: now - 26 * H, updatedAt: now - 26 * H },
      { id: 'inv_seed4', fromId: 'u_guanyu', toId: 'u_minjun', status: 'accepted',
        message: '你好，我想練韓文會話，也可以陪你準備 TOCFL！',
        createdAt: now - 120 * H, updatedAt: now - 100 * H },
    ];

    const meetings = [
      { id: 'mt_seed1', proposerId: 'u_ming', partnerId: 'u_yuki', slot: '0-5', date: nextDatesForDay(0, 1)[0],
        mode: '校內面對面', note: '綜院一樓咖啡廳，先中文 30 分鐘、日文 30 分鐘', status: 'confirmed',
        createdAt: now - 50 * H, updatedAt: now - 48 * H },
      { id: 'mt_seed2', proposerId: 'u_yuki', partnerId: 'u_ming', slot: '2-5', date: nextDatesForDay(2, 1)[0],
        mode: '線上視訊', note: 'Google Meet，想練習點餐與問路的對話', status: 'proposed',
        createdAt: now - 3 * H, updatedAt: now - 3 * H },
    ];

    const reports = [
      { id: 'rp_seed1', reporterId: 'u_anna', targetId: 'u_kevin', reason: '廣告或詐騙',
        detail: '自我介紹與邀請訊息一直要求加 LINE 參加投資群組，看起來不是想做語言交換。',
        status: 'open', createdAt: now - 20 * H },
      { id: 'rp_seed2', reporterId: 'u_linh', targetId: 'u_kevin', reason: '廣告或詐騙',
        detail: '同樣被要求加入投資群組。',
        status: 'open', createdAt: now - 8 * H },
      { id: 'rp_seed3', reporterId: 'u_guanyu', targetId: 'u_minjun', reason: '其他',
        detail: '不小心按錯了，抱歉。',
        status: 'dismissed', action: '駁回', handledAt: now - 90 * H, createdAt: now - 96 * H },
    ];

    return { version: 1, users, invitations, meetings, reports };
  }

  function load() {
    try {
      db = JSON.parse(localStorage.getItem(KEY));
    } catch (e) {
      db = null;
    }
    if (!db || !Array.isArray(db.users)) {
      db = seed();
      save();
    }
    return db;
  }

  function save() {
    localStorage.setItem(KEY, JSON.stringify(db));
  }

  function reset() {
    db = seed();
    save();
    localStorage.removeItem(SESSION_KEY);
  }

  const session = {
    get: () => localStorage.getItem(SESSION_KEY),
    set: id => localStorage.setItem(SESSION_KEY, id),
    clear: () => localStorage.removeItem(SESSION_KEY),
  };

  return {
    get db() { return db; },
    load, save, reset, uid, makeUser, session,
  };
})();
