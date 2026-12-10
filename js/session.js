'use strict';
/**
 * 交流模式：約好的交流開始時使用
 *   - 雙語輪替計時器：每輪說一種語言，時間到提醒換語言
 *   - 破冰話題卡：依雙方共同的學習目標與程度抽題
 *   - 雙方畫面同步：狀態存在 meetings/{id}/session/state，任一方操作，另一方立即更新
 * 計時以「開始時間＋暫停累計」計算，兩台裝置各自倒數也會一致。
 */

/* ---------- 破冰話題（依學習目標分類；basic 適合入門／初級） ---------- */
const TOPICS = [
  ['daily', 'basic', '你平常週末都在做什麼？', 'What do you usually do on weekends?'],
  ['daily', 'basic', '介紹一道你家鄉的食物，要怎麼吃最好吃？', 'Describe a dish from your hometown. How do you eat it best?'],
  ['daily', 'basic', '你今天早餐吃了什麼？', 'What did you have for breakfast today?'],
  ['daily', 'basic', '政大附近你最推薦哪家店？', 'Which shop near NCCU would you recommend most?'],
  ['daily', 'adv', '如果可以搬到任何城市住一年，你會選哪裡？為什麼？', 'If you could live in any city for a year, where would you go and why?'],
  ['daily', 'adv', '你覺得手機讓生活變好還是變糟？', 'Do you think smartphones make life better or worse?'],
  ['academic', 'basic', '你這學期最喜歡哪一門課？', 'Which class do you like most this semester?'],
  ['academic', 'basic', '你通常在哪裡讀書？', 'Where do you usually study?'],
  ['academic', 'adv', '用三句話介紹你的科系在學什麼。', 'Explain what your major studies in three sentences.'],
  ['academic', 'adv', '你覺得大學分組報告最難的地方是什麼？', 'What is the hardest part of group projects in university?'],
  ['academic', 'adv', '你們國家的大學生活和台灣有什麼不同？', 'How is university life in your country different from Taiwan?'],
  ['exam', 'basic', '你在準備哪個語言檢定？目標是什麼級數？', 'Which language test are you preparing for, and what level is your goal?'],
  ['exam', 'basic', '你都怎麼背單字？', 'How do you memorize vocabulary?'],
  ['exam', 'adv', '模擬口說考題：描述一次讓你印象深刻的旅行。', 'Mock speaking test: describe a trip that left a strong impression on you.'],
  ['exam', 'adv', '模擬口說考題：你同意「網路學習比教室學習好」嗎？', 'Mock speaking test: do you agree that online learning is better than classroom learning?'],
  ['business', 'basic', '你以後想做什麼工作？', 'What job would you like to have in the future?'],
  ['business', 'basic', '練習用正式的方式自我介紹。', 'Practice introducing yourself formally.'],
  ['business', 'adv', '模擬面試：你最大的優點和缺點是什麼？', 'Mock interview: what are your greatest strength and weakness?'],
  ['business', 'adv', '你們國家的職場文化有什麼特別的地方？', 'What is special about workplace culture in your country?'],
  ['travel', 'basic', '練習點餐：在餐廳要怎麼問「有推薦的菜嗎？」', 'Practice ordering: how do you ask “What do you recommend?” at a restaurant?'],
  ['travel', 'basic', '練習問路：要去台北車站該怎麼走？', 'Practice asking for directions: how do I get to Taipei Main Station?'],
  ['travel', 'basic', '你最想去對方的國家哪裡玩？', 'Where would you most like to visit in your partner’s country?'],
  ['travel', 'adv', '分享一次旅行中遇到的小麻煩，你怎麼解決？', 'Share a small problem you had while traveling. How did you solve it?'],
  ['culture', 'basic', '你們國家過年都做什麼？', 'What do people do for the New Year in your country?'],
  ['culture', 'basic', '最近在聽什麼歌、看什麼劇？', 'What songs or shows are you into lately?'],
  ['culture', 'adv', '有什麼事在你的文化很正常，但在台灣很奇怪？', 'What is normal in your culture but seems strange in Taiwan?'],
  ['culture', 'adv', '教對方一句你們國家的流行語或俚語。', 'Teach your partner a popular slang word from your country.'],
  ['abroad', 'basic', '你為什麼想去國外交換？', 'Why do you want to go on exchange abroad?'],
  ['abroad', 'basic', '出國前你最擔心什麼？', 'What worries you most before going abroad?'],
  ['abroad', 'adv', '如果你是交換生，第一週一定要做的三件事是什麼？', 'If you were an exchange student, what three things would you do in the first week?'],
  ['abroad', 'adv', '給想去你們國家交換的人一些建議。', 'Give some advice to someone going on exchange to your country.'],
].map(([goal, level, zh, en], i) => ({ id: `t${i}`, goal, level, zh, en }));

