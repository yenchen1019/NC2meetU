'use strict';
/**
 * 持續使用設計：語伴連續週數 🔥 與「我的語言學習歷程」
 *   - 以「週」為單位（語言交換通常一週一到兩次，不用每天打卡）
 *   - 有交流的週：用交流模式完成的交流，或已確認、時間已過的交流
 *   - 交流時間：交流模式記錄的實際時間；沒用交流模式的交流以排定的時段長度計算
 */

/* ---------- 週的計算（週一為一週的開始） ---------- */
const dayStr = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function weekKey(date) {
  const d = typeof date === 'string' ? new Date(`${date}T00:00:00`) : new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return dayStr(d);
}
function shiftWeek(key, n) {
  const d = new Date(`${key}T00:00:00`);
  d.setDate(d.getDate() + n * 7);
  return dayStr(d);
}

/** 我完成的所有交流（交流紀錄＋已過時間的已確認交流），每次交流一筆 */
function myExchanges(me) {
  const today = todayStr();
  const logs = db().logs || [];
  const byMeeting = new Map(logs.map(l => [l.meetingId || l.id, l]));
  const list = [];
  myMeetings(me).forEach(m => {
    const log = byMeeting.get(m.id);
    const past = m.status === 'confirmed' && (m.date < today || (m.date === today && meetingHasStarted(m)));
    if (!log && !past) return;
    const o = otherOf(m, me);
    if (!o) return;
    const [s, e] = meetingMinutes(m);
    // 用交流模式完成的，以實際結束的日期計算（提早交流也算在那一週）；否則以排定日期計算
    const date = log?.endedAt ? dayStr(new Date(log.endedAt)) : m.date;
    list.push({
      id: m.id, partner: o, date, week: weekKey(date),
      minutes: log ? log.minutes : (e - s), log: log || null,
    });
  });
  // 只有紀錄、找不到交流資料（例如交流已刪除）的也算進去
  logs.forEach(l => {
    if (list.some(x => x.id === (l.meetingId || l.id))) return;
    const otherId = (l.participants || []).find(id => id !== me.id);
    const o = byId(otherId);
    if (!o) return;
    const date = l.endedAt ? dayStr(new Date(l.endedAt)) : l.date;
    list.push({ id: l.meetingId || l.id, partner: o, date, week: weekKey(date), minutes: l.minutes || 0, log: l });
  });
  return list.sort((a, b) => a.date.localeCompare(b.date));
}

/** 與某位語伴的連續週數：本週有交流就從本週算起，否則從上週算起（本週還有機會延續） */
function partnerStreak(me, o, exchanges = myExchanges(me)) {
  const weeks = new Set(exchanges.filter(x => x.partner.id === o.id).map(x => x.week));
  const thisWeek = weekKey(new Date());
  const doneThisWeek = weeks.has(thisWeek);
  let key = doneThisWeek ? thisWeek : shiftWeek(thisWeek, -1);
  let streak = 0;
  while (weeks.has(key)) { streak++; key = shiftWeek(key, -1); }
  return { streak, doneThisWeek, total: [...weeks].length };
}

function bestStreak(exchanges) {
  const weeks = [...new Set(exchanges.map(x => x.week))].sort();
  let best = 0;
  let run = 0;
  weeks.forEach((w, i) => {
    run = i && shiftWeek(weeks[i - 1], 1) === w ? run + 1 : 1;
    best = Math.max(best, run);
  });
  return best;
}

/** 小徽章：🔥 3 */
function streakBadge(me, o) {
  const { streak, doneThisWeek } = partnerStreak(me, o);
  if (!streak) return '';
  const title = ui('和 {name} 連續 {n} 週都有交流', { name: o.name, n: progressNumber(streak) });
  return `<span class="streak ${doneThisWeek ? '' : 'at-risk'}" title="${esc(title)}" aria-label="${esc(title)}">🔥 ${progressNumber(streak)}</span>`;
}

