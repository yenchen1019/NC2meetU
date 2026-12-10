/**
 * 示範資料：給 seed.mjs（寫入真正的 Firebase）與自動化測試共用。
 * 產生的格式：
 *   accounts：要建立的登入帳號（uid、信箱、密碼、顯示名稱）
 *   docs：    { 'collection/docId/...': 資料 } 形式的 Firestore 文件
 */

const PUBLIC_PRIVACY = { searchable: true, showDepartment: true, showBio: true, showAvailability: true };

function nextDateForDay(day) {
  // day：0 = 週一。從明天起找第一個符合的日期
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 1);
  while ((d.getDay() + 6) % 7 !== day) d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const pairId = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);

// 時段一小時一格（代碼：星期-h開始小時）。下方人物資料沿用兩小時區段的寫法，再展開成小時
const BLOCK_START = [9, 11, 13, 15, 17, 19];
const hours = blocks => blocks.flatMap(b => {
  const [d, s] = b.split('-').map(Number);
  return [`${d}-h${BLOCK_START[s]}`, `${d}-h${BLOCK_START[s] + 1}`];
});

const PEOPLE = [
  { uid: 'u_admin', role: 'admin', name: '平台管理者', email: 'admin@nccu.edu.tw', password: 'admin123' },
  {
    uid: 'u_ming', name: '王小明', email: '111356001@nccu.edu.tw', password: 'demo123',
    department: '資訊管理學系 碩一',
    bio: '想在去日本交換前多練習日文口說，也很樂意分享台灣文化與中文！喜歡動漫、咖啡和攝影。',
    native: ['中文'], learning: [{ lang: '日文', level: 3 }, { lang: '英文', level: 4 }],
    goals: ['日常會話', '交換/留學準備', '文化交流'], modes: ['線上視訊', '校內面對面'],
    availability: ['0-4', '0-5', '2-2', '2-5', '4-3', '5-0', '5-1'],
    contact: 'LINE ID：ming_nccu',
  },
  {
    uid: 'u_yuki', name: '佐藤 由紀', email: '113ex001@nccu.edu.tw', password: 'demo123',
    department: '日本交換生・日本語文學系',
    bio: 'はじめまして！來台灣交換一學期，想把中文練得更自然，也可以教你日文和介紹日本文化。',
    native: ['日文'], learning: [{ lang: '中文', level: 2 }],
    goals: ['日常會話', '文化交流', '旅遊'], modes: ['校內面對面', '線上視訊'],
    availability: ['0-5', '2-5', '3-4', '5-1'],
    contact: 'Instagram：@yuki_in_taipei',
  },
  {
    uid: 'u_hana', name: '田中 花', email: '113ex002@nccu.edu.tw', password: 'demo123',
    department: '日本交換生・企業管理學系',
    bio: '主修企管，希望能練習商務中文與學術討論，也可以幫你看日文報告。',
    native: ['日文'], learning: [{ lang: '中文', level: 4 }, { lang: '英文', level: 3 }],
    goals: ['學術/課業', '商務職場'], modes: ['線上文字', '線上視訊'],
    availability: ['1-5', '3-5', '4-3'],
    contact: 'LINE ID：hana_t',
  },
  {
    uid: 'u_emma', name: 'Emma Johnson', email: '113ex003@nccu.edu.tw', password: 'demo123',
    department: '英國交換生・外交學系',
    bio: 'Hi! I am from Manchester. I want to improve my Mandarin for class discussions. Happy to help with English writing & speaking.',
    native: ['英文'], learning: [{ lang: '中文', level: 3 }],
    goals: ['學術/課業', '日常會話'], modes: ['線上視訊', '線上文字'],
    availability: ['0-4', '1-5', '4-3'],
    contact: 'Email：emma.j@nccu.edu.tw',
  },
  {
    uid: 'u_minjun', name: '金敏俊', email: '113ex004@nccu.edu.tw', password: 'demo123',
    department: '韓國交換生・韓國語文學系',
    bio: '準備華語文能力測驗（TOCFL），也在學日文。可以教韓文！',
    native: ['韓文'], learning: [{ lang: '中文', level: 3 }, { lang: '日文', level: 2 }],
    goals: ['考試檢定', '日常會話'], modes: ['校內面對面'],
    availability: ['2-2', '2-5', '5-0'],
    contact: 'KakaoTalk：minjun_k',
  },
  {
    uid: 'u_lucas', name: 'Lucas Martin', email: '113ex005@nccu.edu.tw', password: 'demo123',
    department: '法國交換生・國際經營與貿易學系',
    bio: 'Bonjour ! 剛開始學中文，希望找有耐心的夥伴。週末很有空。',
    native: ['法文'], learning: [{ lang: '中文', level: 1 }, { lang: '英文', level: 4 }],
    goals: ['旅遊', '文化交流'], modes: ['線上視訊', '校內面對面'],
    availability: ['4-3', '5-0', '5-1'],
    contact: 'Instagram：@lucas.mtn',
  },
  {
    uid: 'u_yijun', name: '陳怡君', email: '110102033@nccu.edu.tw', password: 'demo123',
    department: '日本語文學系 大四',
    bio: '正在準備 JLPT N2，想找一起練日文的夥伴，互相抽考單字、練習口說。',
    native: ['中文'], learning: [{ lang: '日文', level: 3 }],
    goals: ['考試檢定', '交換/留學準備'], modes: ['線上視訊'],
    availability: ['0-5', '2-5'],
    contact: 'LINE ID：yijun_c',
  },
  {
    uid: 'u_anna', name: 'Anna Schmidt', email: '113ex006@nccu.edu.tw', password: 'demo123',
    department: '德國交換生・傳播學院',
    bio: 'Hallo! 對台灣媒體產業很有興趣，想練習中文閱讀與討論。',
    native: ['德文'], learning: [{ lang: '中文', level: 3 }, { lang: '英文', level: 4 }],
    goals: ['學術/課業', '商務職場'], modes: ['線上文字', '線上視訊'],
    availability: ['1-2', '3-2'],
    contact: 'Email：anna.s@nccu.edu.tw',
  },
  {
    uid: 'u_linh', name: 'Nguyễn Thị Linh', email: '112ex007@nccu.edu.tw', password: 'demo123',
    department: '越南國際生・教育學系 碩二',
    bio: '在台灣讀研究所第二年，想加強學術中文寫作，也可以教越南文。',
    native: ['越南文'], learning: [{ lang: '中文', level: 4 }, { lang: '英文', level: 3 }],
    goals: ['學術/課業', '商務職場'], modes: ['校內面對面'],
    availability: ['0-4', '4-3', '4-4'],
    contact: 'Zalo：linh.nguyen',
  },
  {
    uid: 'u_guanyu', name: '林冠宇', email: '112101045@nccu.edu.tw', password: 'demo123',
    department: '韓國語文學系 大二',
    bio: '喜歡韓劇和 K-pop，想練習韓文會話。',
    native: ['中文'], learning: [{ lang: '韓文', level: 2 }],
    goals: ['日常會話', '文化交流'], modes: ['校內面對面'],
    availability: ['2-2', '5-0'],
    contact: 'LINE ID：guanyu_lin',
  },
  {
    uid: 'u_sofia', name: 'Sofía García', email: '113ex008@nccu.edu.tw', password: 'demo123',
    department: '西班牙交換生・外交學系',
    bio: '¡Hola! 想在台灣旅行時能用中文點餐、問路，也可以教你西班牙文。',
    native: ['西班牙文'], learning: [{ lang: '中文', level: 2 }, { lang: '英文', level: 4 }],
    goals: ['旅遊', '日常會話'], modes: ['線上視訊'],
    availability: ['0-5', '6-1'],
    contact: 'WhatsApp：sofia.g',
  },
  {
    uid: 'u_kevin', name: 'Kevin Lee', email: '113ex009@nccu.edu.tw', password: 'demo123',
    department: '未填寫',
    bio: '想認識新朋友～加我 LINE 有好康投資機會，穩賺不賠！',
    native: ['英文'], learning: [{ lang: '中文', level: 1 }],
    goals: ['日常會話'], modes: ['線上文字'],
    availability: ['0-5', '2-5'],
    contact: 'LINE ID：kevin_invest',
  },
];