const GOAL_KEYS = {
  日常會話: 'daily', '學術/課業': 'academic', 考試檢定: 'exam', 商務職場: 'business',
  旅遊: 'travel', 文化交流: 'culture', '交換/留學準備': 'abroad',
};
const ROUND_OPTIONS = [5, 10, 15, 20, 25, 30];

/* ---------- 計時計算 ---------- */
function sessionElapsed(st, now = Date.now()) {
  if (!st || !st.startedAt) return 0;
  const end = st.status === 'running' ? now : (st.pausedAt || st.endedAt || now);
  return Math.max(0, end - st.startedAt - (st.pausedMs || 0));
}
function sessionClock(st, now = Date.now()) {
  const len = (st?.minutes || 15) * 60000;
  const e = sessionElapsed(st, now);
  const round = Math.floor(e / len);
  const remain = len - (e % len);
  const langs = st?.langs || [];
  return { e, len, round, remain, lang: langs[round % 2] || '', next: langs[(round + 1) % 2] || '' };
}
/** 各語言實際說話的時間（毫秒）：計時器時間扣掉按「換下一個語言」跳過的部分 */
function sessionSplit(st) {
  const { e, len, round } = sessionClock(st);
  const part = e % len;
  const full = [Math.ceil(round / 2), Math.floor(round / 2)];
  const skipped = st.skipped || [0, 0];
  return [
    Math.max(0, full[0] * len + (round % 2 === 0 ? part : 0) - skipped[0]),
    Math.max(0, full[1] * len + (round % 2 === 1 ? part : 0) - skipped[1]),
  ];
}
const mmss = ms => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
const durationText = ms => (ms >= 600000 ? `${Math.round(ms / 60000)}′` : mmss(ms));

/* ---------- 雙方的語言與話題 ---------- */
function sessionPeople(me, m) {
  const o = otherOf(m, me);
  return { me, o };
}
/** 預設語言順序：先說「我想學、對方的母語」，再說「對方想學、我的母語」 */
function defaultLangs(me, o) {
  const a = o.native.find(l => me.learning.some(x => x.lang === l)) || o.native[0] || '';
  const b = me.native.find(l => o.learning.some(x => x.lang === l)) || me.native[0] || '';
  return a && b && a !== b ? [a, b] : [a || b, b || a].filter(Boolean);
}
function topicPool(me, o, langs) {
  const shared = me.goals.filter(g => o.goals.includes(g));
  const goals = (shared.length ? shared : [...new Set([...me.goals, ...o.goals])]).map(g => GOAL_KEYS[g]).filter(Boolean);
  const levels = [
    ...me.learning.filter(x => langs.includes(x.lang)).map(x => x.level),
    ...o.learning.filter(x => langs.includes(x.lang)).map(x => x.level),
  ];
  const basic = !levels.length || Math.min(...levels) <= 2;
  let pool = TOPICS.filter(t => (!goals.length || goals.includes(t.goal)));
  const leveled = pool.filter(t => (basic ? t.level === 'basic' : true));
  if (leveled.length >= 3) pool = leveled;
  return { pool: pool.length ? pool : TOPICS, shared, basic };
}
function drawTopic(pool, used = []) {
  const fresh = pool.filter(t => !used.includes(t.id));
  const from = fresh.length ? fresh : pool;
  return from[Math.floor(Math.random() * from.length)];
}