/** 首頁提醒：本週還沒交流、連續紀錄快斷掉的語伴 */
function streakReminders(me) {
  const ex = myExchanges(me);
  return partnersOf(me).map(o => ({ o, s: partnerStreak(me, o, ex) }))
    .filter(({ s }) => s.streak && !s.doneThisWeek)
    .map(({ o, s }) => `<li><a href="#/chat/${esc(o.id)}"><span><strong>${searchLabel('這週還沒跟 {name} 交流', { name: o.name })}</strong>
      <small>${searchLabel('約個時間，維持 🔥 {n} 週的連續紀錄！', { n: progressNumber(s.streak) })}</small></span>${ICONS.forward}</a></li>`).join('');
}

/* ---------- 徽章 ---------- */
function progressBadges(stats) {
  return [
    ['🌱', '第一次交流', '完成第一次語言交流', stats.count >= 1],
    ['🤝', '交流 5 次', '累積完成 5 次交流', stats.count >= 5],
    ['⏱️', '累積 3 小時', '交流時間累積 3 小時', stats.minutes >= 180],
    ['🏅', '累積 10 小時', '交流時間累積 10 小時', stats.minutes >= 600],
    ['🔥', '連續 4 週', '連續 4 週每週都有交流', stats.best >= 4],
    ['💬', '話題達人', '在交流模式中聊過 20 個話題', stats.topics >= 20],
    ['🌏', '多語探險家', '和 3 位不同的語伴交流過', stats.partners >= 3],
  ];
}

/* ---------- 頁面：我的語言學習歷程 ---------- */
const progressNumber = value => new Intl.NumberFormat(uiLocale).format(value);