export function buildDemo() {
  const now = Date.now();
  const H = 3600 * 1000;
  const docs = {};
  const accounts = [];

  PEOPLE.forEach((p, i) => {
    accounts.push({ uid: p.uid, email: p.email, password: p.password, displayName: p.name });
    const privacy = { ...PUBLIC_PRIVACY };
    docs[`users/${p.uid}`] = {
      name: p.name,
      role: p.role || 'user',
      status: 'active',
      department: p.department || '',
      bio: p.bio || '',
      native: p.native || [],
      learning: p.learning || [],
      goals: p.goals || [],
      modes: p.modes || [],
      availability: hours(p.availability || []),
      privacy,
      tourDone: true, // 示範帳號已看過導覽（新註冊的使用者第一次登入會看到）
      createdAt: now - (30 - i) * 24 * H,
    };
    docs[`users/${p.uid}/private/info`] = { email: p.email, notices: [] };
    docs[`users/${p.uid}/shared/info`] = {
      contact: p.contact || '',
      department: p.department || '',
      bio: p.bio || '',
      availability: hours(p.availability || []),
    };
  });

  const inv = (id, fromId, toId, status, message, createdAt, updatedAt = createdAt) => {
    docs[`invitations/${id}`] = { fromId, toId, participants: [fromId, toId], status, message, createdAt, updatedAt };
    if (status === 'accepted') {
      docs[`pairs/${pairId(fromId, toId)}`] = { members: [fromId, toId].sort(), invitationId: id, createdAt: updatedAt };
    }
  };
  // 王小明 → 佐藤由紀（已配對）、Emma → 王小明（待回覆）、王小明 → Lucas（待回覆）、林冠宇 → 金敏俊（已配對）
  inv('inv_seed1', 'u_ming', 'u_yuki', 'accepted',
    '你好！我是資管所的小明，正在學日文（中級），也很樂意陪你練中文。我們週一、週三晚上的時間好像都可以，要不要試試看？',
    now - 72 * H, now - 60 * H);
  inv('inv_seed2', 'u_emma', 'u_ming', 'pending',
    'Hi Ming! I saw that you are learning English. Would you like to do a Mandarin–English exchange on Monday evenings?',
    now - 5 * H);
  inv('inv_seed3', 'u_ming', 'u_lucas', 'pending',
    '嗨 Lucas，我週六早上有空，可以陪你練中文，也想聽聽法國的文化！',
    now - 26 * H);
  inv('inv_seed4', 'u_guanyu', 'u_minjun', 'accepted',
    '你好，我想練韓文會話，也可以陪你準備 TOCFL！',
    now - 120 * H, now - 100 * H);

  const meet = (id, proposerId, partnerId, slot, day, mode, note, status, createdAt, updatedAt = createdAt) => {
    docs[`meetings/${id}`] = {
      proposerId, partnerId, participants: [proposerId, partnerId], slot, date: nextDateForDay(day),
      mode, note, status, createdAt, updatedAt,
    };
  };
  meet('mt_seed1', 'u_ming', 'u_yuki', '0-h19', 0, '校內面對面', '綜院一樓咖啡廳，先中文 30 分鐘、日文 30 分鐘', 'confirmed', now - 50 * H, now - 48 * H);
  meet('mt_seed2', 'u_yuki', 'u_ming', '2-h19', 2, '線上視訊', '想練習點餐與問路的對話', 'proposed', now - 3 * H);
  docs['meetings/mt_seed1'].place = '綜院一樓咖啡廳';
  docs['meetings/mt_seed1'].note = '先中文 30 分鐘、日文 30 分鐘';
  docs['meetings/mt_seed2'].link = 'https://meet.google.com/abc-defg-hij';

  // 過去三週王小明和佐藤由紀每週都有交流（示範連續週數 🔥3 與學習歷程）
  const pastDate = daysAgo => {
    const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - daysAgo);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  [[7, 32, 3], [14, 30, 4], [21, 28, 2]].forEach(([ago, minutes, topics], i) => {
    const id = `mt_past${i + 1}`;
    const date = pastDate(ago);
    docs[`meetings/${id}`] = {
      proposerId: 'u_ming', partnerId: 'u_yuki', participants: ['u_ming', 'u_yuki'], slot: '0-h19', date,
      startMinute: 19 * 60, endMinute: 19 * 60 + 30, mode: '校內面對面', place: '綜院一樓咖啡廳', note: '',
      status: 'confirmed', createdAt: now - (ago + 3) * 24 * H, updatedAt: now - (ago + 2) * 24 * H,
    };
    const half = minutes * 30000;
    docs[`exchangeLogs/${id}`] = {
      meetingId: id, participants: ['u_ming', 'u_yuki'], pairId: pairId('u_ming', 'u_yuki'), date,
      endedAt: now - ago * 24 * H, langs: ['日文', '中文'], langMs: [half, half], minutes, topics, updatedAt: now - ago * 24 * H,
    };
  });

  docs['reports/rp_seed1'] = {
    reporterId: 'u_anna', targetId: 'u_kevin', reason: '廣告或詐騙',
    detail: '自我介紹與邀請訊息一直要求加 LINE 參加投資群組，看起來不是想做語言交換。',
    status: 'open', createdAt: now - 20 * H,
  };
  docs['reports/rp_seed2'] = {
    reporterId: 'u_linh', targetId: 'u_kevin', reason: '廣告或詐騙',
    detail: '同樣被要求加入投資群組。', status: 'open', createdAt: now - 8 * H,
  };
  docs['reports/rp_seed3'] = {
    reporterId: 'u_guanyu', targetId: 'u_minjun', reason: '其他', detail: '不小心按錯了，抱歉。',
    status: 'dismissed', action: '駁回', handledAt: now - 90 * H, createdAt: now - 96 * H,
  };

  return { accounts, docs };
}