/* ---------- 畫面 ---------- */
function sessionMeeting(me, id) {
  const m = db().meetings.find(x => x.id === id);
  if (!m || !m.participants?.includes(me.id)) return null;
  return m;
}

function viewSession(me, id) {
  const m = sessionMeeting(me, id);
  if (!m || !otherOf(m, me)) {
    return pageHead(esc(ui('交流模式'))) + `<div class="card empty">${searchLabel('找不到這次交流。')}<a href="#/schedule">${searchLabel('返回交流安排')}</a></div>`;
  }
  if (m.status !== 'confirmed') {
    return pageHead(esc(ui('交流模式'))) + `<div class="card empty">${searchLabel('交流時間確認後才能開始交流模式。')}<a href="#/schedule">${searchLabel('返回交流安排')}</a></div>`;
  }
  Store.openSession(m.id);
  const o = otherOf(m, me);
  const st = Store.sessionState(m.id);
  const head = `<header class="session-head">
      <a class="btn ghost sm" href="#/schedule">${ICONS.back} ${searchLabel('交流安排')}</a>
      <div class="session-who">${avatar(o, 'sm')}<div><strong>${esc(o.name)}</strong><small class="muted">${fmtDateLabel(m.date)} ${meetingTime(m)} · ${searchLabel(m.mode)}</small></div></div>
      <div class="session-links"><a class="btn soft sm" href="#/chat/${esc(o.id)}">${ICONS.chat} ${searchLabel('聊天')}</a>${joinButton(m)}</div>
    </header>`;
  if (Store.sessionError(m.id)) {
    return `<div class="session-page">${head}<div class="card empty">${searchLabel('無法讀取交流狀態，請確認安全規則已發布最新版本，或重新整理後再試。')}</div></div>`;
  }
  if (st === undefined) return `<div class="session-page">${head}<div class="card empty"><span class="spinner sm"></span></div></div>`;
  const body = !st || st.status === 'idle' ? sessionSetup(me, o, m, st)
    : st.status === 'ended' ? sessionSummary(me, o, m, st)
      : sessionLive(me, o, m, st);
  return `<div class="session-page" data-session="${esc(m.id)}">${head}${body}</div>`;
}

function langSelect(name, value, me, o) {
  const options = [...new Set([...me.native, ...o.native, ...me.learning.map(x => x.lang), ...o.learning.map(x => x.lang)])];
  return `<select name="${name}">${options.map(l => `<option value="${esc(l)}" ${l === value ? 'selected' : ''}>${esc(uiLanguage(l))}</option>`).join('')}</select>`;
}

function sessionSetup(me, o, m, st) {
  const langs = st?.langs?.length === 2 ? st.langs : defaultLangs(me, o);
  const minutes = st?.minutes || 15;
  return `<section class="card session-setup">
    <h1>${ICONS.exchange} ${searchLabel('交流模式')}</h1>
    <p class="muted">${searchLabel('雙語輪替：每一輪只說一種語言，時間到會提醒換語言，讓兩個人都練得到。雙方的畫面會同步。')}</p>
    <form data-form="session-start" data-id="${esc(m.id)}" class="session-setup-form">
      <label class="field"><span>${searchLabel('先說')}</span>${langSelect('lang0', langs[0], me, o)}</label>
      <span class="session-swap" aria-hidden="true">${ICONS.exchange}</span>
      <label class="field"><span>${searchLabel('再說')}</span>${langSelect('lang1', langs[1] || langs[0], me, o)}</label>
      <label class="field"><span>${searchLabel('每輪時間')}</span><select name="minutes">${ROUND_OPTIONS.map(n => `<option value="${n}" ${n === minutes ? 'selected' : ''}>${n} ${searchLabel('分鐘')}</option>`).join('')}</select></label>
      <button class="btn primary session-go" type="submit">▶ ${searchLabel('開始交流')}</button>
    </form>
    <p class="hint">${searchLabel('小提醒：建議每輪 15 分鐘，兩輪就是一次 30 分鐘的完整語言交換。')}</p>
  </section>`;
}