function viewProgress(me) {
  const ex = myExchanges(me);
  const minutes = ex.reduce((sum, x) => sum + (x.minutes || 0), 0);
  const partners = new Set(ex.map(x => x.partner.id));
  const topics = ex.reduce((sum, x) => sum + (x.log?.topics || 0), 0);
  const best = bestStreak(ex);
  const stats = { count: ex.length, minutes, partners: partners.size, topics, best };

  // 各語言的說話時間（交流模式紀錄）
  const langMin = new Map();
  ex.forEach(x => (x.log?.langs || []).forEach((l, i) => {
    langMin.set(l, (langMin.get(l) || 0) + (x.log.langMs?.[i] || 0) / 60000);
  }));
  const langRows = [...langMin].sort((a, b) => b[1] - a[1]);
  const maxLang = Math.max(1, ...langRows.map(r => r[1]));

  // 最近 8 週的交流時間
  const thisWeek = weekKey(new Date());
  const weeks = Array.from({ length: 8 }, (_, i) => shiftWeek(thisWeek, i - 7));
  const perWeek = weeks.map(w => ex.filter(x => x.week === w).reduce((s, x) => s + (x.minutes || 0), 0));
  const maxWeek = Math.max(30, ...perWeek);

  const partnerRows = partnersOf(me).map(o => ({ o, s: partnerStreak(me, o, ex) }))
    .sort((a, b) => b.s.streak - a.s.streak || b.s.total - a.s.total);
  const duration = minutes >= 60
    ? new Intl.NumberFormat(uiLocale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(minutes / 60)
    : progressNumber(Math.round(minutes));
  const weekLabel = new Intl.DateTimeFormat(uiLocale, { month: 'numeric', day: 'numeric' });
  const badges = progressBadges(stats);

  return pageHead(searchLabel('我的語言學習歷程'), searchLabel('每一次交流都會記錄在這裡。維持每週和語伴交流，連續紀錄就會一直累積！'))
    + `<div class="progress-stats">
      ${[
        [progressNumber(ex.length), '次', '完成的交流', '包含交流模式完成的，以及時間已過的已確認交流'],
        [duration, minutes >= 60 ? '小時' : '分鐘', '累積交流時間', '所有交流加起來的時間'],
        [progressNumber(partners.size), '位', '交流過的語伴', '至少交流過一次的語伴人數'],
        [`🔥 ${progressNumber(best)}`, '週', '最長連續週數', '有交流的最長連續週數'],
      ].map(([num, unit, label, desc]) => `<div class="card progress-stat">
        <span class="progress-stat-label">${searchLabel(label)}</span>
        <b>${num}<small>${searchLabel(unit)}</small></b>
        <span class="progress-stat-desc">${searchLabel(desc)}</span>
      </div>`).join('')}
    </div>
    <div class="grid-2 progress-grid">
      <section class="card">
        <h2>${searchLabel('語伴連續紀錄')}</h2>
        ${partnerRows.length ? `<ul class="list streak-list">${partnerRows.map(({ o, s }) => `
          <li class="list-item">${avatar(o, 'sm')}<div class="grow"><strong>${esc(o.name)}</strong>
            <small class="muted">${s.streak
              ? (s.doneThisWeek ? searchLabel('本週已交流，連續 {n} 週', { n: progressNumber(s.streak) }) : searchLabel('本週還沒交流，再約一次就能延續！'))
              : searchLabel('累積 {n} 週有交流', { n: progressNumber(s.total) })}</small></div>
            <span class="streak big ${s.streak && !s.doneThisWeek ? 'at-risk' : ''} ${s.streak ? '' : 'none'}">🔥 ${progressNumber(s.streak)}</span>
            <a class="btn soft sm" href="#/chat/${esc(o.id)}">${searchLabel('約下次')}</a></li>`).join('')}</ul>`
          : `<p class="empty">${searchLabel('目前沒有已配對的語伴。')} <a href="#/search">${searchLabel('搜尋學伴')}</a></p>`}
      </section>
      <section class="card">
        <h2>${searchLabel('最近 8 週的交流時間')}</h2>
        <div class="week-chart" role="img" aria-label="${searchLabel('最近 8 週的交流時間')}">
          ${weeks.map((w, i) => `<div class="week-col ${w === thisWeek ? 'now' : ''}">
            <span class="week-val">${perWeek[i] ? esc(progressNumber(Math.round(perWeek[i]))) : ''}</span>
            <span class="week-bar" style="height:${Math.round((perWeek[i] / maxWeek) * 100)}%"></span>
            <span class="week-label">${esc(weekLabel.format(new Date(w + 'T00:00:00')))}</span></div>`).join('')}
        </div>
        <p class="hint">${searchLabel('單位：分鐘。標示的是每週的週一。')}</p>
      </section>
    </div>
    <section class="card">
      <h2>${searchLabel('各語言的說話時間')}</h2>
      ${langRows.length ? `<div class="lang-bars">${langRows.map(([l, mins]) => `
        <div class="lang-bar-row"><span class="lang-name">${esc(uiLanguage(l))}${me.learning.some(x => x.lang === l) ? ` <small class="chip">${searchLabel('學習中')}</small>` : ''}</span>
          <span class="lang-track"><span style="width:${Math.max(3, Math.round((mins / maxLang) * 100))}%"></span></span>
          <span class="lang-min">${esc(progressNumber(Math.round(mins)))} ${searchLabel('分鐘')}</span></div>`).join('')}</div>`
        : `<p class="muted">${searchLabel('使用「交流模式」完成交流後，這裡會顯示每種語言實際說了多久。')}</p>`}
    </section>
    <section class="card">
      <h2>${searchLabel('里程碑徽章')}</h2>
      <div class="badge-grid">${badges.map(([icon, name, desc, got]) => `
        <div class="milestone ${got ? 'got' : ''}"><span class="milestone-icon">${icon}</span><strong>${searchLabel(name)}</strong><small>${searchLabel(desc)}</small></div>`).join('')}</div>
    </section>`;
}