function topicCard(me, o, st) {
  const { pool, shared } = topicPool(me, o, st.langs || []);
  const t = TOPICS.find(x => x.id === st.topicId) || pool[0];
  const { lang } = sessionClock(st);
  return `<section class="card topic-card">
    <div class="topic-top"><span class="chip">${ICONS.spark} ${searchLabel('破冰話題')}</span>
      <small class="muted">${shared.length ? searchLabel('依你們的共同目標：{goals}', { goals: shared.map(g => ui(g)).join('、') }) : searchLabel('依你們的學習目標')}</small></div>
    <p class="topic-zh">${esc(t.zh)}</p>
    <p class="topic-en" lang="en">${esc(t.en)}</p>
    <p class="topic-hint">${searchLabel('用「{lang}」聊聊這個話題吧！', { lang: uiLanguage(lang) })}</p>
    <button class="btn soft" data-action="session-topic" data-id="${esc(st.meetingId || '')}">🎲 ${searchLabel('換一題')}</button>
    <small class="muted topic-count">${searchLabel('已經聊了 {n} 個話題', { n: (st.topics || []).length })}</small>
  </section>`;
}

function sessionLive(me, o, m, st) {
  const c = sessionClock(st);
  const running = st.status === 'running';
  return `<div class="session-grid">
    <section class="card session-timer ${running ? 'is-running' : 'is-paused'}" data-lang-index="${c.round % 2}">
      <p class="session-now">${searchLabel('現在請說')}</p>
      <p class="session-lang" id="session-lang">${esc(uiLanguage(c.lang))}</p>
      <div class="session-ring" id="session-ring" style="--p:${(1 - c.remain / c.len).toFixed(4)}">
        <span class="session-time" id="session-time">${mmss(c.remain)}</span>
      </div>
      <p class="muted session-round" id="session-round">${searchLabel('第 {n} 輪 · 下一輪：{lang}', { n: c.round + 1, lang: uiLanguage(c.next) })}</p>
      ${running ? '' : `<p class="session-paused">⏸ ${searchLabel('已暫停')}</p>`}
      <div class="session-controls">
        ${running
          ? `<button class="btn ghost" data-action="session-pause" data-id="${esc(m.id)}">⏸ ${searchLabel('暫停')}</button>`
          : `<button class="btn primary" data-action="session-resume" data-id="${esc(m.id)}">▶ ${searchLabel('繼續')}</button>`}
        <button class="btn ghost" data-action="session-skip" data-id="${esc(m.id)}">⏭ ${searchLabel('換下一個語言')}</button>
        <button class="btn danger" data-action="session-end" data-id="${esc(m.id)}">■ ${searchLabel('結束交流')}</button>
      </div>
      <p class="hint">${searchLabel('雙方畫面同步：任一方按暫停或換話題，對方也會跟著變。')}</p>
    </section>
    ${topicCard(me, o, { ...st, meetingId: m.id })}
  </div>`;
}

function sessionSummary(me, o, m, st) {
  const split = sessionSplit(st);
  const total = split[0] + split[1];
  return `<section class="card session-summary">
    <p class="session-done">🎉</p>
    <h1>${searchLabel('交流完成！')}</h1>
    <div class="summary-stats">
      <div><b>${durationText(total)}</b><span>${searchLabel('交流時間')}</span></div>
      <div><b>${durationText(split[0])}</b><span>${esc(uiLanguage(st.langs[0]))}</span></div>
      <div><b>${durationText(split[1])}</b><span>${esc(uiLanguage(st.langs[1]))}</span></div>
      <div><b>${(st.topics || []).length}</b><span>${searchLabel('聊過的話題')}</span></div>
    </div>
    ${(st.topics || []).length ? `<ul class="summary-topics">${st.topics.map(id => TOPICS.find(t => t.id === id)).filter(Boolean).map(t => `<li>${esc(t.zh)}</li>`).join('')}</ul>` : ''}
    <div class="session-controls">
      <a class="btn primary" href="#/chat/${esc(o.id)}">${ICONS.chat} ${searchLabel('在聊天室約下次')}</a>
      ${nextWeekButton(me, o, m)}
      <button class="btn ghost" data-action="session-restart" data-id="${esc(m.id)}">↺ ${searchLabel('再來一次')}</button>
    </div>
  </section>`;
}

/** 下週同一時間：已經提出過就顯示狀態 */
function nextWeekDate(m) {
  const [y, mo, d] = m.date.split('-').map(Number);
  const dt = new Date(y, mo - 1, d + 7);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}
function nextWeekButton(me, o, m) {
  const date = nextWeekDate(m);
  const exists = db().meetings.some(x => x.date === date && x.participants?.includes(o.id) && x.participants?.includes(me.id)
    && ['proposed', 'confirmed'].includes(x.status));
  return exists
    ? `<a class="btn soft" href="#/schedule">${ICONS.check} ${searchLabel('已約好下週')}</a>`
    : `<button class="btn soft" data-action="session-again" data-id="${esc(m.id)}">${ICONS.clock} ${searchLabel('下週同一時間再約')}</button>`;
}

/* ---------- 動作 ---------- */
let sessionAudio = null;
function chime() {
  try {
    sessionAudio = sessionAudio || new (window.AudioContext || window.webkitAudioContext)();
    const ctx = sessionAudio;
    [0, 0.22].forEach((t, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = i ? 1046 : 784;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + t);
      gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.35);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + t);
      osc.stop(ctx.currentTime + t + 0.4);
    });
  } catch { /* 沒有聲音也沒關係 */ }
  try { navigator.vibrate?.([180, 80, 180]); } catch { /* 不支援震動 */ }
}
const unlockAudio = () => { try { sessionAudio = sessionAudio || new (window.AudioContext || window.webkitAudioContext)(); sessionAudio.resume?.(); } catch { /* 忽略 */ } };

function sessionContext(id) {
  const me = currentUser();
  const m = me && sessionMeeting(me, id);
  if (!m) return null;
  return { me, m, o: otherOf(m, me), st: Store.sessionState(id) || {} };
}

forms['session-start'] = (f, fd) => {
  const ctx = sessionContext(f.dataset.id);
  if (!ctx) return;
  const langs = [String(fd.get('lang0')), String(fd.get('lang1'))];
  if (langs[0] === langs[1]) return showFormError(f, ui('兩輪要選不同的語言，才能互相練習。'));
  unlockAudio();
  const { pool } = topicPool(ctx.me, ctx.o, langs);
  const t = drawTopic(pool);
  run(() => Store.updateSession(ctx.m.id, {
    status: 'running', langs, minutes: Number(fd.get('minutes')) || 15,
    startedAt: Date.now(), pausedAt: null, pausedMs: 0, endedAt: null, skipped: [0, 0], topicId: t.id, topics: [t.id],
  }), '', f);
};

Object.assign(actions, {
  'session-pause'(el) {
    const ctx = sessionContext(el.dataset.id);
    if (ctx?.st.status === 'running') run(() => Store.updateSession(ctx.m.id, { status: 'paused', pausedAt: Date.now() }));
  },
  'session-resume'(el) {
    const ctx = sessionContext(el.dataset.id);
    if (ctx?.st.status !== 'paused') return;
    unlockAudio();
    run(() => Store.updateSession(ctx.m.id, { status: 'running', pausedMs: (ctx.st.pausedMs || 0) + (Date.now() - ctx.st.pausedAt), pausedAt: null }));
  },
  'session-skip'(el) {
    const ctx = sessionContext(el.dataset.id);
    if (!ctx || !['running', 'paused'].includes(ctx.st.status)) return;
    // 把開始時間往前移「剩下的時間」，直接進入下一輪；跳過的時間不算進該語言的說話時間
    const c = sessionClock(ctx.st);
    const skipped = [...(ctx.st.skipped || [0, 0])];
    skipped[c.round % 2] += c.remain + 50;
    run(() => Store.updateSession(ctx.m.id, { startedAt: ctx.st.startedAt - c.remain - 50, skipped }));
  },
  'session-topic'(el) {
    const id = el.dataset.id || el.closest('[data-session]')?.dataset.session;
    const ctx = sessionContext(id);
    if (!ctx) return;
    const { pool } = topicPool(ctx.me, ctx.o, ctx.st.langs || []);
    const t = drawTopic(pool, ctx.st.topics || []);
    const topics = [...new Set([...(ctx.st.topics || []), t.id])];
    run(() => Store.updateSession(ctx.m.id, { topicId: t.id, topics }));
  },
  'session-end'(el) {
    const ctx = sessionContext(el.dataset.id);
    if (!ctx) return;
    confirmDialog(ui('結束交流'), ui('確定要結束這次交流嗎？雙方都會看到交流總結。'), () => {
      const now = Date.now();
      const st = ctx.st;
      const pausedMs = st.status === 'paused' ? (st.pausedMs || 0) + (now - st.pausedAt) : (st.pausedMs || 0);
      const patch = { status: 'ended', endedAt: now, pausedAt: null, pausedMs };
      const split = sessionSplit({ ...st, ...patch });
      const log = {
        meetingId: ctx.m.id, participants: ctx.m.participants, pairId: Store.pairId(ctx.me.id, ctx.o.id),
        date: ctx.m.date, endedAt: now, langs: st.langs || [], langMs: split,
        minutes: Math.round((split[0] + split[1]) / 6000) / 10, topics: (st.topics || []).length,
      };
      run(() => Store.endSession(ctx.m.id, patch, log));
    }, ui('結束交流'), true);
  },
  'session-again'(el) {
    const ctx = sessionContext(el.dataset.id);
    if (!ctx) return;
    const m = ctx.m;
    el.disabled = true;
    const [startMinute, endMinute] = meetingMinutes(m); // 舊資料沒有起訖分鐘時依時段推算
    run(() => Store.proposeMeeting(ctx.o.id, {
      slot: m.slot, date: nextWeekDate(m), startMinute, endMinute,
      mode: m.mode, link: m.link || '', place: m.place || '', note: m.note || '',
    }), ui('已提出下週同一時間，等待 {name} 確認', { name: ctx.o.name }));
  },
  'session-restart'(el) {
    const ctx = sessionContext(el.dataset.id);
    if (ctx) run(() => Store.updateSession(ctx.m.id, { status: 'idle' }));
  },
});

/* ---------- 每秒更新倒數（不重繪整頁）；換語言時響鈴 ---------- */
let sessionLastRound = null;
let sessionLastId = null;
setInterval(() => {
  const page = document.querySelector('.session-page[data-session]');
  if (!page) { sessionLastRound = null; sessionLastId = null; return; }
  const id = page.dataset.session;
  const st = Store.sessionState(id);
  if (!st || !['running', 'paused'].includes(st.status)) return;
  const c = sessionClock(st);
  const time = document.getElementById('session-time');
  if (!time) return;
  time.textContent = mmss(c.remain);
  document.getElementById('session-ring')?.style.setProperty('--p', (1 - c.remain / c.len).toFixed(4));
  if (sessionLastId === id && sessionLastRound !== null && c.round !== sessionLastRound) {
    chime();
    if (typeof toast === 'function') toast(ui('換語言囉！現在請說「{lang}」', { lang: uiLanguage(c.lang) }));
    refresh();
  }
  sessionLastRound = c.round;
  sessionLastId = id;
}, 250);
