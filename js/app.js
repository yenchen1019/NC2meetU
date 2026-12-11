'use strict';

/* ==========================================================
 * 基本工具
 * ========================================================== */
const appEl = document.getElementById('app');
const db = () => Store.db;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const byId = id => db().users.find(u => u.id === id);
const levelName = n => C.LEVELS[n] || '';
const intersect = (a, b) => a.filter(x => b.includes(x));

function fmtTime(ts) {
  const d = new Date(ts);
  return Number.isFinite(d.getTime()) ? new Intl.DateTimeFormat(uiLocale, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d) : '';
}
function fmtDateLabel(str) {
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (uiLocaleIndex) return new Intl.DateTimeFormat(uiLocale, { month: 'short', day: 'numeric', weekday: 'short' }).format(dt);
  return `${m}/${String(d).padStart(2, '0')}（${C.DAYS[(dt.getDay() + 6) % 7]}）`;
}

/** 目前登入者；若帳號已被停權則自動登出 */
let suspendedNotified = false;
function currentUser() {
  if (Store.phase !== 'ready' || !Store.authUser) return null;
  const u = byId(Store.authUser.uid);
  if (u && u.status === 'active') return u;
  if (u && u.status === 'suspended' && !suspendedNotified) {
    suspendedNotified = true;
    Store.logout().finally(() => { suspendedNotified = false; });
    setTimeout(() => toast('此帳號已被平台停權，如有疑問請聯絡管理者。', 'error'), 0);
  }
  return null;
}

/** 執行非同步動作：處理按鈕狀態與錯誤訊息；成功回傳 true */
async function run(task, okMsg, form) {
  const btn = form?.querySelector('button[type="submit"]');
  if (btn) btn.disabled = true;
  try {
    await task();
    if (okMsg) toast(okMsg);
    return true;
  } catch (e) {
    if (form && form.isConnected) showFormError(form, e.message);
    else toast(e.message, 'error');
    return false;
  } finally {
    if (btn && btn.isConnected) btn.disabled = false;
  }
}

/* ==========================================================
 * 商業邏輯：關係、封鎖、媒合
 * ========================================================== */
const isBlockedEither = (a, b) => a.blocked.includes(b.id) || b.blocked.includes(a.id);

/** 兩人之間目前有效的邀請關係 */
function relation(me, other) {
  const invs = db().invitations
    .filter(i => (i.fromId === me.id && i.toId === other.id) || (i.fromId === other.id && i.toId === me.id))
    .sort((a, b) => b.createdAt - a.createdAt);
  const accepted = invs.find(i => i.status === 'accepted');
  if (accepted) return { state: 'partner', inv: accepted };
  const pending = invs.find(i => i.status === 'pending');
  if (pending) return { state: pending.fromId === me.id ? 'sent' : 'received', inv: pending };
  return { state: 'none', inv: null };
}

function partnersOf(me) {
  return db().invitations
    .filter(i => i.status === 'accepted' && (i.fromId === me.id || i.toId === me.id))
    .map(i => byId(i.fromId === me.id ? i.toId : i.fromId))
    .filter(u => u && u.status === 'active' && !isBlockedEither(me, u));
}

const isPartner = (me, o) => relation(me, o).state === 'partner';
const localizedLanguages = languages => new Intl.ListFormat(uiLocale).format(languages.map(uiLanguage));
const localizedLanguageLevels = items => new Intl.ListFormat(uiLocale).format(
  items.map(item => uiLanguage(item.lang) + ' · ' + ui(levelName(item.level))));

function isVisibleCandidate(me, o) {
  return o.id !== me.id && o.role === 'user' && o.status === 'active'
    && o.privacy.searchable && !isBlockedEither(me, o);
}

/** 對方的可交流時段是否可被我看到 */
const canSeeAvailability = (me, o) => o.privacy.showAvailability || isPartner(me, o);

/**
 * 計算媒合分數與符合條件
 * mode = 'exchange'（語言交換：對方母語是我想學的）或 'peer'（共同學習：對方也在學同一語言）
 */
function computeMatch(me, o, mode = 'exchange', target = '') {
  const reasons = [];
  let score = 0;
  const myLangs = me.learning.map(x => x.lang);

  if (mode === 'exchange') {
    const teach = o.native.filter(l => (target ? l === target : myLangs.includes(l)));
    if (teach.length) { score += 40; reasons.push(ui('母語是你想學的{languages}', { languages: localizedLanguages(teach) })); }
    const learnMine = o.learning.filter(x => me.native.includes(x.lang));
    if (learnMine.length) {
      score += 25;
      reasons.push(ui('正在學你的母語（{languages}）', { languages: localizedLanguageLevels(learnMine) }));
    }
  } else {
    const shared = o.learning.filter(x => (target ? x.lang === target : myLangs.includes(x.lang)));
    if (shared.length) {
      score += 40;
      reasons.push(ui('共同學習：{languages}', { languages: localizedLanguageLevels(shared) }));
      const close = shared.some(x => {
        const mine = me.learning.find(y => y.lang === x.lang);
        return mine && Math.abs(mine.level - x.level) <= 1;
      });
      if (close) { score += 20; reasons.push(ui('語言程度相近')); }
    }
    if (intersect(o.native, me.native).length) { score += 5; reasons.push(ui('母語相同')); }
  }

  const goals = intersect(o.goals, me.goals);
  if (goals.length) { score += Math.min(15, goals.length * 5); reasons.push(`${ui('共同學習目標')} · ${uiList(goals)}`); }

  const modes = intersect(o.modes, me.modes);
  if (modes.length) { score += 10; reasons.push(`${ui('交流方式')} · ${uiList(modes)}`); }

  const common = canSeeAvailability(me, o) ? sortSlots(intersect(o.availability, me.availability)) : [];
  if (common.length) { score += Math.min(10, common.length * 3); reasons.push(ui('每週有 {count} 小時共同時段', { count: new Intl.NumberFormat(uiLocale).format(common.length) })); }

  return { score: Math.min(100, score), reasons, common };
}

function profileCompleteness(u) {
  const checks = [
    ['母語', u.native.length > 0],
    ['學習語言與程度', u.learning.length > 0],
    ['學習目標', u.goals.length > 0],
    ['交流方式', u.modes.length > 0],
    ['可交流時段', u.availability.length > 0],
    ['自我介紹', u.bio.trim().length > 0],
  ];
  const done = checks.filter(c => c[1]).length;
  return { pct: Math.round((done / checks.length) * 100), missing: checks.filter(c => !c[1]).map(c => c[0]) };
}

function myMeetings(me) {
  return db().meetings.filter(m => m.proposerId === me.id || m.partnerId === me.id);
}
const otherOf = (m, me) => byId(m.proposerId === me.id ? m.partnerId : m.proposerId);

function meetingMinutes(meeting) {
  if (Number.isInteger(meeting.startMinute) && Number.isInteger(meeting.endMinute)) {
    return [meeting.startMinute, meeting.endMinute];
  }
  const start = parseSlot(meeting.slot)[1] * 60;
  return [start, start + (isLegacySlot(meeting.slot) ? 120 : 60)];
}

const clockValue = minute => `${pad2(Math.floor(minute / 60))}:${pad2(minute % 60)}`;
const meetingTime = meeting => meetingMinutes(meeting).map(clockValue).join('–');
const meetingDay = date => (new Date(date + 'T00:00:00').getDay() + 6) % 7;
const meetingTimeOrder = (a, b) => a.date.localeCompare(b.date) || meetingMinutes(a)[0] - meetingMinutes(b)[0];

function meetingHasStarted(meeting, now = new Date()) {
  const today = fmtDate(now);
  return meeting.date < today || (meeting.date === today && meetingMinutes(meeting)[0] <= now.getHours() * 60 + now.getMinutes());
}

function timesOverlap(a, b) {
  const [startA, endA] = meetingMinutes(a);
  const [startB, endB] = meetingMinutes(b);
  return startA < endB && startB < endA;
}

function proposalConflict(proposal, me, partner) {
  return db().meetings.some(m => m.date === proposal.date && ['proposed', 'confirmed'].includes(m.status)
    && [m.proposerId, m.partnerId].some(id => id === me.id || id === partner.id)
    && timesOverlap(m, proposal));
}

function parseClockInput(value) {
  const match = /^(\d{1,2}):?(\d{2})$/.exec(value.trim().normalize('NFKC'));
  if (!match) return NaN;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return hour < 24 && minute < 60 ? hour * 60 + minute : NaN;
}

function openProposalWheel(trigger) {
  const field = trigger.form.elements[trigger.dataset.field];
  const parsed = parseClockInput(field.value);
  const initial = Number.isFinite(parsed) ? parsed : parseClockInput(field.defaultValue);
  const dialog = document.createElement('dialog');
  dialog.className = 'proposal-wheel-dialog';
  dialog.setAttribute('aria-labelledby', 'proposal-wheel-title');

  const wheel = (key, label, count) => `<div class="proposal-wheel-column">
    <span id="proposal-wheel-${key}-label">${searchLabel(label)}</span>
    <div class="proposal-wheel" tabindex="0" role="listbox" aria-labelledby="proposal-wheel-${key}-label" data-unit="${key}">
      ${Array.from({ length: count }, (_, i) => `<div id="proposal-wheel-${key}-${i}" role="option"
        aria-selected="false" data-number="${i}">${pad2(i)}</div>`).join('')}
    </div>
  </div>`;
  dialog.innerHTML = `<h3 id="proposal-wheel-title">${searchLabel(field.name === 'startTime' ? '開始時間' : '結束時間')}</h3>
    <div class="proposal-wheels">${wheel('hour', '小時', 24)}${wheel('minute', '分鐘', 60)}</div>
    <div class="modal-actions">
      <button type="button" class="btn ghost" data-wheel-cancel>${searchLabel('取消')}</button>
      <button type="button" class="btn primary" data-wheel-apply>${searchLabel('套用時間')}</button>
    </div>`;
  document.body.append(dialog);
  dialog.showModal();
  const columns = [...dialog.querySelectorAll('.proposal-wheel')];
  const readers = columns.map((column, unit) => {
    const options = [...column.querySelectorAll('[role="option"]')];
    const rowHeight = options[0].getBoundingClientRect().height;
    let selected = null;
    let frame = 0;
    const read = () => Math.max(0, Math.min(options.length - 1, Math.round(column.scrollTop / rowHeight)));
    const mark = () => {
      const next = options[read()];
      if (next === selected) return;
      selected?.setAttribute('aria-selected', 'false');
      next.setAttribute('aria-selected', 'true');
      column.setAttribute('aria-activedescendant', next.id);
      selected = next;
    };
    const move = value => { column.scrollTop = value * rowHeight; mark(); };
    move(unit === 0 ? Math.floor(initial / 60) : initial % 60);
    column.addEventListener('scroll', () => {
      if (frame) return;
      frame = requestAnimationFrame(() => { frame = 0; mark(); });
    }, { passive: true });
    column.addEventListener('click', event => {
      const option = event.target.closest('[data-number]');
      if (option) move(Number(option.dataset.number));
    });
    column.addEventListener('keydown', event => {
      const values = { ArrowUp: read() - 1, ArrowDown: read() + 1, Home: 0, End: options.length - 1 };
      if (!Object.hasOwn(values, event.key)) return;
      event.preventDefault();
      move(Math.max(0, Math.min(options.length - 1, values[event.key])));
    });
    return read;
  });
  columns[0].focus({ preventScroll: true });
  const close = () => {
    dialog.close();
    dialog.remove();
    trigger.focus({ preventScroll: true });
  };
  dialog.querySelector('[data-wheel-cancel]').addEventListener('click', close);
  dialog.querySelector('[data-wheel-apply]').addEventListener('click', () => {
    field.value = clockValue(readers[0]() * 60 + readers[1]());
    field.dispatchEvent(new Event('input', { bubbles: true }));
    close();
  });
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    close();
  });
}


function proposalTimeFeedback(form, error = '') {
  const feedback = form.querySelector('.proposal-time-error');
  feedback.hidden = !error;
  const message = error ? ui(error) : '';
  if (feedback.textContent !== message) feedback.textContent = message;
  for (const field of [form.elements.date, form.elements.startTime, form.elements.endTime]) {
    field.setAttribute('aria-invalid', String(Boolean(error)));
  }
}

function validateProposalTime(form, me, partner) {
  const { date, startTime, endTime } = form.elements;
  const startMinute = parseClockInput(startTime.value);
  const endMinute = parseClockInput(endTime.value);
  const day = meetingDay(date.value);
  const proposal = { date: date.value, startMinute, endMinute, slot: slotKey(day, Math.floor(startMinute / 60)) };
  const common = intersect(me.availability, partner.availability);
  const hours = Array.from({ length: Math.max(0, Math.ceil(endMinute / 60) - Math.floor(startMinute / 60)) },
    (_, i) => Math.floor(startMinute / 60) + i);
  const daySlots = common.filter(slot => parseSlot(slot)[0] === day);
  const sharedHours = new Set(daySlots.map(slot => parseSlot(slot)[1]));
  let error = '';
  if (!date.value || !startTime.value || !endTime.value) error = '請選擇日期和起訖時間。';
  else if (!Number.isFinite(startMinute) || !Number.isFinite(endMinute)) error = '請輸入有效的 24 小時制時間，例如 08:30。';
  else if (endMinute <= startMinute) error = '結束時間要晚於開始時間。';
  else if (meetingHasStarted(proposal)) error = '請選擇尚未開始的時間。';
  else if (!hours.every(hour => sharedHours.has(hour))) error = '這段時間有一部分超出雙方的共同空檔。';
  else if (proposalConflict(proposal, me, partner)) error = '這段時間與另一筆交流重疊，請換個時段。';
  proposalTimeFeedback(form, error);
  const hint = form.querySelector('.proposal-time-hint');
  const ranges = slotRanges(daySlots).map(range => range.split(' ')[1]);
  const hintText = `${ui('共同時段')} · ${ranges.join(' / ')}`;
  if (hint.textContent !== hintText) hint.textContent = hintText;
  return error ? null : proposal;
}


function meetingsToConfirm(me) {
  const now = new Date();
  return myMeetings(me).filter(m => m.status === 'proposed' && m.partnerId === me.id
    && otherOf(m, me) && !meetingHasStarted(m, now))
    .sort(meetingTimeOrder);
}

function upcomingMeetings(me) {
  const today = todayStr();
  return myMeetings(me)
    .filter(m => m.status === 'confirmed' && m.date >= today)
    .sort(meetingTimeOrder);
}

/** 與某位語伴的聊天紀錄狀態（配對文件上的最後訊息時間與已讀時間） */
function chatInfo(me, o) {
  const pid = Store.pairId(me.id, o.id);
  const pair = db().pairs.find(p => p.id === pid);
  const last = pair?.lastMessageAt || 0;
  const read = pair?.lastRead?.[me.id] || 0;
  return { pid, pair, last, unread: !!pair && last > read && pair.lastSenderId !== me.id };
}

function badgeCounts(me) {
  return {
    chat: me.role === 'admin' ? 0 : partnersOf(me).filter(o => chatInfo(me, o).unread).length,
    inv: db().invitations.filter(i => i.toId === me.id && i.status === 'pending' && byId(i.fromId)?.status === 'active').length,
    meet: meetingsToConfirm(me).length,
    reports: db().reports.filter(r => r.status === 'open').length,
  };
}

/* ==========================================================
 * UI 小元件
 * ========================================================== */
const AVATAR_COLORS = ['#4c6ef5', '#12b886', '#f76707', '#ae3ec9', '#e64980', '#1c7ed6', '#2f9e44', '#f59f00', '#7048e8'];
/** 頭貼只接受壓縮後的圖片資料或 Google 頭貼網址 */
const PHOTO_RE = /^(data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+|https:\/\/lh[0-9]\.googleusercontent\.com\/[^\s"'<>]+)$/;
function avatar(u, size = '') {
  if (u.photo && PHOTO_RE.test(u.photo)) {
    return `<img class="avatar ${size}" src="${esc(u.photo)}" alt="${esc(ui('{name} 的頭貼', { name: u.name }))}" referrerpolicy="no-referrer" loading="lazy">`;
  }
  let h = 0;
  for (const ch of u.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `<span class="avatar ${size}" style="background:${AVATAR_COLORS[h % AVATAR_COLORS.length]}">${esc([...u.name][0] || '?')}</span>`;
}
const chip = (text, cls = '') => `<span class="chip ${cls}">${esc(text)}</span>`;
const chips = (arr, cls = '') => (arr.length ? arr.map(t => chip(uiLanguage(t), cls)).join('') : '<span class="muted" data-ui-text="未填寫">未填寫</span>');
const learnChips = u => (u.learning.length
  ? u.learning.map(x => chip(`${uiLanguage(x.lang)}・${ui(levelName(x.level))}`, 'chip-learn')).join('')
  : '<span class="muted" data-ui-text="未填寫">未填寫</span>');

function profileAvatarLink(person) {
  return `<a class="profile-avatar-link" href="#/user/${esc(person.id)}"
    aria-label="${searchLabel('查看 {name} 的個人檔案', { name: person.name })}">${avatar(person, 'sm')}</a>`;
}

const STATUS_TEXT = {
  pending: ['待回覆', 'st-pending'], accepted: ['已配對', 'st-ok'], rejected: ['已婉拒', 'st-bad'], cancelled: ['已取消', 'st-muted'],
  proposed: ['待確認', 'st-pending'], confirmed: ['已確認', 'st-ok'], expired: ['邀約已過期', 'st-bad'], declined: ['已婉拒', 'st-bad'],
  open: ['待處理', 'st-pending'], resolved: ['已處理', 'st-ok'], dismissed: ['已駁回', 'st-muted'],
  active: ['正常', 'st-ok'], suspended: ['停權中', 'st-bad'],
};
const statusChip = s => `<span class="status ${STATUS_TEXT[s]?.[1] || ''}">${esc(ui(STATUS_TEXT[s]?.[0] || s))}</span>`;

const langOptions = (selected, placeholder) =>
  (placeholder !== undefined ? `<option value="">${esc(ui(placeholder))}</option>` : '')
  + C.LANGS.map(l => `<option value="${esc(l)}" ${l === selected ? 'selected' : ''}>${esc(uiLanguage(l))}</option>`).join('');

function checkChips(name, options, selected) {
  return `<div class="check-chips">${options.map(o => `
    <label class="check-chip"><input type="checkbox" name="${name}" value="${esc(o)}" ${selected.includes(o) ? 'checked' : ''}><span>${esc(uiLanguage(o))}</span></label>`).join('')}</div>`;
}

function availabilityDay(index) {
  if (!uiLocaleIndex) return C.DAYS[index];
  return new Intl.DateTimeFormat(uiLocale, { weekday: 'short', timeZone: 'UTC' })
    .format(Date.UTC(2024, 0, index + 1));
}

function availTable(cellFn) {
  let h = '<div class="avail-wrap"><table class="avail"><thead><tr><th class="corner" data-ui-text="時段">時段</th>'
    + C.DAYS.map((d, i) => `<th>${esc(uiLocaleIndex ? availabilityDay(i) : d.replace('週', ''))}</th>`).join('') + '</tr></thead><tbody>';
  C.HOURS.forEach(hr => {
    h += `<tr><th>${hourRange(hr)}</th>`;
    C.DAYS.forEach((_, d) => { h += `<td>${cellFn(slotKey(d, hr))}</td>`; });
    h += '</tr>';
  });
  return `${h}</tbody></table></div>`;
}

/** 唯讀時段表：可比較「我」與「對方」 */
function availCompare(mine, theirs) {
  return availTable(k => {
    const a = mine.includes(k);
    const b = theirs.includes(k);
    const cls = a && b ? 'common' : b ? 'theirs' : a ? 'mine' : '';
    return `<span class="cell ${cls}" title="${esc(slotLabel(k))}"></span>`;
  }) + `<div class="legend"><span><i class="cell common"></i><span data-ui-text="共同時段">共同時段</span></span><span><i class="cell theirs"></i><span data-ui-text="對方有空">對方有空</span></span><span><i class="cell mine"></i><span data-ui-text="我有空">我有空</span></span></div>`;
}

function availEditor(selected) {
  return availTable(k => `<label class="cell-edit" title="${esc(availabilityDay(parseSlot(k)[0]) + ' ' + slotTime(k))}"><input type="checkbox" name="availability" aria-label="${esc(availabilityDay(parseSlot(k)[0]) + ' ' + slotTime(k))}" value="${k}" ${selected.includes(k) ? 'checked' : ''}><span></span></label>`);
}

/* ---------- Toast / Modal ---------- */
function toast(msg, type = 'ok') {
  let box = document.querySelector('.toasts');
  if (!box) {
    box = document.createElement('div');
    box.className = 'toasts';
    document.body.appendChild(box);
  }
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  t.innerHTML = (type === 'error' ? ICONS.report : ICONS.check) + '<span>' + esc(ui(msg)) + '</span>';
  box.appendChild(t);
  setTimeout(() => t.classList.add('hide'), 2800);
  setTimeout(() => t.remove(), 3200);
}

let pendingConfirm = null;
function openModal(title, body, returnFocus) {
  closeModal();
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop';
  wrap.returnFocus = returnFocus;
  wrap.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <header><h3>${esc(title)}</h3><button class="icon-btn" data-action="close-modal" aria-label="${esc(ui('關閉'))}">${ICONS.close}</button></header>
    <div class="modal-body">${body}</div></div>`;
  wrap.addEventListener('click', e => { if (e.target === wrap) closeModal(); });
  document.body.appendChild(wrap);
  wrap.querySelector('textarea, input, select')?.focus();
}
function closeModal(flush = true) {
  const had = document.querySelector('.modal-backdrop');
  had?.remove();
  if (had && flush) setTimeout(() => {
    tryRender();
    had.returnFocus?.();
  }, 0);
}
function confirmDialog(title, message, onOk, okText = '確定', danger = false) {
  pendingConfirm = onOk;
  openModal(title, `<p>${message}</p>
    <div class="modal-actions"><button class="btn ghost" data-action="close-modal" data-ui-text="取消">取消</button>
    <button class="btn ${danger ? 'danger' : 'primary'}" data-action="confirm-ok">${esc(okText)}</button></div>`);
}

function showFormError(form, msg) {
  let el = form.querySelector('.form-error');
  if (!el) {
    el = document.createElement('div');
    el.className = 'form-error';
    el.setAttribute('role', 'alert');
    form.prepend(el);
  }
  el.textContent = ui(msg);
  el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

/* ==========================================================
 * 版面外框
 * ========================================================== */
function navHtml(me, active) {
  const icons = { home: ICONS.home, search: ICONS.search, invitations: ICONS.mail, chat: ICONS.chat,
    schedule: ICONS.clock, progress: ICONS.spark, profile: ICONS.contact, settings: ICONS.settings, admin: ICONS.shield, 'admin/accounts': ICONS.partners };
  const b = badgeCounts(me);
  const groups = me.role === 'admin'
    ? [['管理', [['admin', '檢舉處理', b.reports], ['admin/accounts', '帳號管理', 0]]],
       ['個人', [['settings', '設定', 0]]]]
    : [['總覽', [['home', '首頁', 0]]],
       ['媒合', [['search', '搜尋學伴', 0], ['invitations', '邀請管理', b.inv]]],
       ['交流', [['chat', '聊天', b.chat], ['schedule', '交流安排', b.meet], ['progress', '學習歷程', 0]]],
       ['個人', [['profile', '我的語言檔案', 0], ['settings', '設定', 0]]]];
  return groups.map(([label, links]) => `<div class="nav-group">
    <span class="nav-group-title">${esc(ui(label))}</span>
    ${links.map(([route, title, count]) => `
      <a href="#/${route}"${active === route ? ' class="active" aria-current="page"' : ''}>
        <span class="nav-icon">${icons[route]}</span><span>${esc(ui(title))}</span>${count ? `<span class="badge">${esc(new Intl.NumberFormat(uiLocale).format(count))}</span>` : ''}
      </a>`).join('')}
  </div>`).join('');
}

/** 手機版底部分頁列：最常用的五個功能；語言檔案、設定放在右上角頭像選單 */
function tabbarHtml(me, active) {
  const b = badgeCounts(me);
  const tabs = me.role === 'admin'
    ? [['admin', '檢舉處理', ICONS.shield, b.reports], ['admin/accounts', '帳號管理', ICONS.partners, 0], ['settings', '設定', ICONS.settings, 0]]
    : [['home', '首頁', ICONS.home, 0], ['search', '搜尋', ICONS.search, 0], ['invitations', '邀請', ICONS.mail, b.inv],
       ['chat', '聊天', ICONS.chat, b.chat], ['schedule', '交流', ICONS.clock, b.meet]];
  return tabs.map(([route, label, icon, count]) => `<a href="#/${route}"${active === route ? ' class="active" aria-current="page"' : ''}>
      <span class="tab-icon">${icon}${count ? `<span class="tab-badge">${count > 99 ? '99+' : count}</span>` : ''}</span><span>${esc(ui(label))}</span></a>`).join('');
}

/** 手機版右上角頭像選單 */
function meMenuHtml(me) {
  const items = me.role === 'admin'
    ? [['#/settings', ICONS.settings, '設定']]
    : [['#/profile', ICONS.contact, '我的語言檔案'], ['#/progress', ICONS.spark, '學習歷程'], ['#/settings', ICONS.settings, '設定']];
  return `<div class="me-menu" role="menu">
    <div class="me-menu-head">${avatar(me, 'sm')}<div><strong>${esc(me.name)}</strong><small>${esc(me.email)}</small></div></div>
    ${items.map(([href, icon, label]) => `<a role="menuitem" href="${href}">${icon}<span>${esc(ui(label))}</span></a>`).join('')}
    ${me.role !== 'admin' ? `<button type="button" role="menuitem" data-action="start-tour"><span class="me-q">?</span><span>${esc(ui('觀看導覽'))}</span></button>` : ''}
    <button type="button" role="menuitem" data-action="logout">${ICONS.logout}<span>${esc(ui('登出'))}</span></button>
  </div>`;
}

const BRAND_MARK = '<span class="brand-logo" aria-hidden="true"><span>N</span><span class="brand-index">2</span></span>';
const BRAND_WORDMARK = '<span class="wordmark" role="img" aria-label="NC²meetU"><span>NC<sup>2</sup>meetU</span></span>';

function shell(me, active, content) {
  return `<div class="layout">
    <aside class="sidebar">
      <a class="brand" href="#/${me.role === 'admin' ? 'admin' : 'home'}">${BRAND_MARK}<span class="brand-name">${BRAND_WORDMARK}<small>政在找語伴</small></span></a>
      <nav id="side-nav" aria-label="${esc(ui('主要導覽'))}" data-active="${active}">${navHtml(me, active)}</nav>
      <div class="sidebar-user">
        ${avatar(me, 'sm')}<div><strong>${esc(me.name)}</strong><small>${esc(me.email)}</small></div>
        ${me.role !== 'admin' ? `<button class="icon-btn tour-help" data-action="start-tour" title="${esc(ui('觀看導覽'))}" aria-label="${esc(ui('觀看導覽'))}">?</button>` : ''}
        <button class="icon-btn" data-action="logout" title="${esc(ui('登出'))}" aria-label="${esc(ui('登出'))}">${ICONS.logout}</button>
        <button type="button" class="me-btn" data-action="me-menu" aria-haspopup="menu" aria-expanded="false" aria-label="${esc(ui('我的'))}">${avatar(me, 'sm')}</button>
      </div>
    </aside>
    <nav class="tabbar" id="tabbar" aria-label="${esc(ui('主要導覽'))}">${tabbarHtml(me, active)}</nav>
    <main class="main" id="main-content" data-page="${esc(active)}">${content}</main>
  </div>`;
}

const pageHead = (title, sub = '', extra = '') =>
  `<header class="page-head"><div><h1>${title}</h1>${sub ? `<p class="muted">${sub}</p>` : ''}</div>${extra}</header>`;

/* ==========================================================
 * 頁面：登入 / 註冊
 * ========================================================== */
/* ---------- 曾經登入的帳號（只存在這台裝置的瀏覽器） ---------- */
const SavedAccounts = {
  KEY: 'nc2meetu-saved-accounts',
  list() {
    try { return JSON.parse(localStorage.getItem(this.KEY)) || []; } catch { return []; }
  },
  save(list) {
    try { localStorage.setItem(this.KEY, JSON.stringify(list.slice(0, 5))); } catch { /* 無痕模式等情況可忽略 */ }
  },
  add(acc) {
    this.save([{ ...acc, lastAt: Date.now() }, ...this.list().filter(a => a.email !== acc.email)]);
  },
  remove(email) {
    this.save(this.list().filter(a => a.email !== email));
  },
};

function uiIcon(shape) {
  return `<svg class="ui-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${shape}</svg>`;
}

const ICONS = {
  home: uiIcon('<path d="m3 10 9-7 9 7v10h-6v-6H9v6H3z"/>'),
  search: uiIcon('<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>'),
  chat: uiIcon('<path d="M4 5h16v11h-9l-5 4v-4H4z"/>'),
  settings: uiIcon('<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="8" cy="6" r="2" fill="var(--sidebar-bg)"/><circle cx="15" cy="12" r="2" fill="var(--sidebar-bg)"/><circle cx="10" cy="18" r="2" fill="var(--sidebar-bg)"/>'),
  shield: uiIcon('<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/><path d="m9 12 2 2 4-4"/>'),
  lock: uiIcon('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
  spark: uiIcon('<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3zM19 15v6m-3-3h6"/>'),
  cap: uiIcon('<path d="m2 9 10-5 10 5-10 5-10-5zm4 2v5c2 2 10 2 12 0v-5"/>'),
  mail: uiIcon('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>'),
  grip: uiIcon('<path d="M8 5h.01M16 5h.01M8 12h.01M16 12h.01M8 19h.01M16 19h.01" stroke-width="3"/>'),
  pinPartner: uiIcon('<path d="m15 3 6 6-3 1-3 4v2l-2 2-7-7 2-2h2l4-3zM9 15l-5 5"/>'),
  favorite: uiIcon('<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9Z"/>'),
  recall: uiIcon('<path d="M4 7h16m-11 0V4h6v3M6 7l1 13h10l1-13m-8 3v7m4-7v7"/>'),
  reply: uiIcon('<path d="m9 5-5 5 5 5M4 10h9a6 6 0 0 1 6 6v3"/>'),
  report: uiIcon('<path d="M10.3 4.4a2 2 0 0 1 3.4 0l7.3 12.5a2 2 0 0 1-1.7 3H4.7a2 2 0 0 1-1.7-3zM12 9v4m0 3h.01"/>'),
  block: uiIcon('<circle cx="12" cy="12" r="8.5"/><path d="m6 6 12 12"/>'),
  close: uiIcon('<path d="m6 6 12 12M18 6 6 18"/>'),
  back: uiIcon('<path d="M20 12H4m7-7-7 7 7 7"/>'),
  forward: uiIcon('<path d="M4 12h16m-7-7 7 7-7 7"/>'),
  external: uiIcon('<path d="M13 5h6v6m0-6-8 8M10 5H6a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-4"/>'),
  pin: uiIcon('<path d="M19 10c0 4.7-7 10.5-7 10.5S5 14.7 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.3"/>'),
  video: uiIcon('<rect x="3" y="6" width="12" height="12" rx="2"/><path d="m15 10 5-2.5v9L15 14"/>'),
  edit: uiIcon('<path d="m4 20 4.5-1 10-10a2 2 0 0 0-3-3l-10 10L4 20zm9-11 3 3"/>'),
  clock: uiIcon('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l2.8 1.8"/>'),
  check: uiIcon('<path d="m5 12 4 4 10-9"/>'),
  send: uiIcon('<path d="M21 3 9 15m12-12-5 18-4-9-9-4z"/>'),
  partners: uiIcon('<circle cx="9" cy="8.5" r="3"/><path d="M3.5 19v-1.5a4 4 0 0 1 4-4h3a4 4 0 0 1 4 4V19M15 5.8a3 3 0 0 1 0 5.5m2 2.7a4 4 0 0 1 3.5 4V19"/>'),
  archive: uiIcon('<rect x="4" y="5" width="16" height="4" rx="1"/><path d="M6 9v9a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V9m-8 4h4"/>'),
  contact: uiIcon('<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8" cy="10" r="1.5"/><path d="M5.5 15c.6-3 4.4-3 5 0m3-5h4m-4 4h4"/>'),
  logout: uiIcon('<path d="M11 5H6a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h5m2-7h7m-3-3 3 3-3 3"/>'),
  chevron: uiIcon('<path d="m6 9 6 6 6-6"/>'),
  plus: uiIcon('<path d="M12 5v14M5 12h14"/>'),
  exchange: uiIcon('<path d="M4 8h15m-4-4 4 4-4 4M20 16H5m4-4-4 4 4 4"/>'),
  photo: uiIcon('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1.5"/><path d="m4 17 5-4 3 3 3-4 5 5"/>'),
};

/** 登入相關頁面的共用外框：上方品牌主視覺＋下方白色卡片 */
function authShell(content, compact = false) {
  return `<div class="auth-page">
    <header class="auth-hero ${compact ? 'compact' : ''}">
      <div class="hero-deco" aria-hidden="true"><span class="d1">Aa</span><span class="d2">あ</span><span class="d3">한</span><span class="d4">文</span><span class="d5">¿?</span></div>
      <div class="app-icon">${BRAND_MARK}</div>
      <div class="hero-brand">${BRAND_WORDMARK}</div>
      <p class="hero-sub" data-ui-text="你教我母語，我陪你練口說">你教我母語，我陪你練口說</p>
      ${compact ? '' : `<div class="hero-pills">
        <span>${ICONS.shield}${searchLabel('政大信箱認證')}</span>
        <span>${ICONS.lock}${searchLabel('配對後才公開聯絡方式')}</span>
        <span>${ICONS.spark}${searchLabel('互補智慧媒合')}</span>
      </div>`}
    </header>
    <section class="auth-sheet">${content}</section>
  </div>`;
}

const googleButton = label => `<button type="button" class="btn-google" data-action="google-login">${ICONS.cap}<span>${esc(ui(label))}</span></button>`;

function savedAccountsHtml() {
  const list = SavedAccounts.list();
  if (!list.length) return '';
  return `<div class="saved-accounts">
    <p class="saved-title" data-ui-text="曾經登入的帳號">曾經登入的帳號</p>
    <ul>${list.map(a => `
      <li><button type="button" class="saved-acc" data-action="saved-login" data-email="${esc(a.email)}" data-google="${a.google ? '1' : ''}">
        <span class="avatar sm" style="background:${a.google ? '#3b5bdb' : '#12b886'}">${esc([...(a.name || a.email)][0])}</span>
        <span class="grow"><strong>${esc(a.name || a.email.split('@')[0])}</strong><small>${esc(a.email)}</small></span>
        <span class="acc-tag">${a.google ? 'Google' : '信箱'}</span>
      </button><button type="button" class="icon-btn acc-remove" data-action="saved-remove" data-email="${esc(a.email)}" aria-label="從這台裝置移除 ${esc(a.email)}">${ICONS.close}</button></li>`).join('')}
    </ul>
  </div>`;
}

function viewLogin() {
  const demos = !window.SHOW_DEMO_ACCOUNTS ? [] : [
    ['王小明（中文母語・學日文/英文）', '111356001@nccu.edu.tw', 'demo123'],
    ['佐藤 由紀（日文母語・學中文）', '113ex001@nccu.edu.tw', 'demo123'],
    ['Emma Johnson（英文母語・學中文）', '113ex003@nccu.edu.tw', 'demo123'],
    ['平台管理者', 'admin@nccu.edu.tw', 'admin123'],
  ];
  return authShell(`
    <h1 data-ui-text="歡迎來到 NC²meetU">歡迎來到 NC²meetU</h1>
    <p class="muted sheet-lead" data-ui-text="僅限政大學生使用，請用學校帳號登入。">僅限政大學生使用，請用學校帳號登入。</p>
    ${googleButton('使用政大 Google 帳號登入')}
    ${savedAccountsHtml()}
    <div class="or-divider"><span data-ui-text="或用學校信箱">或用學校信箱</span></div>
    <form data-form="login" novalidate>
      <label class="field"><span data-ui-text="政大信箱">政大信箱</span><input type="email" name="email" autocomplete="username" placeholder="student-id@g.nccu.edu.tw" required></label>
      <label class="field"><span data-ui-text="密碼">密碼</span><input type="password" name="password" autocomplete="current-password" required></label>
      <button class="btn block btn-outline" type="submit">${ICONS.mail}${searchLabel('登入')}</button>
    </form>
    <p class="center sheet-links"><a href="#/forgot" data-ui-text="忘記密碼？">忘記密碼？</a><span>・</span>${searchLabel('還沒有帳號？')}<a href="#/register" data-ui-text="立即註冊">立即註冊</a></p>
    ${demos.length ? `<div class="demo-box">
      <strong>示範帳號（點選自動填入）</strong>
      ${demos.map(([label, email, pw]) => `<button class="demo-btn" data-action="fill-login" data-email="${email}" data-pw="${pw}">${esc(label)}<small>${email}</small></button>`).join('')}
    </div>` : ''}`);
}

function viewRegister() {
  return authShell(`
    <h1 data-ui-text="建立帳號">建立帳號</h1>
    <p class="muted sheet-lead" data-ui-text="用政大 Google 帳號最快，不用另外驗證信箱。">用政大 Google 帳號最快，不用另外驗證信箱。</p>
    ${googleButton('使用政大 Google 帳號註冊')}
    <div class="or-divider"><span data-ui-text="或用學校信箱">或用學校信箱</span></div>
    <form data-form="register" novalidate>
      <label class="field"><span data-ui-text="顯示名稱">顯示名稱</span><input name="name" maxlength="30" required></label>
      <label class="field"><span data-ui-text="政大信箱">政大信箱</span><input type="email" name="email" placeholder="student-id${C.EMAIL_DOMAIN}" required></label>
      <label class="field"><span data-ui-text="密碼（至少 6 碼）">密碼（至少 6 碼）</span><input type="password" name="password" autocomplete="new-password" required></label>
      <label class="field"><span data-ui-text="確認密碼">確認密碼</span><input type="password" name="password2" autocomplete="new-password" required></label>
      <label class="check"><input type="checkbox" name="agree">${searchLabel('我已了解：平臺不會在未經我同意下公開聯絡方式；違反社群規範的帳號可能被停權。')}</label>
      <p class="hint" data-ui-text="送出後會寄驗證信到你的政大信箱，完成驗證才能開始使用。">送出後會寄驗證信到你的政大信箱，完成驗證才能開始使用。</p>
      <button class="btn primary block" type="submit" data-ui-text="建立帳號">建立帳號</button>
    </form>
    <p class="center sheet-links">${searchLabel('已有帳號？')}<a href="#/login" data-ui-text="返回登入">返回登入</a></p>`, true);
}

function viewForgot() {
  return authShell(`
    <h1 data-ui-text="重設密碼">重設密碼</h1>
    <p class="muted sheet-lead" data-ui-text="輸入註冊時使用的政大信箱，我們會寄送重設密碼的連結。用 Google 登入的帳號不需要密碼。">輸入註冊時使用的政大信箱，我們會寄送重設密碼的連結。用 Google 登入的帳號不需要密碼。</p>
    <form data-form="forgot" novalidate>
      <label class="field"><span data-ui-text="政大信箱">政大信箱</span><input type="email" name="email" autocomplete="username" placeholder="student-id${C.EMAIL_DOMAIN}" required></label>
      <button class="btn primary block" type="submit" data-ui-text="寄送重設連結">寄送重設連結</button>
    </form>
    <p class="center sheet-links"><a href="#/login" data-ui-text="返回登入">返回登入</a></p>`, true);
}

function viewVerify() {
  const email = Store.authUser?.email || '';
  return authShell(`
    <h1>${ICONS.mail} 請驗證你的政大信箱</h1>
    <p>我們已寄出驗證信到 <b>${esc(email)}</b>。請到政大信箱點選信中的連結，完成後回到這裡按下「我已完成驗證」。</p>
    <p class="hint">沒收到信？請檢查垃圾郵件匣，或重新寄送。驗證是為了確認每位使用者都是政大成員，降低假帳號與騷擾的風險。</p>
    <button class="btn primary block" data-action="check-verified">我已完成驗證</button>
    <p class="center sheet-links"><button class="link-btn" data-action="resend-verify">重新寄送驗證信</button><span>・</span><button class="link-btn" data-action="logout">改用其他帳號</button></p>`, true);
}

const viewLoading = (msg = '資料載入中…') => `<div class="loading-screen" role="status"><div class="spinner" aria-hidden="true"></div><p class="muted">${esc(ui(msg))}</p></div>`;

/* ==========================================================
 * 頁面：首頁
 * ========================================================== */
function viewHome(me) {
  const b = badgeCounts(me);
  const comp = profileCompleteness(me);
  const partners = partnersOf(me);
  const now = new Date();
  const upcoming = upcomingMeetings(me).filter(m => otherOf(m, me) && !meetingHasStarted(m, now));
  const recs = db().users
    .filter(o => isVisibleCandidate(me, o) && relation(me, o).state === 'none'
      && o.native.some(l => me.learning.some(x => x.lang === l)))
    .map(o => ({ o, m: computeMatch(me, o, 'exchange') }))
    .sort((a, b2) => b2.m.score - a.m.score)
    .slice(0, 3);
  const notices = me.notices.map((n, i) => `
    <div class="notice warn"><div><strong>${searchLabel('平台通知')}</strong><p>${esc(n.text)}</p><small class="muted">${fmtTime(n.at)}</small></div>
    <button class="icon-btn" data-action="notice-dismiss" data-idx="${i}" aria-label="${searchLabel('關閉通知')}">${ICONS.close}</button></div>`).join('');
  const actionLink = (count, label, href) => count ? `<li><a href="${href}"><strong>${searchLabel(label)}</strong>
    <span class="home-count">${esc(new Intl.NumberFormat(uiLocale).format(count))}</span>${ICONS.forward}</a></li>` : '';
  const actions = actionLink(b.inv, '待回覆的邀請', '#/invitations/received')
    + actionLink(b.meet, '待我確認的交流', '#/schedule/confirm')
    + streakReminders(me)
    + (comp.pct < 100 ? `<li><a href="#/profile"><span><strong>${searchLabel('語言檔案完成度 {percent}', { percent: uiPercent(comp.pct) })}</strong>
      <small>${searchLabel('尚未填寫：{fields}。完整的檔案能讓媒合結果更準確。', { fields: uiList(comp.missing) })}</small></span>${ICONS.forward}</a></li>` : '');
  return `<div class="home-hub">
    <header class="home-intro">${pageHead(searchLabel('嗨，{name}', { name: me.name }))}
      <a class="btn primary" href="#/search">${searchLabel('找語言學伴')}${ICONS.forward}</a>
    </header>
    ${notices}
    <div class="home-priority ${actions && (upcoming.length || partners.length) ? 'home-priority-split' : ''}">
      <section class="home-tasks ${actions ? 'home-task-surface' : ''}">
        <h2>${searchLabel('待你處理')}</h2>
        ${actions ? `<ul class="home-task-list">${actions}</ul>` : `<p class="muted">${searchLabel('目前沒有待處理的事項。')}</p>`}
      </section>
      ${upcoming.length || partners.length ? `<section class="home-exchanges">
        <div class="card-head"><h2>${searchLabel('即將進行的交流')}</h2><a href="#/schedule">${searchLabel('全部')}</a></div>
        ${upcoming.length ? `<ul class="list">${upcoming.slice(0, 3).map(m => {
          const o = otherOf(m, me);
          return `<li class="list-item">${avatar(o, 'sm')}<div class="grow">
            <a href="#/schedule/${encodeURIComponent(m.id)}"><strong>${esc(o.name)}</strong></a>
            <small>${esc(fmtDateLabel(m.date))} · ${esc(meetingTime(m))} · ${searchLabel(m.mode)}</small></div>
            ${sessionButton(m)}${joinButton(m)}</li>`;
        }).join('')}</ul>` : `<a class="btn soft sm" href="#/schedule">${searchLabel('安排交流')}</a>`}
      </section>` : ''}
    </div>
    ${partners.length ? `<section class="home-partners"><div class="card-head">
      <h2>${searchLabel('我的語伴圈')} <span class="home-count">${esc(new Intl.NumberFormat(uiLocale).format(partners.length))}</span></h2>
      <a href="#/chat">${searchLabel('全部')}</a></div>
      <ul class="home-people">${partners.slice(0, 4).map(o => {
        const relevant = intersect(o.native, me.learning.map(x => x.lang));
        const languages = relevant.length ? relevant : o.native;
        return `<li><a href="#/chat/${esc(o.id)}">${avatar(o, 'sm')}<span><strong>${esc(o.name)}</strong>
          <small>${esc(new Intl.ListFormat(uiLocale).format(languages.slice(0, 2).map(uiLanguage)))}</small></span></a></li>`;
      }).join('')}</ul>
    </section>` : ''}
    <section class="home-discovery"><div class="card-head">
      <h2>${searchLabel('為你推薦')}</h2><a href="#/search">${searchLabel('搜尋更多')}</a></div>
      ${recs.length ? `<ul class="home-people">${recs.map(({ o, m }) => `
        <li><a href="#/user/${esc(o.id)}">${avatar(o, 'sm')}<span><strong>${esc(o.name)}</strong>
          <small>${esc(new Intl.ListFormat(uiLocale).format(intersect(o.native, me.learning.map(x => x.lang)).slice(0, 2).map(uiLanguage)))}</small></span>
          <span class="home-count" aria-label="${searchLabel('條件適配度')} ${esc(uiPercent(m.score))}">${esc(uiPercent(m.score))}</span></a></li>`).join('')}</ul>`
      : `<p>${searchLabel(me.learning.length ? '目前沒有新的推薦對象，試著調整搜尋條件看看。' : '請先在「我的語言檔案」設定想學的語言。')}</p>`}
      <div class="home-explore-actions">
        ${me.learning.length && me.native.length ? `<button type="button" class="btn ghost sm" data-action="home-peer">${searchLabel('共同學習')}</button>`
          : `<a class="btn soft sm" href="#/profile">${searchLabel('我的語言檔案')}</a>`}
      </div>
    </section>
  </div>`;
}


/* ==========================================================
 * 頁面：搜尋學伴
 * ========================================================== */
const searchState = { mode: 'exchange', target: '', native: '', mutual: false, levelMin: 1, levelMax: 5, goals: [], modes: [], overlap: false, keyword: '', sort: 'score' };

function levelOf(me, o) {
  const s = searchState;
  if (s.mode === 'exchange') {
    const lv = o.learning.filter(x => me.native.includes(x.lang)).map(x => x.level);
    return lv.length ? Math.max(...lv) : 0;
  }
  const langs = s.target ? [s.target] : me.learning.map(x => x.lang);
  const lv = o.learning.filter(x => langs.includes(x.lang)).map(x => x.level);
  return lv.length ? Math.max(...lv) : 0;
}

function runSearch(me) {
  const s = searchState;
  const myLangs = me.learning.map(x => x.lang);
  const [lo, hi] = [Math.min(s.levelMin, s.levelMax), Math.max(s.levelMin, s.levelMax)];
  const levelActive = lo > 1 || hi < 5;

  return db().users
    .filter(o => isVisibleCandidate(me, o))
    .map(o => ({ o, m: computeMatch(me, o, s.mode, s.target) }))
    .filter(({ o, m }) => {
      if (s.mode === 'exchange') {
        if (!o.native.some(l => (s.target ? l === s.target : myLangs.includes(l)))) return false;
        if (s.mutual && !o.learning.some(x => me.native.includes(x.lang))) return false;
      } else {
        if (!o.learning.some(x => (s.target ? x.lang === s.target : myLangs.includes(x.lang)))) return false;
        if (s.native && !o.native.includes(s.native)) return false;
      }
      if (levelActive) {
        const lv = levelOf(me, o);
        if (lv < lo || lv > hi) return false;
      }
      if (s.goals.length && !s.goals.some(g => o.goals.includes(g))) return false;
      if (s.modes.length && !s.modes.some(x => o.modes.includes(x))) return false;
      if (s.overlap && !m.common.length) return false;
      if (s.keyword && !keywordMatch(o, s.keyword)) return false;
      return true;
    })
    .sort((a, b) => (s.sort === 'slots' ? b.m.common.length - a.m.common.length : 0) || b.m.score - a.m.score);
}

function relationButton(me, o) {
  const r = relation(me, o);
  if (r.state === 'partner') return `<a class="btn primary sm" href="#/chat/${o.id}" data-ui-text="聊天">聊天</a><a class="btn soft sm" href="#/schedule" data-ui-text="安排交流">安排交流</a>`;
  if (r.state === 'sent') return '<button class="btn sm" disabled data-ui-text="已送出邀請">已送出邀請</button>';
  if (r.state === 'received') return '<a class="btn soft sm" href="#/invitations" data-ui-text="回覆對方邀請">回覆對方邀請</a>';
  return `<button class="btn primary sm" data-action="open-invite" data-id="${o.id}" data-ui-text="送出學伴邀請">送出學伴邀請</button>`;
}

function keywordMatch(o, kw) {
  const text = `${o.name} ${o.privacy.showBio ? o.bio : ''} ${o.privacy.showDepartment ? o.department : ''}`.toLowerCase();
  return text.includes(kw);
}


const SEARCH_PAGE_SIZE = 12;
const DEFAULT_SEARCH = { target: '', native: '', mutual: false, levelMin: 1, levelMax: 5, goals: [], modes: [], overlap: false, keyword: '', sort: 'score' };
const searchView = { main: SEARCH_PAGE_SIZE, partial: SEARCH_PAGE_SIZE, expanded: false, y: 0, detailId: null };
const searchModeName = mode => ui(mode === 'peer' ? '共同學習' : '語言交換');
const searchLabel = (key, values) => esc(ui(key, values));

function activeSearchFilters() {
  const s = searchState;
  const items = [];
  if (s.target) items.push(['target', '', uiLanguage(s.target)]);
  if (s.mode === 'peer' && s.native) items.push(['native', '', ui('母語') + ' · ' + uiLanguage(s.native), true]);
  if (s.mode === 'exchange' && s.mutual) items.push(['mutual', '', ui('雙向語言互補'), true]);
  if (Math.min(s.levelMin, s.levelMax) > 1 || Math.max(s.levelMin, s.levelMax) < 5) {
    items.push(['level', '', [s.levelMin, s.levelMax].sort((a, b) => a - b).map(n => ui(levelName(n))).join(' – ')]);
  }
  items.push(...s.goals.map(v => ['goals', v, ui(v), true]), ...s.modes.map(v => ['modes', v, ui(v)]));
  if (s.overlap) items.push(['overlap', '', ui('共同時段'), true]);
  if (s.keyword) items.push(['keyword', '', ui('關鍵字') + ' · ' + s.keyword]);
  return items;
}

function searchChipsHtml() {
  const filters = activeSearchFilters();
  return filters.length ? `<div class="discover-applied">
    <h2>${searchLabel('已套用的條件')}</h2>
    <div class="discover-chip-list">${filters.map(([key, value, label]) => `
      <button type="button" class="discover-chip" data-action="remove-search-filter" data-key="${key}"
        data-value="${esc(value)}" aria-label="${searchLabel('移除篩選條件：{label}', { label })}">${esc(label)} ${ICONS.close}</button>`).join('')}
    </div>
    <button type="button" class="link-btn" data-action="reset-search">${searchLabel('清除全部')}</button>
  </div>` : '';
}

function discoverCard(me, person, match) {
  const { mode, target } = searchState;
  const targets = target ? [target] : me.learning.map(item => item.lang);
  const shared = person.learning.filter(item => targets.includes(item.lang));
  const nativeMatch = person.native.filter(lang => targets.includes(lang));
  const learningMine = person.learning.filter(item => me.native.includes(item.lang));
  const showLanguages = values => values.slice(0, 2).map(uiLanguage).join(' · ');
  const languageParts = mode === 'peer'
    ? [shared.length ? ui('共同學習：{languages}', { languages: showLanguages(shared.map(item => item.lang)) })
      : ui(person.learning.length ? '沒有共同目標語言' : '尚未提供學習語言')]
    : nativeMatch.length
      ? [ui('母語：{languages}', { languages: showLanguages(nativeMatch) }),
        learningMine.length ? ui('想學：{languages}', { languages: showLanguages(learningMine.map(item => item.lang)) }) : ''].filter(Boolean)
      : [ui(person.native.length ? '母語與目標語言不同' : '尚未提供母語')];
  const overlapKnown = canSeeAvailability(me, person) && me.availability.length && person.availability.length;
  const indicators = [];
  if (mode === 'exchange' && nativeMatch.length && learningMine.length) indicators.push(['fit', '雙向語言互補']);
  if (intersect(person.goals, me.goals).length) indicators.push(['fit', '共同學習目標']);
  indicators.push(match.common.length ? ['fit', '時段相符'] : overlapKnown ? ['neutral', '時段待協調'] : ['unknown', '時段資料不足']);
  const department = person.privacy.showDepartment ? person.department : '';
  return `<article class="card cand discover-card" data-candidate="${esc(person.id)}">
    <div class="discover-person">
      ${profileAvatarLink(person)}
      <div class="discover-identity"><h3><a href="#/user/${esc(person.id)}">${esc(person.name)}</a></h3>
        ${department ? `<p>${esc(department)}</p>` : ''}</div>
      <div class="discover-score"><strong>${esc(uiPercent(match.score))}</strong><span>${searchLabel('條件適配度')}</span></div>
    </div>
    <p class="discover-language">${languageParts.map(esc).join(ICONS.exchange)}</p>
    <ul class="discover-indicators" aria-label="${searchLabel('媒合摘要')}">${indicators.map(([status, label]) =>
      `<li class="discover-condition-${status}">${searchLabel(label)}</li>`).join('')}</ul>
    <a class="discover-profile" href="#/user/${esc(person.id)}"
      aria-label="${searchLabel('查看 {name} 的個人檔案', { name: person.name })}">${searchLabel('查看個人檔案')} ${ICONS.forward}</a>
  </article>`;
}

function searchResultBatch(me, items, group) {
  const displayed = Math.min(items.length, searchView[group]);
  if (!displayed) return '';
  return `<div class="cand-grid discover-grid" data-search-group="${group}">
    ${items.slice(0, displayed).map(({ o, m }) => discoverCard(me, o, m)).join('')}
  </div><div class="discover-page">
    <p>${searchLabel('已顯示 {shown}／{total} 位', { shown: displayed, total: items.length })}</p>
    ${displayed < items.length ? `<button type="button" class="btn" data-action="more-search" data-group="${group}">${searchLabel('查看更多學伴')}</button>` : ''}
  </div>`;
}

function searchResultsHtml(me) {
  const { mode, target, keyword } = searchState;
  const results = runSearch(me);
  const shown = new Set(results.map(r => r.o.id));
  const others = keyword
    ? db().users.filter(o => isVisibleCandidate(me, o) && !shown.has(o.id) && keywordMatch(o, keyword))
      .map(o => ({ o, m: computeMatch(me, o, mode, target) }))
    : [];
  return `<p id="search-count" class="discover-count">${searchLabel('共找到 {count} 位符合條件的學伴', { count: results.length })}</p>
    ${results.length ? searchResultBatch(me, results, 'main') : `<section class="discover-empty">
      <h3>${searchLabel('目前沒有完全符合這些條件的學伴。')}</h3>
      <p>${searchLabel('試著放寬程度、交流方式或可交流時段，看看是否有更多學伴。')}</p>
      <button type="button" class="btn" data-action="adjust-search">${searchLabel('調整篩選條件')}</button>
    </section>`}
    ${others.length ? `<section class="discover-partial" aria-labelledby="partial-results-heading">
      <div class="discover-partial-head"><h3 id="partial-results-heading">${searchLabel('其他符合「{keyword}」的同學', { keyword })}</h3>
      <p>${searchLabel('未符合全部篩選條件')}</p></div>
      ${searchResultBatch(me, others, 'partial')}
    </section>` : ''}`;
}

function viewSearchStatus(error = false) {
  return pageHead(searchLabel('搜尋學伴')) + `<section class="card discover-empty"
    role="${error ? 'alert' : 'status'}">
    <h2>${searchLabel(error ? '暫時無法載入學伴資料' : '資料載入中…')}</h2>
    ${error ? `<button type="button" class="btn" data-action="reload">${searchLabel('重新整理')}</button>` : '<span class="spinner sm" aria-hidden="true"></span>'}
  </section>`;
}

function viewSearch(me) {
  const title = pageHead(searchLabel('搜尋學伴'), searchLabel('從你想練習的語言開始，找到適合一起學習的人。'));
  if (!me.learning.length || !me.native.length) {
    return title + `<div class="card empty"><p>${searchLabel('先設定母語和想學的語言，就能開始找學伴。')}</p>
      <a class="btn primary" href="#/profile">${searchLabel('我的語言檔案')}</a></div>`;
  }
  const s = searchState;
  const targets = [...new Set([...me.learning.map(x => x.lang), ...C.LANGS.filter(l => !me.native.includes(l)), ...(s.target ? [s.target] : [])])];
  const levels = selected => C.LEVELS.slice(1).map((level, i) =>
    `<option value="${i + 1}" ${selected === i + 1 ? 'selected' : ''}>${searchLabel(level)}</option>`).join('');
  const levelLanguage = s.mode === 'exchange' ? me.native.map(uiLanguage).join(' / ') : s.target ? uiLanguage(s.target) : ui('目標語言');
  return `<div class="discover">${title}
    <form id="search-form" class="card discover-form" data-form="search">
      <fieldset class="discover-mode">
        <legend>${searchLabel('學習模式')}</legend>
        <div>${[['exchange', '對方的母語是你想學的語言'], ['peer', '一起練習相同的目標語言']].map(([mode, hint]) => `
          <label><input type="radio" name="mode" value="${mode}" ${s.mode === mode ? 'checked' : ''}>
          <span>${esc(searchModeName(mode))}</span><small>${searchLabel(hint)}</small></label>`).join('')}</div>
      </fieldset>
      <div class="discover-fields">
        <label class="field"><span>${searchLabel('目標語言')}</span><select name="target">
          <option value="">${searchLabel('我所有的學習語言')}</option>
          ${targets.map(lang => `<option value="${esc(lang)}" ${s.target === lang ? 'selected' : ''}>${esc(uiLanguage(lang))}${me.learning.some(x => x.lang === lang) ? '' : ' · ' + searchLabel('不在我的檔案中')}</option>`).join('')}
        </select></label>
        <fieldset class="discover-range"><legend>${searchLabel('對方的 {language} 程度', { language: levelLanguage })}</legend>
          <div><select name="levelMin" aria-label="${searchLabel('最低程度')}">${levels(s.levelMin)}</select>
          <span aria-hidden="true">–</span><select name="levelMax" aria-label="${searchLabel('最高程度')}">${levels(s.levelMax)}</select></div>
        </fieldset>
        <label class="field discover-keyword"><span>${searchLabel('關鍵字')}</span>
          <input name="keyword" value="${esc(s.keyword)}" placeholder="${searchLabel('姓名、系所或自我介紹')}"></label>
      </div>
      <fieldset class="discover-modes"><legend>${searchLabel('交流方式')}</legend>${checkChips('modes', C.MODES, s.modes)}</fieldset>
      <details class="discover-advanced" ${searchView.expanded ? 'open' : ''}>
        <summary>${searchLabel('進階篩選')} <span id="search-advanced-count">${advancedSearchCount()}</span></summary>
        <div class="discover-fields">
          <fieldset><legend>${searchLabel('學習目標')}</legend>${checkChips('goals', C.GOALS, s.goals)}</fieldset>
          <div class="discover-advanced-options">
            ${s.mode === 'peer'
              ? `<label class="field"><span>${searchLabel('對方母語')}</span><select name="native">${langOptions(s.native, '不限')}</select></label>`
              : `<label class="check"><input type="checkbox" name="mutual" ${s.mutual ? 'checked' : ''}>${searchLabel('只顯示也想學我母語的人')}</label>`}
            <label class="check"><input type="checkbox" name="overlap" ${s.overlap ? 'checked' : ''}>${searchLabel('只顯示有共同可交流時段的人')}</label>
          </div>
        </div>
      </details>
      <div class="discover-actions"><button type="button" class="link-btn" data-action="reset-search">${searchLabel('重設條件')}</button>
        <button type="submit" class="btn primary">${searchLabel('搜尋學伴')}</button></div>
    </form>
    <div id="search-applied">${searchChipsHtml()}</div>
    <section aria-labelledby="search-results-title">
      <div class="discover-results-head">
        <div><h2 id="search-results-title" tabindex="-1">${searchLabel('搜尋結果')}</h2>
          <p id="search-result-mode">${esc(searchModeName(s.mode))} · ${esc(s.target ? uiLanguage(s.target) : ui('我所有的學習語言'))}</p></div>
        <label class="field"><span>${searchLabel('排序')}</span><select name="sort" form="search-form">
          <option value="score" ${s.sort === 'score' ? 'selected' : ''}>${searchLabel('適配度高到低')}</option>
          <option value="slots" ${s.sort === 'slots' ? 'selected' : ''}>${searchLabel('共同時段多到少')}</option>
        </select></label>
      </div>
      <p id="search-announcement" class="discover-sr-only" role="status"></p>
      <div id="search-results">${searchResultsHtml(me)}</div>
    </section>
  </div>`;
}

function advancedSearchCount() {
  const count = activeSearchFilters().filter(item => item[3]).length;
  return count ? `(${count})` : '';
}

function resetSearchPages() {
  searchView.main = SEARCH_PAGE_SIZE;
  searchView.partial = SEARCH_PAGE_SIZE;
}

function renderSearchResults(me) {
  document.getElementById('search-applied').innerHTML = searchChipsHtml();
  document.getElementById('search-advanced-count').textContent = advancedSearchCount();
  document.getElementById('search-results').innerHTML = searchResultsHtml(me);
  document.getElementById('search-announcement').textContent = document.getElementById('search-count').textContent;
}

function rememberSearchDisclosure() {
  searchView.expanded = document.querySelector('.discover-advanced')?.open ?? searchView.expanded;
}

function redrawSearch(focusSelector) {
  rememberSearchDisclosure();
  refresh();
  document.querySelector(focusSelector)?.focus({ preventScroll: true });
}

function removeSearchFilter(key, value) {
  if (key === 'level') {
    searchState.levelMin = DEFAULT_SEARCH.levelMin;
    searchState.levelMax = DEFAULT_SEARCH.levelMax;
  } else if (key === 'goals' || key === 'modes') {
    searchState[key] = searchState[key].filter(item => item !== value);
  } else if (['target', 'native', 'mutual', 'overlap', 'keyword'].includes(key)) {
    searchState[key] = DEFAULT_SEARCH[key];
  }
}

function readSearchForm(form) {
  const fd = new FormData(form);
  Object.assign(searchState, {
    mode: fd.get('mode') || 'exchange',
    target: fd.get('target') || '',
    native: fd.get('native') || '',
    mutual: fd.has('mutual'),
    levelMin: Number(fd.get('levelMin')) || 1,
    levelMax: Number(fd.get('levelMax')) || 5,
    goals: fd.getAll('goals'),
    modes: fd.getAll('modes'),
    overlap: fd.has('overlap'),
    keyword: String(fd.get('keyword') || '').trim().toLowerCase(),
    sort: fd.get('sort') || 'score',
  });
}

/* ==========================================================
 * 頁面：查看使用者資料
 * ========================================================== */
function viewUser(me, id) {
  const o = byId(id);
  if (!o || o.role !== 'user' || o.id === me.id) {
    return pageHead(searchLabel('找不到使用者')) + '<div class="card empty">此使用者不存在。<a href="#/search" data-ui-text="返回搜尋">返回搜尋</a></div>';
  }
  if (me.blocked.includes(o.id)) {
    return pageHead(esc(o.name)) + `<div class="card empty">你已封鎖此使用者。<button class="btn ghost sm" data-action="unblock" data-id="${o.id}" data-ui-text="解除封鎖">解除封鎖</button></div>`;
  }
  const rel = relation(me, o);
  if (o.status !== 'active' || o.blocked.includes(me.id) || (!o.privacy.searchable && rel.state === 'none')) {
    return pageHead(searchLabel('無法查看')) + '<div class="card empty">此使用者目前無法查看。<a href="#/search" data-ui-text="返回搜尋">返回搜尋</a></div>';
  }
  const partner = rel.state === 'partner';
  const fromSearch = id === searchView.detailId;
  const m = computeMatch(me, o, fromSearch ? searchState.mode : 'exchange', fromSearch ? searchState.target : '');
  const showAvail = canSeeAvailability(me, o);

  return `<button class="back link-btn" data-action="back">${ICONS.back}${esc(ui('返回'))}</button>`
    + `<section class="card profile-hero">
      ${avatar(o, 'lg')}
      <div class="grow">
        <h1>${esc(o.name)} ${partner ? '<span class="status st-ok" data-ui-text="我的語伴">我的語伴</span>' : ''}</h1>
        <p class="muted">${o.privacy.showDepartment ? esc(o.department) : searchLabel('系所未公開')} · ${searchLabel('加入於 {date}', { date: new Date(o.createdAt).toLocaleDateString(uiLocale) })}</p>
        <div class="hero-actions">${relationButton(me, o)}
          <button class="btn ghost sm" data-action="open-report" data-id="${o.id}">${ICONS.report}${esc(ui('檢舉'))}</button>
          <button class="btn ghost sm" data-action="block" data-id="${o.id}">${ICONS.block}${esc(ui('封鎖'))}</button></div>
      </div>
      <div class="score big" title="${esc(searchModeName(fromSearch ? searchState.mode : 'exchange'))}"><b>${m.score}</b><small>%</small><em>${searchLabel('條件適配度')}</em></div>
    </section>
    <div class="grid-2">
      <section class="card">
        <h2 data-ui-text="語言背景">語言背景</h2>
        <dl class="cand-info">
          <dt data-ui-text="母語">母語</dt><dd>${chips(o.native, 'chip-native')}</dd>
          <dt data-ui-text="學習中">學習中</dt><dd>${learnChips(o)}</dd>
          <dt data-ui-text="學習目標">學習目標</dt><dd>${chips(o.goals)}</dd>
          <dt data-ui-text="交流方式">交流方式</dt><dd>${chips(o.modes)}</dd>
        </dl>
        <h2 data-ui-text="自我介紹">自我介紹</h2>
        <p class="bio">${o.privacy.showBio ? (esc(o.bio) || '<span class="muted" data-ui-text="尚未填寫">尚未填寫</span>') : '<span class="muted">對方未公開自我介紹</span>'}</p>
      </section>
      <section class="card">
        <h2 data-ui-text="與你的契合條件">與你的契合條件</h2>
        ${m.reasons.length ? `<ul class="reasons">${m.reasons.map(r => `<li>${ICONS.check}<span>${esc(r)}</span></li>`).join('')}</ul>` : '<p class="muted">目前沒有明顯符合的條件。</p>'}
        <h2 data-ui-text="聯絡方式">聯絡方式</h2>
        ${partner ? `<p class="contact">${ICONS.contact} ${esc(o.contact) || '<span class="muted">對方尚未填寫</span>'}</p>`
          : '<p class="muted" data-ui-text="雙方配對成功後才會顯示聯絡方式。">雙方配對成功後才會顯示聯絡方式。</p>'}
      </section>
    </div>
    <section class="card">
      <h2 data-ui-text="可交流時段">可交流時段</h2>
      ${showAvail ? availCompare(me.availability, o.availability) + (m.common.length ? `<p>${searchLabel('共同時段')} · ${slotRanges(m.common).map(range => { const [day, time] = range.split(' '); return chip(`${availabilityDay(C.DAYS.indexOf(day))} ${time}`, 'chip-ok'); }).join('')}</p>` : '<p class="muted">目前沒有共同時段。</p>')
        : '<p class="muted">對方未公開可交流時段，配對成功後即可查看共同時段。</p>'}
    </section>`;
}

/* ==========================================================
 * 頁面：邀請管理
 * ========================================================== */
function viewInvitations(me, tab = 'received') {
  const list = db().invitations
    .filter(i => (tab === 'sent' ? i.fromId === me.id : i.toId === me.id))
    .filter(i => byId(tab === 'sent' ? i.toId : i.fromId))
    .sort((a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1) || b.createdAt - a.createdAt);
  const b = badgeCounts(me);

  const item = i => {
    const o = byId(tab === 'sent' ? i.toId : i.fromId);
    const hidden = o.status !== 'active' || isBlockedEither(me, o);
    let actions = '';
    if (i.status === 'pending' && !hidden) {
      actions = tab === 'sent'
        ? `<button class="btn ghost sm" data-action="inv-cancel" data-id="${i.id}" data-ui-text="取消邀請">取消邀請</button>`
        : `<button class="btn ghost sm" data-action="inv-reject" data-id="${i.id}" data-ui-text="婉拒">婉拒</button>
           <button class="btn primary sm" data-action="inv-accept" data-id="${i.id}" data-ui-text="接受邀請">接受邀請</button>`;
    } else if (i.status === 'accepted' && !hidden) {
      actions = `<a class="btn soft sm" href="#/schedule">${searchLabel('安排交流')}</a>`;
    }
    return `<li class="card inv">
      <div class="inv-head">${hidden ? avatar(o, 'sm') : profileAvatarLink(o)}
        <div class="grow">${hidden ? `<strong>${esc(o.name)}</strong>` : `<a href="#/user/${o.id}"><strong>${esc(o.name)}</strong></a>`}
          <small class="muted">${searchLabel(tab === 'sent' ? '你送出' : '對方送出')} · ${esc(fmtTime(i.createdAt))}${i.updatedAt && i.updatedAt !== i.createdAt ? ` · ${searchLabel('更新於 {date}', { date: fmtTime(i.updatedAt) })}` : ''}</small></div>
        ${statusChip(i.status)}</div>
      <p class="inv-msg">${esc(i.message)}</p>
      ${i.reply ? `<p class="inv-reply"><b data-ui-text="回覆：">回覆：</b>${esc(i.reply)}</p>` : ''}
      ${hidden ? '<p class="muted small" data-ui-text="此使用者目前無法互動（已封鎖或帳號停用）。">此使用者目前無法互動（已封鎖或帳號停用）。</p>' : ''}
      ${actions ? `<div class="inv-actions">${actions}</div>` : ''}
    </li>`;
  };

  return pageHead(searchLabel('邀請管理'), searchLabel('查看學伴邀請的處理狀態，接受、婉拒或取消尚未完成的邀請'))
    + `<div class="tabs">
      <a href="#/invitations" class="${tab !== 'sent' ? 'active' : ''}">${searchLabel('收到的邀請')}${b.inv ? `<span class="badge">${esc(new Intl.NumberFormat(uiLocale).format(b.inv))}</span>` : ''}</a>
      <a href="#/invitations/sent" class="${tab === 'sent' ? 'active' : ''}" data-ui-text="送出的邀請">送出的邀請</a></div>`
    + (list.length ? `<ul class="inv-list">${list.map(item).join('')}</ul>`
      : `<div class="card empty">${tab === 'sent' ? `${searchLabel('你還沒有送出任何邀請。')} <a href="#/search">${searchLabel('搜尋學伴')}</a>` : searchLabel('目前沒有收到邀請。')}</div>`);
}

/* ==========================================================
 * 頁面：交流安排
 * ========================================================== */
const isOnlineMode = mode => mode !== '校內面對面';
/** 只接受 http(s) 網址，避免 javascript: 等危險連結 */
function safeUrl(u) {
  try {
    const url = new URL(String(u || '').trim());
    return ['https:', 'http:'].includes(url.protocol) ? url.href : '';
  } catch { return ''; }
}
const joinButton = m => (safeUrl(m.link)
  ? `<a class="btn primary sm" href="${esc(safeUrl(m.link))}" target="_blank" rel="noopener noreferrer">${ICONS.video} ${searchLabel('加入會議')}</a>` : '');

function meetingRow(me, m, actions = '') {
  const o = otherOf(m, me);
  const active = m.status === 'proposed' ? !meetingHasStarted(m) : m.status === 'confirmed' && m.date >= todayStr();
  const detail = isOnlineMode(m.mode)
    ? (safeUrl(m.link) ? '' : (active ? '<span class="warn-text" data-ui-text="尚未提供會議連結">尚未提供會議連結</span>' : ''))
    : (m.place ? `<span class="meeting-location">${ICONS.pin}${esc(m.place)}</span>` : (active ? '<span class="warn-text" data-ui-text="尚未決定地點">尚未決定地點</span>' : ''));
  const editBtn = active ? `<button class="btn ghost sm" data-action="mt-edit" data-id="${m.id}">${ICONS.edit} ${searchLabel(isOnlineMode(m.mode) ? '會議連結／方式' : '地點／方式')}</button>` : '';
  return `<li class="card meet" id="meeting-${encodeURIComponent(m.id)}" tabindex="-1">
    <div class="meet-date"><b>${fmtDateLabel(m.date)}</b><span>${meetingTime(m)}</span></div>
    <div class="grow"><div class="meet-who"><a class="schedule-profile-link" href="#/user/${esc(o.id)}">${avatar(o, 'sm')}<strong>${esc(o.name)}</strong></a>${statusChip(m.status === 'proposed' && !active ? 'expired' : m.status)}</div>
      <small class="muted">${searchLabel(m.mode)}${detail ? `・${detail}` : ''}${m.note ? `・${esc(m.note)}` : ''} · ${searchLabel(m.proposerId === me.id ? '由你提出' : '由對方提出')}</small></div>
    <div class="meet-actions">${m.status === 'confirmed' && active ? sessionButton(m) : ''}${active ? joinButton(m) : ''}${editBtn}${actions}</div>
  </li>`;
}

/** 已確認的交流：進入交流模式（雙語輪替計時器＋破冰話題） */
const sessionButton = m => `<a class="btn primary sm session-start-btn" href="#/session/${encodeURIComponent(m.id)}">▶ ${searchLabel('開始交流')}</a>`;

/** 會議連結／見面地點欄位（提出時間與修改時共用） */
function meetingPlaceFields(mode, m = {}) {
  const online = isOnlineMode(mode);
  return `<label class="field wide f-link" ${online ? '' : 'hidden'}><span>${searchLabel('會議連結')} (Google Meet, Zoom, Teams…)</span>
      <span class="input-row"><input type="url" name="link" maxlength="500" value="${esc(m.link || '')}" placeholder="https://meet.google.com/xxx-xxxx-xxx">
      <a class="btn soft sm" href="https://meet.google.com/new" target="_blank" rel="noopener noreferrer" title="${searchLabel('建立 Google Meet')}">${searchLabel('建立 Google Meet')} ${ICONS.external}</a></span>
      <small class="hint">${searchLabel('建立後可將連結貼到這裡，也可以稍後補上。')}</small></label>
    <label class="field wide f-place" ${online ? 'hidden' : ''}><span><span data-ui-text="見面地點">見面地點</span></span>
      <input name="place" maxlength="60" value="${esc(m.place || '')}" placeholder="${searchLabel('見面地點')}"></label>`;
}

function proposeForm(me, o, common, extrasOpen) {
  if (!common.length) {
    return `<p class="muted">你們目前沒有共同的可交流時段。可以到 <a href="#/profile" data-ui-text="我的語言檔案">我的語言檔案</a> 增加時段，或透過聯絡方式另外討論。</p>`;
  }
  const days = [...new Set(common.map(slot => parseSlot(slot)[0]))];
  const slotsOn = date => common.filter(slot => parseSlot(slot)[0] === meetingDay(date))
    .map(slot => ({ date, startMinute: parseSlot(slot)[1] * 60, endMinute: (parseSlot(slot)[1] + 1) * 60 }));
  // 從今天起算；今天的共同時段都已開始的話就不列出今天
  const dates = days.flatMap(day => nextDatesForDay(day, 4)
    .filter(date => slotsOn(date).some(proposal => !meetingHasStarted(proposal))).slice(0, 3)).sort();
  const suggested = dates.flatMap(date => slotsOn(date).filter(proposal => !meetingHasStarted(proposal)));
  const initial = suggested.find(proposal => !proposalConflict(proposal, me, o)) ?? suggested[0];
  const initialRanges = slotRanges(common.filter(slot => parseSlot(slot)[0] === meetingDay(initial.date)))
    .map(range => range.split(' ')[1]).join(' / ');
  const feedbackId = 'proposal-time-' + encodeURIComponent(o.id);
  // 列出全部交流方式，雙方都偏好的排前面並標示
  const modes = intersect(me.modes, o.modes);
  const ordered = [...modes, ...C.MODES.filter(x => !modes.includes(x))];
  const modeOpts = ordered.map(x => `<option value="${esc(x)}">${searchLabel(x)}${modes.includes(x) ? `（${searchLabel('雙方都偏好')}）` : ''}</option>`).join('');
  return `<form class="propose" data-form="propose" data-partner="${o.id}" novalidate>
    <div class="proposal-fields proposal-basics">
      <label class="field"><span>${searchLabel('交流日期')}</span><select name="date" required>
        ${dates.map(date => `<option value="${date}" ${date === initial.date ? 'selected' : ''}>${esc(fmtDateLabel(date))}</option>`).join('')}
      </select></label>
      <label class="field"><span>${searchLabel('交流方式')}</span><select name="mode">${modeOpts}</select></label>
    </div>
    <fieldset class="proposal-time" aria-describedby="${feedbackId}-format ${feedbackId}-hint ${feedbackId}-error">
      <div class="proposal-fields">
        ${[['startTime', '開始時間', initial.startMinute], ['endTime', '結束時間', initial.endMinute]].map(([name, label, minute]) => `
          <div class="proposal-clock-field">
            <label class="field"><span>${searchLabel(label)}</span>
              <input name="${name}" type="text" inputmode="numeric" autocomplete="off" spellcheck="false" maxlength="5"
                placeholder="HH:MM" value="${clockValue(minute)}" required>
            </label>
            <button type="button" class="icon-btn" data-action="proposal-wheel" data-field="${name}"
              aria-label="${searchLabel(label)} · ${searchLabel('用輪盤選擇時間')}" aria-haspopup="dialog" title="${searchLabel('用輪盤選擇時間')}">${ICONS.clock}</button>
          </div>`).join('')}
      </div>
      <p id="${feedbackId}-format" class="hint proposal-time-hint">${searchLabel('24 小時制，可輸入 0830 或 08:30。')}</p>
      <p id="${feedbackId}-hint" class="hint proposal-time-hint">${searchLabel('共同時段')} · ${esc(initialRanges)}</p>
      <p id="${feedbackId}-error" class="proposal-time-error" role="alert" hidden></p>
    </fieldset>
    <details class="proposal-extras" ${extrasOpen ? 'open' : ''}>
      <summary>${searchLabel('地點、連結與備註（選填）')}</summary>
      ${meetingPlaceFields(ordered[0])}
      <label class="field"><span><span data-ui-text="備註">備註</span></span><input name="note" maxlength="100" placeholder="${searchLabel('備註')}"></label>
    </details>
    <div class="proposal-footer"><button class="btn primary" type="submit">${searchLabel('提出交流時間')}</button></div>
  </form>`;
}

function schedulePartnerPrefs(me) {
  const saved = readFontSettings('nc2meetu.schedulePartners.' + me.id);
  return {
    pinned: new Set(Array.isArray(saved.pinned) ? saved.pinned : []),
    order: Array.isArray(saved.order) ? saved.order : [],
  };
}

function saveSchedulePartnerOrder(list, me) {
  const rows = [...list.children];
  try {
    localStorage.setItem('nc2meetu.schedulePartners.' + me.id, JSON.stringify({
      order: rows.map(row => row.dataset.partnerRow),
      pinned: rows.filter(row => row.dataset.pinned === 'true').map(row => row.dataset.partnerRow),
    }));
  } catch {
    toast('無法儲存在此瀏覽器', 'error');
  }
}

function moveSchedulePartner(row, before, me) {
  const list = row.parentElement;
  if (before !== row && row.nextElementSibling !== before) list.insertBefore(row, before);
  saveSchedulePartnerOrder(list, me);
  document.getElementById('schedule-sort-status').textContent = ui('{name} 已移到第 {position} 位', {
    name: row.querySelector('.schedule-partner > summary strong').textContent,
    position: new Intl.NumberFormat(uiLocale).format([...list.children].indexOf(row) + 1),
  });
}

let scheduleDrag = null;
document.addEventListener('pointermove', e => {
  if (e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
  const tab = e.target.closest('.settings-nav a');
  if (!tab) return;
  const rect = tab.getBoundingClientRect();
  tab.style.setProperty('--pointer-x', (e.clientX - rect.left) + 'px');
  tab.style.setProperty('--pointer-y', (e.clientY - rect.top) + 'px');
  tab.setAttribute('data-pointer', '');
}, { passive: true });
document.addEventListener('pointerout', e => {
  const tab = e.target.closest('.settings-nav a');
  if (tab && !tab.contains(e.relatedTarget)) tab.removeAttribute('data-pointer');
});

document.addEventListener('pointerdown', e => {
  const handle = e.target.closest('[data-schedule-drag]');
  if (!handle || e.button !== 0 || !e.isPrimary) return;
  handle.setPointerCapture(e.pointerId);
  scheduleDrag = { row: handle.closest('[data-partner-row]'), pointerId: e.pointerId, target: null };
});
document.addEventListener('pointermove', e => {
  if (!scheduleDrag || e.pointerId !== scheduleDrag.pointerId) return;
  const { row, target: previous } = scheduleDrag;
  previous?.removeAttribute('data-drop');
  const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-partner-row]');
  const allowed = target && target !== row && target.parentElement === row.parentElement && target.dataset.pinned === row.dataset.pinned;
  scheduleDrag.target = allowed ? target : null;
  if (allowed) {
    const box = target.getBoundingClientRect();
    target.dataset.drop = e.clientY < box.top + box.height / 2 ? 'before' : 'after';
  }
});
function finishScheduleDrag(e) {
  if (!scheduleDrag || e.pointerId !== scheduleDrag.pointerId) return;
  const { row, target } = scheduleDrag;
  scheduleDrag = null;
  if (!target) return;
  const before = target.dataset.drop === 'before' ? target : target.nextElementSibling;
  target.removeAttribute('data-drop');
  const me = currentUser();
  if (e.type === 'pointerup' && me && target.isConnected && row.isConnected) moveSchedulePartner(row, before, me);
}
document.addEventListener('pointerup', finishScheduleDrag);
document.addEventListener('pointercancel', finishScheduleDrag);
document.addEventListener('lostpointercapture', finishScheduleDrag);
document.addEventListener('keydown', e => {
  if (!e.target.matches('[data-schedule-drag]') || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
  const row = e.target.closest('[data-partner-row]');
  const up = e.key === 'ArrowUp';
  const sibling = up ? row.previousElementSibling : row.nextElementSibling;
  const me = currentUser();
  e.preventDefault();
  if (me && sibling?.dataset.pinned === row.dataset.pinned) {
    moveSchedulePartner(row, up ? sibling : sibling.nextElementSibling, me);
    e.target.focus({ preventScroll: true });
  }
});

function viewSchedule(me) {
  const mine = myMeetings(me).filter(m => otherOf(m, me));
  const today = todayStr();
  const toConfirm = meetingsToConfirm(me);
  const myProposals = mine.filter(m => m.status === 'proposed' && m.proposerId === me.id && !meetingHasStarted(m));
  const upcoming = upcomingMeetings(me);
  const history = mine.filter(m => m.status === 'proposed' ? meetingHasStarted(m) : m.status !== 'confirmed' || m.date < today)
    .sort((a, b) => b.date.localeCompare(a.date));
  const { pinned, order } = schedulePartnerPrefs(me);
  const positions = new Map(order.map((id, index) => [id, index]));
  const rank = o => positions.get(o.id) ?? order.length;
  const partners = partnersOf(me).sort((a, b) =>
    Number(pinned.has(b.id)) - Number(pinned.has(a.id)) || rank(a) - rank(b));

  const openPartner = document.querySelector('.schedule-partner[open]');
  const openId = openPartner?.dataset.partner;
  const comparisonOpen = openPartner?.querySelector('.schedule-compare')?.open;
  const extrasOpen = openPartner?.querySelector('.proposal-extras')?.open;
  return pageHead(esc(ui('交流安排')), searchLabel('查看與語伴的共同時段，提出並確認交流時間'))
    + `<section aria-labelledby="meeting-inbox-title"><h2 id="meeting-inbox-title" tabindex="-1" class="sec-title">${ICONS.clock} ${esc(ui('待我確認的交流'))}</h2>
      ${toConfirm.length ? `<ul class="meet-list">${toConfirm.map(m => meetingRow(me, m,
        `<button class="btn ghost sm" data-action="mt-decline" data-id="${esc(m.id)}">${esc(ui('婉拒'))}</button><button class="btn primary sm" data-action="mt-confirm" data-id="${esc(m.id)}">${esc(ui('確認時間'))}</button>`)).join('')}</ul>`
        : `<div class="card empty">${esc(ui('目前沒有待你確認的交流。'))}</div>`}</section>`
    + `<section><h2 id="meeting-upcoming-title" tabindex="-1" class="sec-title">${ICONS.check} ${esc(ui('已確認的交流'))}</h2>${upcoming.length
      ? `<ul class="meet-list">${upcoming.map(m => meetingRow(me, m, `<button class="btn ghost sm" data-action="mt-cancel" data-id="${m.id}" data-ui-text="取消">取消</button>`)).join('')}</ul>`
      : `<div class="card empty">${esc(ui('目前沒有已確認的交流。'))}</div>`}</section>`
    + (myProposals.length ? `<section><h2 class="sec-title">${ICONS.send} ${searchLabel('我提出、等待對方確認')}</h2><ul class="meet-list">${myProposals.map(m => meetingRow(me, m,
      `<button class="btn ghost sm" data-action="mt-cancel" data-id="${m.id}"><span data-ui-text="撤回">撤回</span></button>`)).join('')}</ul></section>` : '')
    + `<section aria-labelledby="schedule-partners-title"><h2 id="schedule-partners-title" class="sec-title">${ICONS.partners} ${searchLabel('我的語伴與共同時段')}</h2>
      ${partners.length ? `<p id="schedule-sort-help" class="discover-sr-only">${searchLabel('拖曳或按上下方向鍵調整組內順序。')}</p>
        <p id="schedule-sort-status" class="discover-sr-only" role="status"></p>
        <ul class="schedule-partner-list">${partners.map(o => {
        const common = sortSlots(intersect(me.availability, o.availability));
        const open = openId === o.id;
        const compare = open && comparisonOpen;
        const status = common.length ? searchLabel('每週有 {count} 小時共同時段', { count: new Intl.NumberFormat(uiLocale).format(common.length) })
          : searchLabel('目前沒有共同時段');
        return `<li class="schedule-partner-row" data-partner-row="${esc(o.id)}" data-pinned="${pinned.has(o.id)}">
          <details class="card partner schedule-partner" name="schedule-partners" data-partner="${esc(o.id)}" ${open ? 'open' : ''}>
          <summary>${profileAvatarLink(o)}<span class="grow"><a href="#/user/${esc(o.id)}"><strong>${esc(o.name)}</strong></a>
            <small class="muted">${status}</small></span>
            <span class="schedule-partner-action">${searchLabel(common.length ? '安排交流' : '共同時段')}${ICONS.chevron}</span></summary>
          <div class="partner-body">
            ${proposeForm(me, o, common, open && extrasOpen)}
            <div class="schedule-partner-tools">
              <a class="btn ghost sm" href="#/chat/${esc(o.id)}">${searchLabel('聊天')}</a>
              <a class="btn ghost sm" href="#/user/${esc(o.id)}">${searchLabel('查看個人檔案')}</a>
            </div>
            <details class="schedule-compare" ${compare ? 'open' : ''}>
              <summary>${searchLabel('比較每週時段')}</summary>
              <div class="schedule-compare-body">${compare ? availCompare(me.availability, o.availability) : ''}</div>
            </details>
          </div>
        </details>
        <div class="schedule-order-controls">
          <button type="button" class="icon-btn" data-action="pin-schedule-partner" aria-pressed="${pinned.has(o.id)}"
            aria-label="${searchLabel('置頂語伴')} ${esc(o.name)}" title="${searchLabel('置頂語伴')}">${ICONS.pinPartner}</button>
          <button type="button" class="icon-btn" data-schedule-drag aria-describedby="schedule-sort-help"
            aria-label="${searchLabel('調整排序：{name}', { name: o.name })}" title="${searchLabel('拖曳或按上下方向鍵調整組內順序。')}">${ICONS.grip}</button>
        </div></li>`;
      }).join('')}</ul>` : `<div class="card empty">${searchLabel('目前沒有已配對的語伴。')} <a href="#/search">${searchLabel('搜尋學伴')}</a></div>`}
    </section>`
    + (history.length ? `<details class="card history"><summary>${ICONS.archive} ${searchLabel('歷史紀錄（{count}）', { count: new Intl.NumberFormat(uiLocale).format(history.length) })}</summary><ul class="meet-list">${history.map(m => meetingRow(me, m)).join('')}</ul></details>` : '');
}

/* ==========================================================
 * 頁面：聊天（配對成功的語伴之間）
 * ========================================================== */
const fmtClock = t => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
function fmtChatDay(t) {
  const d = new Date(t);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((today - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
  if (diff === 0) return ui('今天');
  if (diff === 1) return ui('昨天');
  return fmtDateLabel(fmtDate(d));
}

function chatListHtml(me, activeId) {
  const partners = partnersOf(me)
    .map(o => ({ o, info: chatInfo(me, o) }))
    .sort((a, b) => b.info.last - a.info.last);
  if (!partners.length) return `<div class="empty">${searchLabel('目前沒有已配對的語伴。')} <a href="#/search">${searchLabel('搜尋學伴')}</a></div>`;
  return partners.map(({ o, info }) => {
    const active = o.id === activeId;
    const destination = active ? 'user' : 'chat';
    const profileLabel = active ? searchLabel('查看 {name} 的個人檔案', { name: o.name }) : '';
    return `<a class="chat-item ${active ? 'active' : ''}" href="#/${destination}/${esc(o.id)}"
      ${active ? `title="${profileLabel}" aria-label="${profileLabel}"` : ''}>
      ${avatar(o, 'sm')}
      <span class="grow"><strong>${esc(o.name)} ${streakBadge(me, o)}</strong><small class="muted">${info.last ? `${esc(fmtChatDay(info.last))} ${fmtClock(info.last)}` : searchLabel('還沒有訊息')}</small></span>
      ${info.unread ? `<span class="dot" aria-label="${searchLabel('有未讀訊息')}"></span>` : ''}
    </a>`;
  }).join('');
}

function chatScript(value) {
  const text = String(value ?? '').normalize('NFC');
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return 'ja';
  if (/\p{Script=Hangul}/u.test(text)) return 'ko';
  if (/\p{Script=Thai}/u.test(text)) return 'th';
  if (/[ăđơưạ-ỹ]/iu.test(text)) return 'vi';
  if (/\p{Script=Han}/u.test(text)) return 'han';
  if (/\p{Script=Cyrillic}/u.test(text)) return 'ru';
  return 'default';
}

function chatMessageText(text) {
  const parts = String(text ?? '').split(/([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}々ー]+|[\p{Script=Thai}\p{Mark}]+|[\p{Script=Cyrillic}\p{Mark}]+|[\p{Script=Latin}\p{Mark}]+(?:[ \t]+[\p{Script=Latin}\p{Mark}]+)*)/u);
  return parts.map((part, index) => {
    const value = esc(part).replace(/\n/g, '<br>');
    const script = index % 2 ? chatScript(part) : 'default';
    prepareChatFont(script);
    return script === 'default' ? value : `<span data-chat-script="${script}">${value}</span>`;
  }).join('');
}

function updateChatDraftFont(input) {
  input.dataset.chatScript = chatScript(input.value);
  prepareChatFont(input.dataset.chatScript);
}

let chatReplyDraft = null;

function replyExcerpt(text) {
  return [...String(text ?? '').replace(/\s+/gu, ' ').trim()].slice(0, 140).join('');
}

function replyAuthor(message, me, other) {
  return message.senderId === me.id ? ui('你') : other.name;
}

function chatReplyQuote(message, me, other) {
  if (!message) return `<span class="chat-quote">${esc(ui('原始訊息未載入'))}</span>`;
  return `<button type="button" class="chat-quote" data-action="jump-chat-reply"
    data-id="${esc(message.id)}" aria-label="${esc(ui('跳到原始訊息'))}">
    <strong>${esc(replyAuthor(message, me, other))}</strong>
    <span dir="auto">${message.recalled ? esc(ui('訊息已收回')) : chatMessageText(replyExcerpt(message.text))}</span>
  </button>`;
}

function chatReplyPreview(form) {
  if (!form) return;
  const preview = form.querySelector('.chat-reply-preview');
  const me = currentUser();
  let draft = chatReplyDraft?.otherId === form.dataset.id ? chatReplyDraft : null;
  if (me && draft && Store.chatMessages(Store.pairId(me.id, form.dataset.id))
    ?.some(item => item.id === draft.message.id && item.recalled)) {
    draft = chatReplyDraft = null;
  }
  preview.hidden = !draft;
  preview.innerHTML = draft ? `<div aria-live="polite">
    <strong>${esc(ui('正在回覆 {name}', { name: draft.author }))}</strong>
    <p dir="auto">${chatMessageText(replyExcerpt(draft.message.text))}</p>
  </div><button type="button" class="icon-btn" data-action="cancel-chat-reply" aria-label="${esc(ui('取消回覆'))}">${ICONS.close}</button>` : '';
}

function chatMessagesHtml(me, o) {
  const pid = Store.pairId(me.id, o.id);
  const msgs = Store.chatMessages(pid);
  if (Store.chatError(pid)) return '<p class="empty" data-ui-text="無法讀取聊天紀錄，請重新整理後再試。">無法讀取聊天紀錄，請重新整理後再試。</p>';
  if (msgs === null) return '<p class="empty"><span class="spinner sm"></span></p>';
  if (!msgs.length) {
    return `<div class="chat-empty">${searchLabel('你和 {name} 已經配對成功！', { name: o.name })}<br>${searchLabel('打聲招呼，約個時間開始語言交換吧。')}</div>`;
  }
  const messagesById = new Map(msgs.map(message => [message.id, message]));
  let lastDay = '';
  return msgs.map(m => {
    const day = fmtChatDay(m.createdAt);
    const sep = day !== lastDay ? `<div class="chat-day"><span>${day}</span></div>` : '';
    lastDay = day;
    const mine = m.senderId === me.id;
    return `${sep}<div class="msg ${mine ? 'mine' : 'theirs'}" data-message-id="${esc(m.id)}" tabindex="-1">
      ${m.recalled
        ? `<div class="bubble chat-recalled">${esc(ui('訊息已收回'))}</div>`
        : `<div class="bubble" dir="auto">${m.replyTo ? chatReplyQuote(messagesById.get(m.replyTo), me, o) : ''}${chatMessageText(m.text)}</div>`}
      <div class="chat-message-meta"><time>${fmtClock(m.createdAt)}</time>
        ${m.recalled ? '' : `<button type="button" class="chat-reply-button" data-action="reply-chat" data-id="${esc(m.id)}"
          title="${esc(ui('回覆訊息'))}" aria-label="${esc(ui('回覆訊息'))}">${ICONS.reply}</button>
        ${mine ? `<button type="button" class="chat-reply-button" data-action="recall-chat" data-id="${esc(m.id)}"
          title="${esc(ui('收回訊息'))}" aria-label="${esc(ui('收回訊息'))}">${ICONS.recall}</button>` : ''}`}</div>
    </div>`;
  }).join('');
}

function viewChat(me, otherId) {
  const o = otherId && byId(otherId);
  const ok = o && partnersOf(me).some(p => p.id === o.id);
  let conv;
  if (otherId && !ok) {
    conv = '<div class="chat-placeholder"><span data-ui-text="只能和配對成功的語伴聊天。">只能和配對成功的語伴聊天。</span><br><a href="#/chat" data-ui-text="返回聊天列表">返回聊天列表</a></div>';
  } else if (!o) {
    conv = '<div class="chat-placeholder" data-ui-text="選擇一位語伴開始聊天">選擇一位語伴開始聊天</div>';
  } else {
    Store.openChat(Store.pairId(me.id, o.id));
    conv = `<header class="chat-head">
        <a class="link-btn chat-back" href="#/chat" aria-label="${esc(ui('返回聊天列表'))}">${ICONS.back}</a>
        ${profileAvatarLink(o)}<a class="grow" href="#/user/${o.id}"><strong>${esc(o.name)}</strong><small class="muted">${searchLabel('母語：{languages}', { languages: localizedLanguages(o.native) || ui('未填寫') })}</small></a>
        <a class="btn soft sm" href="#/schedule" data-ui-text="安排交流">安排交流</a>
        <button class="icon-btn" data-action="open-report" data-id="${o.id}" title="${esc(ui('檢舉'))}" aria-label="${esc(ui('檢舉'))}">${ICONS.report}</button>
      </header>
      <div class="chat-messages" id="chat-messages">${chatMessagesHtml(me, o)}</div>
      <form class="chat-form" data-form="chat" data-id="${o.id}">
        <div class="chat-reply-preview" hidden></div>
        <textarea name="text" dir="auto" rows="1" maxlength="1000" placeholder="${searchLabel('輸入訊息…')}" title="${searchLabel('Enter 送出，Shift+Enter 換行')}" aria-label="${searchLabel('訊息')}"></textarea>
        <button class="btn primary" type="submit" data-ui-text="送出">送出</button>
      </form>`;
  }
  return `<div class="chat-layout ${ok ? 'has-conv' : ''}">
    <aside class="card chat-list"><h2 data-ui-text="聊天">聊天</h2><div id="chat-list">${chatListHtml(me, ok ? o.id : null)}</div>
      <p class="hint" data-ui-text="聊天內容只有你和語伴看得到。請勿在聊天中分享密碼或金融資訊。">聊天內容只有你和語伴看得到。請勿在聊天中分享密碼或金融資訊。</p></aside>
    <section class="card chat-conv">${conv}</section>
  </div>`;
}

/** 聊天頁繪製後：捲到最新訊息、標記已讀 */
function afterChatRender(me, otherId, keepScroll = false) {
  if (!keepScroll) chatReplyPreview(document.querySelector('.chat-form'));
  const box = document.getElementById('chat-messages');
  if (box && !keepScroll) box.scrollTop = box.scrollHeight;
  const o = otherId && byId(otherId);
  if (!o || !partnersOf(me).some(p => p.id === o.id)) return;
  const info = chatInfo(me, o);
  if (info.unread && document.visibilityState === 'visible' && Store.chatMessages(info.pid)) {
    Store.markChatRead(info.pid).catch(() => {});
  }
}

/** 聊天頁的局部更新：不重繪輸入框，打字到一半也能看到新訊息 */
function refreshChatPartial() {
  const me = currentUser();
  const box = document.getElementById('chat-messages');
  const [name, param] = location.hash.replace(/^#\/?/, '').split('/');
  if (!me || name !== 'chat') return false;
  const nav = document.getElementById('side-nav');
  if (nav) nav.innerHTML = navHtml(me, nav.dataset.active);
  const tabbar = document.getElementById('tabbar');
  if (tabbar) tabbar.innerHTML = tabbarHtml(me, nav?.dataset.active);
  const list = document.getElementById('chat-list');
  const o = param && byId(param);
  if (list) list.innerHTML = chatListHtml(me, o ? o.id : null);
  if (box && o) {
    const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    box.innerHTML = chatMessagesHtml(me, o);
    chatReplyPreview(document.querySelector('.chat-form'));
    if (nearBottom) box.scrollTop = box.scrollHeight;
    afterChatRender(me, param, true);
  }
  return true;
}

/* ==========================================================
 * 頁面：我的語言檔案
 * ========================================================== */
function learnRow(item = { lang: '', level: 1 }) {
  return `<div class="learn-row">
    <select name="learn-lang" aria-label="${esc(ui('學習語言'))}">${langOptions(item.lang, '選擇語言')}</select>
    <select name="learn-level" aria-label="${esc(ui('目前程度'))}">${C.LEVELS.slice(1).map((n, i) => `<option value="${i + 1}" ${item.level === i + 1 ? 'selected' : ''}>${esc(ui(n))}</option>`).join('')}</select>
    <button type="button" class="icon-btn" data-action="remove-learn-row" aria-label="${esc(ui('移除'))}">${ICONS.close}</button>
  </div>`;
}

function viewProfile(me) {
  return pageHead(esc(ui('我的語言檔案')), esc(ui('這些資料會用於搜尋與媒合；可在「隱私與封鎖」設定哪些資訊公開。')),
    `<a class="btn ghost sm" href="#/user-preview">${esc(ui('預覽公開檔案'))}</a>`)
    + `<section class="card photo-card">
      ${avatar(me, 'lg')}
      <div class="grow">
        <h2 data-ui-text="頭貼">頭貼</h2>
        <p class="muted small" data-ui-text="建議使用清楚的正面照片或代表你的圖片，會自動裁成正方形。不當圖片可能被檢舉並由管理者移除。">建議使用清楚的正面照片或代表你的圖片，會自動裁成正方形。不當圖片可能被檢舉並由管理者移除。</p>
        <div class="photo-actions">
          <label class="btn soft sm">${ICONS.photo}${esc(ui('上傳照片'))}<input type="file" accept="image/*" data-action-change="photo-upload" hidden></label>
          ${Store.googlePhoto && me.photo !== Store.googlePhoto ? '<button type="button" class="btn ghost sm" data-action="photo-google" data-ui-text="使用 Google 頭貼">使用 Google 頭貼</button>' : ''}
          ${me.photo ? '<button type="button" class="btn ghost sm" data-action="photo-remove" data-ui-text="移除頭貼">移除頭貼</button>' : ''}
        </div>
      </div>
    </section>
    <form class="profile-form" data-form="profile" novalidate>
    <section class="card">
      <h2 data-ui-text="基本資料">基本資料</h2>
      <div class="form-grid">
        <label class="field"><span>${esc(ui('顯示名稱'))} *</span><input name="name" value="${esc(me.name)}" maxlength="30" required></label>
        <label class="field"><span data-ui-text="系所 / 年級">系所 / 年級</span><input name="department" value="${esc(me.department)}" maxlength="40" placeholder="${esc(ui('例如：資訊管理學系 碩一'))}"></label>
        <label class="field wide"><span data-ui-text="自我介紹">自我介紹</span><textarea name="bio" rows="3" maxlength="300" placeholder="${esc(ui('介紹你的興趣、學習動機與希望的交流方式'))}">${esc(me.bio)}</textarea></label>
        <label class="field wide"><span data-ui-text="聯絡方式（僅配對成功的語伴可見）">聯絡方式（僅配對成功的語伴可見）</span><input name="contact" value="${esc(me.contact)}" maxlength="60" placeholder="${esc(ui('例如：LINE ID、Instagram、Email'))}"></label>
      </div>
    </section>
    <section class="card">
      <h2 data-ui-text="語言背景">語言背景</h2>
      <div class="field"><span>${esc(ui('母語（可複選）'))} *</span>${checkChips('native', C.LANGS, me.native)}</div>
      <div class="field"><span>${esc(ui('想學習的語言與目前程度'))} *</span>
        <div id="learn-rows">${(me.learning.length ? me.learning : [undefined]).map(x => learnRow(x)).join('')}</div>
        <button type="button" class="btn ghost sm" data-action="add-learn-row">${ICONS.plus}${esc(ui('新增語言'))}</button>
        <p class="hint" data-ui-text="程度說明：入門＝會基本問候；初級＝簡單日常對話；中級＝可聊熟悉的話題；中高級＝可討論抽象議題；高級＝接近母語流利度。">程度說明：入門＝會基本問候；初級＝簡單日常對話；中級＝可聊熟悉的話題；中高級＝可討論抽象議題；高級＝接近母語流利度。</p>
      </div>
    </section>
    <section class="card">
      <h2 data-ui-text="學習目標與交流偏好">學習目標與交流偏好</h2>
      <div class="field"><span>${esc(ui('學習目標'))} *</span>${checkChips('goals', C.GOALS, me.goals)}</div>
      <div class="field"><span>${esc(ui('偏好的交流方式'))} *</span>${checkChips('modes', C.MODES, me.modes)}</div>
    </section>
    <section class="card">
      <div class="card-head"><h2 data-ui-text="每週可交流時段">每週可交流時段</h2><button type="button" class="link-btn" data-action="clear-slots" data-ui-text="清除全部">清除全部</button></div>
      <p class="hint" data-ui-text="點選格子切換，也可以按住滑鼠拖曳一次選取多個小時。系統會比對雙方時段，找出共同空檔。">點選格子切換，也可以按住滑鼠拖曳一次選取多個小時。系統會比對雙方時段，找出共同空檔。</p>
      ${availEditor(me.availability)}
    </section>
    <div class="sticky-save"><button class="btn primary" type="submit" data-ui-text="儲存語言檔案">儲存語言檔案</button></div>
  </form>`;
}

/** 以他人視角預覽自己的公開檔案 */
function viewPreview(me) {
  const p = me.privacy;
  return `<a class="back" href="#/profile">${ICONS.back}${esc(ui('返回編輯'))}</a>`
    + `<div class="notice info"><div>${esc(ui('以下是尚未與你配對的使用者所看到的內容。'))}</div></div>`
    + `<section class="card profile-hero">${avatar(me, 'lg')}<div class="grow"><h1>${esc(me.name)}</h1>
      <p class="muted">${p.showDepartment ? esc(me.department) || esc(ui('未填寫')) : esc(ui('系所未公開'))}</p>
      ${p.searchable ? '' : '<p class="status st-bad" data-ui-text="你目前設定為不出現在搜尋結果中">你目前設定為不出現在搜尋結果中</p>'}</div></section>
    <div class="grid-2">
      <section class="card"><h2 data-ui-text="語言背景">語言背景</h2><dl class="cand-info">
        <dt data-ui-text="母語">母語</dt><dd>${chips(me.native, 'chip-native')}</dd><dt data-ui-text="學習中">學習中</dt><dd>${learnChips(me)}</dd>
        <dt data-ui-text="學習目標" data-ui-text="學習目標">學習目標</dt><dd>${chips(me.goals)}</dd><dt data-ui-text="交流方式">交流方式</dt><dd>${chips(me.modes)}</dd></dl>
        <h2 data-ui-text="自我介紹">自我介紹</h2><p class="bio">${p.showBio ? esc(me.bio) || '<span class="muted" data-ui-text="尚未填寫">尚未填寫</span>' : '<span class="muted" data-ui-text="未公開">未公開</span>'}</p></section>
      <section class="card"><h2 data-ui-text="聯絡方式" data-ui-text="聯絡方式">聯絡方式</h2><p class="muted" data-ui-text="雙方配對成功後才會顯示聯絡方式。">雙方配對成功後才會顯示聯絡方式。</p>
        <h2 data-ui-text="可交流時段" data-ui-text="可交流時段">可交流時段</h2>${p.showAvailability ? availTable(k => `<span class="cell ${me.availability.includes(k) ? 'theirs' : ''}"></span>`) : '<p class="muted" data-ui-text="未公開">未公開</p>'}</section>
    </div>`;
}

/* ==========================================================
 * 頁面：設定
 * ========================================================== */
const THEME_GROUPS = [
  ['暖色', [
    ['sakura', 'Sakura Pink'],
    ['peach', 'Peach'],
    ['berry', 'Berry Purple'],
    ['ruby', 'Ruby Red'],
    ['lemon', 'Lemon Yellow'],
    ['hotpink', 'Hot Pink'],
    ['rosewood', 'Dusty Rose'],
    ['fig', 'Fig / Linen'],
    ['cinnamon', 'Cinnamon'],
    ['honey', 'Honey Amber'],
    ['cherry', 'Cherry / Rose'],
    ['marigold', 'Marigold / Caramel'],
    ['terracotta', 'Terracotta / Peach'],
    ['cranberry-gold', 'Cranberry / Gold'],
    ['raspberry-cream', 'Raspberry / Cream'],
    ['watermelon-peach', 'Watermelon / Peach'],
    ['papaya-pink', 'Papaya / Pink'],
    ['vermilion-sand', 'Vermilion / Sand'],
    ['rose-vanilla', 'Rose / Vanilla'],
    ['saffron-mahogany', 'Saffron / Mahogany'],
  ]],
  ['冷色', [
    ['classic', 'Classic Blue'],
    ['sky', 'Sky Blue'],
    ['mint', 'Mint'],
    ['lavender', 'Lavender'],
    ['forest', 'Forest Green'],
    ['lime', 'Lime Green'],
    ['aqua', 'Aqua'],
    ['slate', 'Slate / Lilac'],
    ['matcha', 'Matcha'],
    ['glacier', 'Glacier Teal'],
    ['peacock', 'Peacock / Jade'],
    ['iris', 'Iris / Glacier'],
    ['pistachio', 'Pistachio / Seafoam'],
    ['petrol-orchid', 'Petrol Blue / Orchid'],
    ['emerald-aquamarine', 'Emerald / Aquamarine'],
    ['royal-blue-silver', 'Royal Blue / Silver'],
    ['lilac-ice', 'Lilac / Ice Blue'],
    ['mint-lavender', 'Mint / Lavender'],
    ['indigo-silver', 'Indigo / Silver'],
    ['teal-chartreuse', 'Teal / Chartreuse'],
  ]],
  ['撞色', [
    ['stage', 'Pink / Aqua'],
    ['coral', 'Coral / Blue'],
    ['indigo', 'Indigo / Apricot'],
    ['moss', 'Moss / Cream'],
    ['plum', 'Plum / Sage'],
    ['apricot', 'Apricot / Lilac'],
    ['marine', 'Marine / Sand'],
    ['jade', 'Jade / Blush'],
    ['twilight', 'Periwinkle / Peach'],
    ['olive', 'Olive / Lavender'],
    ['violet-cherry', 'Royal Violet / Cherry'],
    ['cobalt-butter', 'Cobalt / Butter'],
    ['tangerine-sky', 'Tangerine / Sky'],
    ['magenta-lime', 'Magenta / Lime'],
    ['ultramarine-orange', 'Ultramarine / Orange'],
    ['grape-acid-yellow', 'Grape / Acid Yellow'],
    ['fuchsia-cyan', 'Fuchsia / Cyan'],
    ['burgundy-celadon', 'Burgundy / Celadon'],
    ['crimson-lilac', 'Crimson / Lilac'],
    ['coral-violet', 'Coral / Violet'],
  ]],
  ['中性色', [
    ['mono', 'Black / White'],
    ['silver', 'Silver Gray'],
    ['onyx', 'Black / Lilac'],
    ['pearl', 'Pearl'],
    ['cocoa', 'Cocoa'],
    ['oat', 'Oat'],
    ['stone', 'Stone'],
    ['graphite', 'Graphite'],
    ['taupe', 'Taupe'],
    ['porcelain', 'Porcelain'],
    ['ink-rose', 'Ink / Dusty Rose'],
    ['latte-plum', 'Latte / Plum'],
    ['oyster-teal', 'Oyster / Teal'],
    ['black-garnet', 'Black / Garnet'],
    ['charcoal-amethyst', 'Charcoal / Amethyst'],
    ['ink-emerald', 'Ink / Emerald'],
    ['bone-burgundy', 'Ivory / Burgundy'],
    ['ash-violet', 'Ash / Violet'],
    ['pearl-rose', 'Pearl / Rose'],
    ['espresso-mauve', 'Espresso / Mauve'],
  ]],
];
THEME_GROUPS.forEach(([, themes], index) => {
  themes.push(...EDITORIAL_THEME_GROUPS[index].map(([id, name]) => [id, name]));
});
const THEMES = THEME_GROUPS.flatMap(([, themes]) => themes);
const THEME_KEY = 'nc2meetu.theme';
const APPEARANCE_DEFAULT_KEY = 'nc2meetu.appearanceDefault';

function applyTheme(value) {
  const theme = THEMES.find(([id]) => id === value)?.[0] ?? 'classic';
  document.documentElement.dataset.theme = theme;
  return theme;
}

try { applyTheme(localStorage.getItem(THEME_KEY)); } catch { applyTheme('classic'); }


const UI_SIZES = [
  ['small', '小', 90], ['compact', '94%', 94], ['small-plus', '97%', 97], ['default', '標準', 100],
  ['comfortable', '106%', 106], ['large', '大', 113], ['larger', '119%', 119],
  ['extra-large', '特大', 125], ['expanded', '131%', 131], ['maximum', '138%', 138], ['largest', '最大', 150],
];
const UI_SIZE_KEY = 'nc2meetu.uiSize';
function applyUiSize(value) {
  const [id, , percentage] = UI_SIZES.find(([id]) => id === value) ?? UI_SIZES[3];
  document.documentElement.dataset.uiSize = id;
  document.documentElement.style.setProperty('--reading-scale', percentage + '%');
  return id;
}
applyUiSize(readFontPreference(UI_SIZE_KEY, 'default'));

let managedFontLocale;
let fontPanelOpen = false;
let sizePanelOpen = false;
let themeCategory;
let themeSearch = '';
let themeFavoritesOnly = false;
const THEME_FAVORITES_KEY = 'nc2meetu.themeFavorites';
const fontSelectionRequests = new Map();

function settingsStatus(message) {
  const status = document.getElementById('appearance-status');
  if (status) status.textContent = ui(message);
}

function storeAppearance(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    settingsStatus('無法儲存在此瀏覽器');
    return false;
  }
}

function personalAppearance() {
  const preset = readFontSettings(APPEARANCE_DEFAULT_KEY);
  if (!THEMES.some(([id]) => id === preset.theme) || !UI_SIZES.some(([id]) => id === preset.size)) return null;
  return preset;
}

function applyAppearancePreset({ theme, size, fonts }, action, message) {
  fontSelectionRequests.clear();
  const previous = new Map(fontPreferences);
  fontPreferences.clear();
  for (const [locale, config] of Object.entries(FONT_LANGUAGES)) {
    const font = fonts?.[locale];
    if (font !== config.fonts[0] && config.fonts.includes(font)) fontPreferences.set(locale, font);
    if (fontPreferences.get(locale) !== previous.get(locale)) resetLanguageFont(locale);
  }
  const themeSaved = storeAppearance(THEME_KEY, applyTheme(theme));
  const sizeSaved = storeAppearance(UI_SIZE_KEY, applyUiSize(size));
  const fontsSaved = saveFontPreferences();
  themeCategory = undefined;
  refresh();
  settingsStatus(themeSaved && sizeSaved && fontsSaved ? message : '無法儲存在此瀏覽器');
  document.querySelector(`[data-action="${action}"]`)?.focus({ preventScroll: true });
}

function fontPickerCards(locale) {
  const config = FONT_LANGUAGES[locale];
  const selected = fontPreferences.get(locale) ?? config.fonts[0];
  return config.fonts.map(id => {
    const font = FONT_REGISTRY.get(id);
    return `<label class="font-card" data-font-card="${id}">
      <input type="radio" name="reading-font" value="${id}" ${id === selected ? 'checked' : ''}>
      <span class="font-card-name">${esc(fontDisplayName(font))}</span>
      <span class="font-sample" lang="${locale}" hidden>${esc(config.sample)}</span>
      <span class="font-card-status">${esc(ui('資料載入中…'))}</span>
    </label>`;
  }).join('');
}

function loadFontPicker(panel) {
  if (!panel?.open) return;
  const locale = panel.querySelector('[name="font-language"]').value;
  for (const card of panel.querySelectorAll('[data-font-card]')) {
    if (card.dataset.loading) continue;
    card.dataset.loading = 'true';
    const font = FONT_REGISTRY.get(card.dataset.fontCard);
    const sample = card.querySelector('.font-sample');
    const status = card.querySelector('.font-card-status');
    loadReadingFont(font, locale).then(() => {
      if (!card.isConnected) return;
      sample.style.fontFamily = fontStack(font, locale);
      sample.hidden = false;
      status.hidden = true;
    }).catch(() => {
      if (!card.isConnected) return;
      status.textContent = ui('字體未能載入');
    });
  }
}

function fontPicker() {
  const locale = managedFontLocale ?? uiLocale;
  return `<details id="reading-fonts" class="settings-fonts" ${fontPanelOpen ? 'open' : ''}>
    <summary>${esc(ui('依語言設定字體'))}</summary>
    <label class="field"><span>${esc(ui('選擇語言'))}</span><select name="font-language">
      ${LOCALES.map(([id, label]) => `<option value="${id}" lang="${id}" ${id === locale ? 'selected' : ''}>${esc(label)}</option>`).join('')}
    </select></label>
    <fieldset class="settings-font-grid" aria-label="${esc(ui('依語言設定字體'))}">
      <div id="reading-font-options">${fontPickerCards(locale)}</div>
    </fieldset>
  </details>`;
}

function updateFontPicker(locale) {
  const options = document.getElementById('reading-font-options');
  if (options) {
    options.innerHTML = fontPickerCards(locale);
    loadFontPicker(options.closest('details'));
  }
}

function sizeControl() {
  const index = UI_SIZES.findIndex(([id]) => id === document.documentElement.dataset.uiSize);
  const percent = uiPercent(UI_SIZES[index][2]);
  return `<details id="reading-size" class="settings-size" ${sizePanelOpen ? 'open' : ''}>
    <summary><span class="size-heading"><span id="settings-text-label">${esc(ui('介面文字大小'))}</span>
      <span id="settings-text-percent">${esc(percent)}</span></span></summary>
    <div class="size-slider">
      <span class="size-example" aria-hidden="true">A</span>
      <div class="size-track">
        <div class="size-ticks" aria-hidden="true">${UI_SIZES.map(([id]) => `<i class="${id === 'default' ? 'size-tick-default' : ''}"></i>`).join('')}</div>
        <input id="settings-text-size" type="range" min="0" max="${UI_SIZES.length - 1}" step="1" value="${index}" aria-labelledby="settings-text-label" aria-valuetext="${esc(percent)}">
      </div>
      <span class="size-example size-example-large" aria-hidden="true">A</span>
    </div>
  </details>`;
}


// Hue order follows the visible palette, with each family arranged light to deep.
const THEME_DISPLAY_ORDER = new Map([
  'ruby', 'terracotta', 'cranberry-gold', 'watermelon-peach', 'crimson-lilac', 'vermilion-sand', 'burgundy-celadon', // red
  'peach', 'apricot', 'papaya-pink', 'coral', 'cinnamon', 'tangerine-sky', // orange
  'lemon', 'honey', 'marigold', 'saffron-mahogany', // yellow
  'lime', 'pistachio', 'mint-lavender', 'mint', 'forest', 'matcha', 'jade', 'olive', 'moss', 'emerald-aquamarine', // green
  'aqua', 'marine', 'peacock', 'teal-chartreuse', 'glacier', 'petrol-orchid', // cyan
  'sky', 'classic', 'twilight', 'slate', 'indigo', 'indigo-silver', 'royal-blue-silver', 'cobalt-butter', 'ultramarine-orange', // blue
  'lilac-ice', 'lavender', 'plum', 'berry', 'coral-violet', 'iris', 'grape-acid-yellow', 'violet-cherry', // violet
  'rosewood', 'sakura', 'rose-vanilla', 'fig', 'stage', 'raspberry-cream', 'magenta-lime', 'hotpink', 'fuchsia-cyan', 'cherry', // pink
  'porcelain', 'pearl', 'pearl-rose', 'oat', 'oyster-teal', 'silver', 'stone', 'taupe', 'cocoa', 'latte-plum', 'bone-burgundy', 'ash-violet', 'espresso-mauve', 'mono', 'ink-emerald', 'graphite', 'ink-rose', 'charcoal-amethyst', 'onyx', 'black-garnet', // neutral
].map((id, index) => [id, index]));

function galleryThemeName(name) {
  return uiLocale === 'zh-Hant-TW' ? EDITORIAL_THEME_NAMES.get(name) ?? uiThemeName(name) : uiThemeName(name);
}

function favoriteThemes() {
  const stored = readFontSettings(THEME_FAVORITES_KEY);
  return new Set(Array.isArray(stored) ? stored.filter(id => THEME_HUES.has(id)) : []);
}

function themeSearchMatcher(query) {
  const normalize = value => value.normalize('NFKD').replace(/\p{Mark}/gu, '').toLocaleLowerCase(uiLocale);
  const colorAliases = Object.entries(THEME_COLOR_TERMS).map(([hue, aliases]) =>
    [hue, normalize(aliases).split(' ').map(alias => alias.replaceAll('-', ' '))]);
  const normalized = normalize(query);
  const huesFor = term => colorAliases.filter(([, aliases]) => aliases.includes(term)).map(([hue]) => hue);
  const fullColor = huesFor(normalized);
  const terms = fullColor.length ? [normalized] : normalized.split(/\s+/);
  const rules = terms.map(term => [term, huesFor(term)]);
  return (id, name) => {
    const hues = THEME_HUES.get(id);
    const labels = [name, galleryThemeName(name), EDITORIAL_THEME_NAMES.get(name), THEME_NAMES.get(name)?.[0]];
    const index = normalize(labels.filter(Boolean).join(' '));
    return rules.every(([term, colors]) => colors.length
      ? colors.some(hue => hues.includes(hue))
      : index.includes(term));
  };
}

function themeResults(themes) {
  const selected = document.documentElement.dataset.theme;
  const query = themeSearch.trim();
  const favorites = favoriteThemes();
  const candidates = query || themeFavoritesOnly ? THEMES : themes;
  const matches = query ? themeSearchMatcher(query) : null;
  const choices = candidates.filter(([id, title]) =>
    (!themeFavoritesOnly || favorites.has(id)) && (!matches || matches(id, title)));
  const order = id => THEME_DISPLAY_ORDER.get(id) ?? THEMES.length;
  choices.sort(([a], [b]) => order(a) - order(b));
  return `<p class="hint theme-results-count" role="status">${searchLabel('顯示 {shown}／{total} 組色系', { shown: choices.length, total: THEMES.length })}</p>
    ${choices.length ? `<div class="settings-theme-grid">${choices.map(([id, label]) => {
      const name = galleryThemeName(label);
      return `<article class="settings-theme-card settings-theme-entry ${THEME_HUES.get(id).map(hue => 'theme-hue-' + hue).join(' ')}">
        <label class="settings-theme-mini" data-theme="${id}" for="appearance-theme-${id}" aria-hidden="true">
          <span class="settings-theme-sidebar"><i></i><i></i><i></i></span>
          <span class="settings-theme-content"><i></i><i></i><i></i></span>
        </label>
        <label class="theme-caption">
          <span>${esc(name)}</span>
          <input id="appearance-theme-${id}" type="radio" name="appearance-theme" value="${id}" ${selected === id ? 'checked' : ''}>
        </label>
        <button type="button" class="btn ghost sm theme-favorite" data-action="favorite-theme" data-value="${id}"
          aria-pressed="${favorites.has(id)}" aria-label="${searchLabel('收藏主題：{name}', { name })}">${ICONS.favorite}</button>
      </article>`;
    }).join('')}</div>`
      : `<p class="hint">${searchLabel(themeFavoritesOnly && !query ? '尚未收藏任何主題。' : '目前沒有符合的色系。')}</p>`}`;
}

function activeThemeGroup() {
  return THEME_GROUPS.find(([group]) => group === themeCategory)
    ?? THEME_GROUPS.find(([, entries]) => entries.some(([id]) => id === document.documentElement.dataset.theme))
    ?? THEME_GROUPS[0];
}

function themeCards() {
  const [activeGroup, themes] = activeThemeGroup();
  const selected = document.documentElement.dataset.theme;
  const name = galleryThemeName(THEMES.find(([id]) => id === selected)[1]);
  const browsingGroup = !themeSearch.trim() && !themeFavoritesOnly;
  return `<legend>${searchLabel('色系')}</legend>
    <p class="hint" id="theme-current">${searchLabel('目前主題：{name}', { name })}</p>
    <div class="settings-theme-categories" aria-label="${searchLabel('色系')}">
      ${THEME_GROUPS.map(([value, entries]) =>
        `<button type="button" class="btn sm" data-action="theme-category" data-value="${esc(value)}" aria-pressed="${browsingGroup && value === activeGroup}">${searchLabel(value)} <span class="theme-category-count">${entries.length}</span></button>`).join('')}
    </div>
    <div class="theme-toolbar">
      <label class="field"><span>${searchLabel('搜尋主題或顏色')}</span>
        <input type="search" id="theme-search" value="${esc(themeSearch)}"></label>
      <button type="button" class="btn sm" data-action="toggle-theme-favorites" aria-pressed="${themeFavoritesOnly}">${ICONS.favorite} ${searchLabel('收藏')}</button>
    </div>
    <div id="theme-results">${themeResults(themes)}</div>`;
}

function refreshThemeCards(focusSelector) {
  const panel = document.querySelector('.settings-theme-picker');
  if (!panel) return;
  panel.innerHTML = themeCards();
  if (focusSelector) panel.querySelector(focusSelector)?.focus({ preventScroll: true });
}

function appearanceSettings() {
  return `<div class="settings-appearance">
    <section class="card">
      <header class="settings-card-head"><h2>${esc(ui('外觀與閱讀'))}</h2></header>
      ${sizeControl()}
      ${fontPicker()}
      <div class="settings-actions">
        <button type="button" class="btn soft sm" data-action="save-appearance-default">${esc(ui('設為我的預設'))}</button>
        <button type="button" class="btn ghost sm" data-action="apply-appearance-default" ${personalAppearance() ? '' : 'disabled'}>${esc(ui('套用我的預設'))}</button>
        <button type="button" class="btn ghost sm" data-action="reset-appearance">${esc(ui('恢復系統預設'))}</button>
      </div>
      <p id="appearance-status" class="hint" role="status"></p>
    </section>
    <section class="card"><fieldset class="settings-theme-picker">${themeCards()}</fieldset></section>
  </div>`;
}

function languageSettings() {
  return `<section class="card">
    <h2>${esc(ui('介面語言'))}</h2>
    <label class="field"><span>${esc(ui('選擇語言'))}</span><select name="ui-locale">
      ${LOCALES.map(([id, label]) => `<option value="${id}" lang="${id}" ${id === uiLocale ? 'selected' : ''}>${esc(label)}</option>`).join('')}
    </select></label>
  </section>`;
}

function viewSettings(me, requested) {
  const pages = [['appearance', '外觀與閱讀', appearanceSettings], ['language', '語言', languageSettings]];
  if (me.role !== 'admin') pages.push(['privacy', '隱私與安全', () => privacySettings(me)], ['account', '帳號', accountSettings]);
  const selected = pages.find(([id]) => id === requested) ?? pages[0];
  const icons = { appearance: ICONS.spark, language: ICONS.exchange, privacy: ICONS.shield, account: ICONS.contact };
  return `<div class="settings-page">${pageHead(esc(ui('設定')))}
    <nav class="settings-nav" aria-label="${esc(ui('設定'))}">${pages.map(([id, label]) =>
      `<a href="#/settings/${id}" ${id === selected[0] ? 'aria-current="page"' : ''}>${icons[id]}<span>${esc(ui(label))}</span></a>`).join('')}</nav>
    ${selected[2]()}
  </div>`;
}

function privacySettings(me) {
  const p = me.privacy;
  const toggle = (name, label, desc) => `<label class="toggle"><input type="checkbox" name="${name}" ${p[name] ? 'checked' : ''}>
    <span class="switch"></span><span><b>${esc(ui(label))}</b>${desc ? `<small>${esc(ui(desc))}</small>` : ''}</span></label>`;
  const blocked = me.blocked.map(byId).filter(Boolean);
  return `<div class="grid-2">
    <section class="card">
      <h2 data-ui-text="個人資料隱私設定">個人資料隱私設定</h2>
      <form data-form="privacy">
        ${toggle('searchable', '出現在搜尋結果中', '關閉後其他人無法搜尋到你，但既有語伴不受影響。')}
        ${toggle('showDepartment', '公開系所 / 年級', '關閉後只有你自己看得到。')}
        ${toggle('showBio', '公開自我介紹', '')}
        ${toggle('showAvailability', '公開可交流時段', '關閉後僅配對成功的語伴能看到你的時段。')}
        <p class="hint" data-ui-text="聯絡方式永遠只對配對成功的語伴顯示，不會公開給其他會員。">聯絡方式永遠只對配對成功的語伴顯示，不會公開給其他會員。</p>
        <button class="btn primary" type="submit" data-ui-text="儲存設定">儲存設定</button>
      </form>
    </section>
    <section class="card">
      <h2 data-ui-text="封鎖名單">封鎖名單</h2>
      <p class="hint" data-ui-text="被封鎖的使用者將無法搜尋到你、查看你的資料或送出邀請；雙方未完成的邀請會自動取消。">被封鎖的使用者將無法搜尋到你、查看你的資料或送出邀請；雙方未完成的邀請會自動取消。</p>
      ${blocked.length ? `<ul class="list">${blocked.map(u => `<li class="list-item">${avatar(u, 'sm')}<div class="grow"><strong>${esc(u.name)}</strong></div>
        <button class="btn ghost sm" data-action="unblock" data-id="${u.id}" data-ui-text="解除封鎖">解除封鎖</button></li>`).join('')}</ul>` : '<p class="empty" data-ui-text="目前沒有封鎖任何人。">目前沒有封鎖任何人。</p>'}
    </section>
  </div>`;
}

function accountSettings() {
  return `<section class="card">
      <h2 data-ui-text="變更密碼">變更密碼</h2>
      ${Store.isGoogleUser ? '<p class="hint" data-ui-text="你使用政大 Google 帳號登入，密碼由學校 Google 帳號管理，不需要在這裡設定。">你使用政大 Google 帳號登入，密碼由學校 Google 帳號管理，不需要在這裡設定。</p>' : `      <form data-form="password" novalidate>
        <label class="field"><span data-ui-text="目前密碼">目前密碼</span><input type="password" name="current" autocomplete="current-password"></label>
        <label class="field"><span data-ui-text="新密碼（至少 6 碼）">新密碼（至少 6 碼）</span><input type="password" name="next" autocomplete="new-password"></label>
        <label class="field"><span data-ui-text="確認新密碼">確認新密碼</span><input type="password" name="next2" autocomplete="new-password"></label>
        <button class="btn ghost" type="submit" data-ui-text="更新密碼">更新密碼</button>
      </form>`}
  </section>`;
}

/* ==========================================================
 * 頁面：平台管理者
 * ========================================================== */
function viewAdmin(me, tab = 'reports') {
  const users = db().users.filter(u => u.role === 'user');
  const reports = db().reports;
  const open = reports.filter(r => r.status === 'open');
  const stats = `<div class="stats">
    <div class="stat"><span class="stat-num">${users.length}</span><span>使用者總數</span></div>
    <div class="stat"><span class="stat-num">${open.length}</span><span>待處理檢舉</span></div>
    <div class="stat"><span class="stat-num">${users.filter(u => u.status === 'suspended').length}</span><span>停權帳號</span></div>
    <div class="stat"><span class="stat-num">${db().invitations.filter(i => i.status === 'accepted').length}</span><span>成功配對數</span></div>
  </div>`;

  if (tab === 'accounts') {
    return pageHead(esc(ui('帳號管理')), '查看使用者狀態與被檢舉次數，停權或恢復違規帳號') + stats
      + `<section class="card table-card"><table class="table">
        <thead><tr><th>使用者</th><th>信箱</th><th>母語 / 學習</th><th>被檢舉</th><th>狀態</th><th></th></tr></thead>
        <tbody>${users.map(u => {
          const n = reports.filter(r => r.targetId === u.id && r.status !== 'dismissed').length;
          return `<tr><td><div class="cell-user">${avatar(u, 'sm')}${esc(u.name)}</div></td><td>${esc(u.email)}</td>
            <td>${esc(u.native.join('、'))} ${ICONS.forward} ${esc(u.learning.map(x => x.lang).join('、'))}</td>
            <td>${n ? `<span class="status st-bad">${n} 次</span>` : '0'}</td><td>${statusChip(u.status)}</td>
            <td class="nowrap">${u.photo ? `<button class="btn ghost sm" data-action="admin-remove-photo" data-id="${u.id}">移除頭貼</button> ` : ''}<button class="btn ${u.status === 'active' ? 'danger' : 'ghost'} sm" data-action="acct-toggle" data-id="${u.id}">${u.status === 'active' ? '停權' : '恢復'}</button></td></tr>`;
        }).join('')}</tbody></table></section>`;
  }

  const filter = tab === 'reports-all' ? reports : open;
  const sorted = [...filter].sort((a, b) => b.createdAt - a.createdAt);
  return pageHead(esc(ui('檢舉處理')), '查看使用者檢舉紀錄，判斷並處理違規行為') + stats
    + `<div class="tabs"><a href="#/admin" class="${tab !== 'reports-all' ? 'active' : ''}">待處理（${open.length}）</a>
      <a href="#/admin/reports-all" class="${tab === 'reports-all' ? 'active' : ''}">全部紀錄（${reports.length}）</a></div>`
    + (sorted.length ? `<ul class="inv-list">${sorted.map(r => {
      const reporter = byId(r.reporterId);
      const target = byId(r.targetId);
      const prior = reports.filter(x => x.targetId === r.targetId && x.id !== r.id && x.status !== 'dismissed').length;
      return `<li class="card inv">
        <div class="inv-head">${avatar(target, 'sm')}<div class="grow"><strong>被檢舉：${esc(target.name)}</strong> ${statusChip(target.status)}
          <small class="muted">檢舉人：${esc(reporter?.name || '已刪除')}・${fmtTime(r.createdAt)}${prior ? `・此帳號另有 ${prior} 筆檢舉` : ''}</small></div>${statusChip(r.status)}</div>
        <p><span class="chip chip-bad">${esc(r.reason)}</span></p>
        <p class="inv-msg">${esc(r.detail) || '<span class="muted">（未填寫說明）</span>'}</p>
        <details class="target-detail"><summary>查看被檢舉者的公開資料</summary>
          <p><b>系所：</b>${esc(target.department)}</p><p><b>自我介紹：</b>${esc(target.bio)}</p></details>
        ${r.status === 'open' ? `<div class="inv-actions">
          <button class="btn ghost sm" data-action="rp-handle" data-act="dismiss" data-id="${r.id}">駁回</button>
          <button class="btn soft sm" data-action="rp-handle" data-act="warn" data-id="${r.id}">發出警告</button>
          <button class="btn danger sm" data-action="rp-handle" data-act="suspend" data-id="${r.id}">停權帳號</button></div>`
          : `<p class="muted small">處理結果：${esc(r.action)}・${fmtTime(r.handledAt)}</p>`}
      </li>`;
    }).join('')}</ul>` : '<div class="card empty">目前沒有待處理的檢舉。</div>');
}

/* ==========================================================
 * 路由
 * ========================================================== */
let lastPhase = null;
let rememberedUid = null;
function router() {
  document.querySelector('.proposal-wheel-dialog')?.remove();
  closeModal(false);
  userEditing = false;
  needsRender = false;
  lastPhase = Store.phase;
  const [name = '', param] = location.hash.replace(/^#\/?/, '').split('/');
  const phase = Store.phase;

  if (name === 'search' && (phase === 'loading' || phase === 'error')) {
    appEl.innerHTML = viewSearchStatus(phase === 'error');
    return;
  }
  if (phase === 'loading') { appEl.innerHTML = viewLoading(); return; }
  if (phase === 'error') {
    appEl.innerHTML = `<div class="loading-screen" role="alert"><p>無法載入資料：${esc(Store.error)}</p>
      <p class="muted small">如果是剛建立的系統，請確認 Firebase 的 Firestore 安全規則已發布最新版本。</p>
      <p><button class="btn primary sm" data-action="reload" data-ui-text="重新整理">重新整理</button> <button class="btn ghost sm" data-action="logout" data-ui-text="登出">登出</button></p></div>`;
    return;
  }
  if (phase === 'unverified') { appEl.innerHTML = viewVerify(); return; }
  const me = currentUser();
  if (!me) {
    if (phase === 'ready') { appEl.innerHTML = viewLoading(); return; } // 停權登出中
    const authViews = { register: viewRegister, forgot: viewForgot };
    appEl.innerHTML = (authViews[name] || viewLogin)();
    if (!authViews[name] && name !== 'login') location.replace('#/login');
    return;
  }
  if (rememberedUid !== me.id) {
    rememberedUid = me.id;
    SavedAccounts.add({ email: me.email, name: me.name, google: Store.isGoogleUser });
  }
  if (name === 'login' || name === 'register' || name === 'forgot' || name === '') {
    location.replace(me.role === 'admin' ? '#/admin' : '#/home');
    return;
  }

  if (me.role === 'admin') {
    if (name === 'settings') {
      appEl.innerHTML = shell(me, 'settings', viewSettings(me, param));
      loadFontPicker(document.getElementById('reading-fonts'));
      return;
    }
    if (name !== 'admin') { location.replace('#/admin'); return; }
    const active = param === 'accounts' ? 'admin/accounts' : 'admin';
    appEl.innerHTML = shell(me, active, viewAdmin(me, param));
  } else {
    // 首次登入：媒合必要的資料填完之前，只能使用設定精靈
    if (needsOnboarding(me)) {
      if (name !== 'onboarding') { location.replace('#/onboarding'); return; }
      Store.closeChat();
      appEl.innerHTML = viewOnboarding(me, param);
      return;
    }
    if (name === 'onboarding') { location.replace('#/home'); return; }
    const views = {
      home: () => viewHome(me),
      search: () => viewSearch(me),
      user: () => viewUser(me, param),
      'user-preview': () => viewPreview(me),
      invitations: () => viewInvitations(me, param),
      schedule: () => viewSchedule(me),
      chat: () => viewChat(me, param),
      session: () => viewSession(me, param),
      progress: () => viewProgress(me),
      profile: () => viewProfile(me),
      settings: () => viewSettings(me, param),
    };
    if (!views[name]) { location.replace('#/home'); return; }
    if (name !== 'chat') Store.closeChat();
    if (name !== 'session') Store.closeSession();
    if (name !== 'chat' || chatReplyDraft?.otherId !== param) chatReplyDraft = null;
    const active = { user: 'search', 'user-preview': 'profile', session: 'schedule' }[name] || name;
    if (name === 'search') rememberSearchDisclosure();
    appEl.innerHTML = shell(me, active, views[name]());
    if (name === 'chat') afterChatRender(me, param);
    if (name === 'settings') loadFontPicker(document.getElementById('reading-fonts'));
    maybeStartTour(me);
  }
}

/** 資料變更後重新渲染目前頁面（保留捲動位置） */
function refresh() {
  const y = window.scrollY;
  router();
  window.scrollTo(0, y);
}

/* ==========================================================
 * 表單處理
 * ========================================================== */
const forms = {
  chat(f, fd) {
    const text = String(fd.get('text') || '').trim();
    if (!text) return;
    const button = f.querySelector('button[type="submit"]');
    if (button.disabled) return;
    const ta = f.querySelector('textarea');
    const draft = chatReplyDraft?.otherId === f.dataset.id ? chatReplyDraft : null;
    chatReplyDraft = null;
    chatReplyPreview(f);
    ta.value = '';
    delete ta.dataset.chatScript;
    ta.style.height = '';
    button.disabled = true;
    run(() => Store.sendMessage(f.dataset.id, text, draft?.message.id)).then(ok => {
      if (!f.isConnected) return;
      button.disabled = false;
      if (!ok && !ta.value && !chatReplyDraft) {
        ta.value = text;
        updateChatDraftFont(ta);
        chatReplyDraft = draft;
        chatReplyPreview(f);
      }
    });
    ta.focus();
  },

  search(f) {
    const me = currentUser();
    if (!me) return;
    const previous = JSON.stringify(searchState);
    readSearchForm(f);
    if (previous !== JSON.stringify(searchState)) resetSearchPages();
    renderSearchResults(me);
    const heading = document.getElementById('search-results-title');
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: 'start' });
  },

  login(f, fd) {
    const email = String(fd.get('email') || '').trim().toLowerCase();
    const pw = String(fd.get('password') || '');
    if (!email || !pw) return showFormError(f, '請輸入信箱與密碼。');
    run(() => Store.login(email, pw), '', f);
  },

  forgot(f, fd) {
    const email = String(fd.get('email') || '').trim().toLowerCase();
    if (!C.EMAIL_RE.test(email)) return showFormError(f, `請輸入政大信箱（${C.EMAIL_DOMAIN}）。`);
    run(() => Store.resetPassword(email), '如果此信箱已註冊，重設密碼的連結已寄出，請到信箱查看。', f)
      .then(ok => { if (ok) location.hash = '#/login'; });
  },

  register(f, fd) {
    const name = String(fd.get('name') || '').trim();
    const email = String(fd.get('email') || '').trim().toLowerCase();
    const pw = String(fd.get('password') || '');
    if (!name) return showFormError(f, '請輸入顯示名稱。');
    if (!C.EMAIL_RE.test(email)) return showFormError(f, `請使用政大信箱（${C.EMAIL_DOMAIN}）註冊。`);
    if (pw.length < 6) return showFormError(f, '密碼至少需要 6 碼。');
    if (pw !== fd.get('password2')) return showFormError(f, '兩次輸入的密碼不一致。');
    if (!fd.has('agree')) return showFormError(f, '請勾選同意使用規範。');
    run(() => Store.register(name, email, pw), '註冊成功！驗證信已寄出，請到政大信箱完成驗證。', f)
      .then(ok => { if (ok) location.hash = '#/profile'; });
  },

  profile(f, fd) {
    const me = currentUser();
    const name = String(fd.get('name') || '').trim();
    const native = fd.getAll('native');
    const langs = fd.getAll('learn-lang');
    const levels = fd.getAll('learn-level').map(Number);
    const learning = langs.map((lang, i) => ({ lang, level: levels[i] })).filter(x => x.lang);
    const goals = fd.getAll('goals');
    const modes = fd.getAll('modes');

    if (!name) return showFormError(f, '請輸入顯示名稱。');
    if (!native.length) return showFormError(f, '請至少選擇一種母語。');
    if (!learning.length) return showFormError(f, '請至少新增一種想學習的語言。');
    if (new Set(learning.map(x => x.lang)).size !== learning.length) return showFormError(f, '學習語言不可重複。');
    const clash = learning.find(x => native.includes(x.lang));
    if (clash) return showFormError(f, ui('「{language}」已設為母語，不能同時設為學習語言。', { language: uiLanguage(clash.lang) }));
    if (!goals.length) return showFormError(f, '請至少選擇一個學習目標。');
    if (!modes.length) return showFormError(f, '請至少選擇一種交流方式。');

    run(() => Store.saveProfile({
      name, native, learning, goals, modes,
      department: String(fd.get('department') || '').trim(),
      bio: String(fd.get('bio') || '').trim(),
      contact: String(fd.get('contact') || '').trim(),
      availability: sortSlots(fd.getAll('availability')),
    }), '語言檔案已儲存', f).then(ok => { if (ok) { userEditing = false; refresh(); } });
  },

  privacy(f, fd) {
    run(() => Store.savePrivacy({
      searchable: fd.has('searchable'),
      showDepartment: fd.has('showDepartment'),
      showBio: fd.has('showBio'),
      showAvailability: fd.has('showAvailability'),
    }), '隱私設定已更新', f).then(ok => { if (ok) { userEditing = false; refresh(); } });
  },

  password(f, fd) {
    const current = String(fd.get('current') || '');
    const next = String(fd.get('next') || '');
    if (!current) return showFormError(f, '請輸入目前密碼。');
    if (next.length < 6) return showFormError(f, '新密碼至少需要 6 碼。');
    if (next !== fd.get('next2')) return showFormError(f, '兩次輸入的新密碼不一致。');
    run(() => Store.changePassword(current, next), '密碼已更新', f).then(ok => { if (ok) { userEditing = false; refresh(); } });
  },

  invite(f, fd) {
    const me = currentUser();
    const o = byId(f.dataset.to);
    const message = String(fd.get('message') || '').trim();
    if (!o || o.status !== 'active' || isBlockedEither(me, o)) return showFormError(f, '無法邀請此使用者。');
    if (relation(me, o).state !== 'none') return showFormError(f, '你們之間已有進行中的邀請或已是語伴。');
    if (message.length < 5) return showFormError(f, '請簡單介紹自己與交流意願（至少 5 個字）。');
    run(() => Store.sendInvite(o.id, message), `已向 ${o.name} 送出學伴邀請`, f).then(ok => { if (ok) closeModal(); });
  },

  reject(f, fd) {
    const inv = db().invitations.find(i => i.id === f.dataset.id);
    if (!inv || inv.status !== 'pending') return closeModal();
    run(() => Store.rejectInvite(inv.id, String(fd.get('reply') || '').trim()), '已婉拒邀請', f).then(ok => { if (ok) closeModal(); });
  },

  report(f, fd) {
    const me = currentUser();
    const o = byId(f.dataset.id);
    const reason = fd.get('reason');
    const detail = String(fd.get('detail') || '').trim();
    if (!reason) return showFormError(f, '請選擇檢舉原因。');
    if (reason === '其他' && !detail) return showFormError(f, '選擇「其他」時請說明原因。');
    const alsoBlock = fd.has('alsoBlock') && !me.blocked.includes(o.id);
    run(async () => {
      await Store.report(o.id, reason, detail);
      if (alsoBlock) await Store.block(o.id);
    }, '已送出檢舉，平台管理者將盡快處理。', f).then(ok => {
      if (!ok) return;
      closeModal();
      if (alsoBlock) location.hash = '#/search';
    });
  },

  propose(f, fd) {
    const me = currentUser();
    const o = byId(f.dataset.partner);
    if (f.querySelector('button[type="submit"]').disabled) return;
    if (!me || !o || !isPartner(me, o)) return showFormError(f, '只能與已配對的語伴安排交流。');
    const proposal = validateProposalTime(f, me, o);
    if (!proposal) {
      f.querySelector('[name="startTime"]').focus();
      return;
    }
    const mode = String(fd.get('mode'));
    const rawLink = String(fd.get('link') || '').trim();
    const link = isOnlineMode(mode) ? safeUrl(rawLink) : '';
    if (isOnlineMode(mode) && rawLink && !link) return showFormError(f, '會議連結格式不正確，請貼上完整網址（https:// 開頭）。');
    const place = isOnlineMode(mode) ? '' : String(fd.get('place') || '').trim();
    run(() => Store.proposeMeeting(o.id, { ...proposal, mode, link, place, note: String(fd.get('note') || '').trim() }),
      `已向 ${o.name} 提出交流時間，等待對方確認`, f);
  },

  async 'meeting-response'(f) {
    if (f.querySelector('button[type="submit"]').disabled) return;
    const me = currentUser();
    const m = me && meetingsToConfirm(me).find(x => x.id === f.dataset.id);
    if (!m || String(m.updatedAt ?? '') !== f.dataset.version) {
      return showFormError(f, '這項邀約已變更或已過期。請關閉視窗並查看最新安排。');
    }
    const accepting = f.dataset.response === 'confirmed';
    const clash = accepting && myMeetings(me).some(x => x.status === 'confirmed' && x.date === m.date && timesOverlap(x, m));
    if (clash) return showFormError(f, '你在這個時段已有其他確認的交流。');
    const message = accepting ? '交流時間已確認，系統已記錄這次安排' : '已婉拒這個時間，對方可以再提出其他時段';
    const saved = await run(() => Store.setMeetingStatus(m.id, f.dataset.response), message, f);
    if (saved && f.isConnected) {
      const focusId = accepting ? 'meeting-upcoming-title' : 'meeting-inbox-title';
      closeModal(false);
      refresh();
      document.getElementById(focusId)?.focus();
    }
  },

  'meeting-edit'(f, fd) {
    const m = db().meetings.find(x => x.id === f.dataset.id);
    if (!m) return;
    const mode = C.MODES.includes(fd.get('mode')) ? String(fd.get('mode')) : m.mode;
    const rawLink = String(fd.get('link') || '').trim();
    const link = isOnlineMode(mode) ? safeUrl(rawLink) : (m.link || '');
    if (isOnlineMode(mode) && rawLink && !link) return showFormError(f, '會議連結格式不正確，請貼上完整網址（https:// 開頭）。');
    const place = isOnlineMode(mode) ? (m.place || '') : String(fd.get('place') || '').trim();
    run(() => Store.updateMeetingDetails(m.id, { mode, link, place }), '已更新，對方也會看到', f).then(ok => { if (ok) closeModal(); });
  },
};

/* ==========================================================
 * 按鈕動作
 * ========================================================== */
function openMeetingResponse(trigger, response) {
  const me = currentUser();
  const m = me && meetingsToConfirm(me).find(x => x.id === trigger.dataset.id);
  if (!m) {
    toast('這項邀約已變更或已過期。請關閉視窗並查看最新安排。', 'error');
    refresh();
    return;
  }
  const accepting = response === 'confirmed';
  const title = accepting ? '確認交流時間' : '婉拒交流時間';
  const location = isOnlineMode(m.mode)
    ? (safeUrl(m.link) || ui('尚未提供會議連結'))
    : (m.place || ui('尚未決定地點'));
  openModal(ui(title), `<form data-form="meeting-response" data-id="${esc(m.id)}" data-version="${esc(m.updatedAt ?? '')}" data-response="${response}">
    <div class="meeting-review">
      <strong>${esc(otherOf(m, me).name)}</strong>
      <span>${esc(fmtDateLabel(m.date))} · ${esc(meetingTime(m))}</span>
      <span>${esc(ui(m.mode))} · ${esc(location)}</span>
      ${m.note ? `<small>${esc(m.note)}</small>` : ''}
    </div>
    <p class="muted">${esc(ui(accepting ? '確認後，雙方都會在交流安排看到這筆紀錄。' : '婉拒後，對方仍可提出其他時間。'))}</p>
    <div class="modal-actions">
      <button type="button" class="btn ghost" data-action="close-modal">${esc(ui('返回'))}</button>
      <button type="submit" class="btn ${accepting ? 'primary' : 'soft'}">${esc(ui(accepting ? '確認交流' : '婉拒邀約'))}</button>
    </div>
  </form>`, () => {
    const button = document.querySelector(`[data-action="${trigger.dataset.action}"][data-id="${CSS.escape(m.id)}"]`);
    (button ?? document.getElementById('meeting-inbox-title'))?.focus();
  });
  document.querySelector('[data-form="meeting-response"] [data-action="close-modal"]').focus();
}

function openMeetingEdit(m) {
  const o = otherOf(m, currentUser());
  openModal('修改交流方式與地點', `
    <p class="muted">${fmtDateLabel(m.date)} ${meetingTime(m)}・與 ${esc(o.name)}</p>
    <form data-form="meeting-edit" data-id="${m.id}" novalidate>
      <label class="field"><span>交流方式</span><select name="mode">${C.MODES.map(x => `<option ${x === m.mode ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
      ${meetingPlaceFields(m.mode, m)}
      <div class="modal-actions"><button type="button" class="btn ghost" data-action="close-modal" data-ui-text="取消">取消</button><button class="btn primary" type="submit">儲存</button></div>
    </form>`);
}

function updateMeeting(id, status, msg) {
  if (!db().meetings.some(x => x.id === id)) return;
  run(() => Store.setMeetingStatus(id, status), msg);
}

const actions = {
  'close-modal': () => closeModal(),
  back: () => { if (history.length > 1) history.back(); else location.hash = '#/search'; },
  'confirm-ok': () => { const fn = pendingConfirm; pendingConfirm = null; closeModal(); fn && fn(); },

  logout() {
    run(() => Store.logout(), '已登出').then(() => { location.hash = '#/login'; });
  },
  'google-login'(el) {
    el.disabled = true;
    run(() => Store.loginWithGoogle()).finally(() => { if (el.isConnected) el.disabled = false; });
  },
  'saved-login'(el) {
    const email = el.dataset.email;
    if (el.dataset.google) {
      run(() => Store.loginWithGoogle(email));
      return;
    }
    const f = document.querySelector('form[data-form="login"]');
    f.email.value = email;
    f.password.value = '';
    f.password.focus();
    f.scrollIntoView({ block: 'center', behavior: 'smooth' });
  },
  'saved-remove'(el) {
    SavedAccounts.remove(el.dataset.email);
    el.closest('li').remove();
    if (!document.querySelector('.saved-accounts li')) document.querySelector('.saved-accounts')?.remove();
  },
  reload() { location.reload(); },
  'resend-verify'() {
    run(() => Store.resendVerification(), '驗證信已重新寄出');
  },
  'check-verified'(el) {
    el.disabled = true;
    run(async () => {
      const ok = await Store.checkVerified();
      if (!ok) throw new Error('尚未偵測到驗證，請先點選信中的驗證連結。');
    }, '信箱驗證完成，歡迎加入！').finally(() => { if (el.isConnected) el.disabled = false; });
  },
  'fill-login'(el) {
    const f = document.querySelector('form[data-form="login"]');
    f.email.value = el.dataset.email;
    f.password.value = el.dataset.pw;
    f.querySelector('button[type="submit"]').focus();
  },

  /* ----- 個人檔案 ----- */
  'add-learn-row'() {
    document.getElementById('learn-rows').insertAdjacentHTML('beforeend', learnRow());
  },
  'remove-learn-row'(el) {
    const rows = document.querySelectorAll('.learn-row');
    if (rows.length > 1) el.closest('.learn-row').remove();
    else { el.closest('.learn-row').querySelector('select').value = ''; }
  },
  'clear-slots'(el) {
    el.closest('form').querySelectorAll('input[name="availability"]').forEach(i => { i.checked = false; });
  },
  'notice-dismiss'(el) {
    run(() => Store.dismissNotice(Number(el.dataset.idx)));
  },


  'pin-schedule-partner'(el) {
    const row = el.closest('[data-partner-row]');
    const me = currentUser();
    if (!row || !me) return;
    const pin = row.dataset.pinned !== 'true';
    row.dataset.pinned = String(pin);
    el.setAttribute('aria-pressed', String(pin));
    const list = row.parentElement;
    const firstUnpinned = [...list.children].find(item => item !== row && item.dataset.pinned !== 'true') ?? null;
    moveSchedulePartner(row, firstUnpinned, me);
    el.focus({ preventScroll: true });
  },
  'theme-category'(el) {
    themeCategory = el.dataset.value;
    themeSearch = '';
    themeFavoritesOnly = false;
    refreshThemeCards('[data-action="theme-category"][aria-pressed="true"]');
  },
  'toggle-theme-favorites'() {
    themeFavoritesOnly = !themeFavoritesOnly;
    refreshThemeCards('[data-action="toggle-theme-favorites"]');
  },
  'favorite-theme'(el) {
    const favorites = favoriteThemes();
    const id = el.dataset.value;
    if (favorites.has(id)) favorites.delete(id);
    else favorites.add(id);
    if (!storeAppearance(THEME_FAVORITES_KEY, JSON.stringify([...favorites]))) return;
    const results = document.getElementById('theme-results');
    results.innerHTML = themeResults(activeThemeGroup()[1]);
    (results.querySelector('[data-action="favorite-theme"][data-value="' + id + '"]')
      ?? document.querySelector('[data-action="toggle-theme-favorites"]'))?.focus({ preventScroll: true });
  },
  'save-appearance-default'() {
    const { theme, uiSize: size } = document.documentElement.dataset;
    const fonts = Object.fromEntries(Object.entries(FONT_LANGUAGES).map(([locale, config]) =>
      [locale, fontPreferences.get(locale) ?? config.fonts[0]]));
    if (storeAppearance(APPEARANCE_DEFAULT_KEY, JSON.stringify({ theme, size, fonts }))) {
      document.querySelector('[data-action="apply-appearance-default"]').disabled = false;
      settingsStatus('已在此瀏覽器儲存我的預設外觀');
    }
  },
  'apply-appearance-default'() {
    const preset = personalAppearance();
    if (preset) applyAppearancePreset(preset, 'apply-appearance-default', '已套用我的預設外觀');
  },
  'reset-appearance'() {
    applyAppearancePreset({ theme: 'classic', size: 'default' }, 'reset-appearance', '已恢復預設外觀');
  },

  'reply-chat'(el) {
    const me = currentUser();
    const form = document.querySelector('.chat-form');
    const other = form && byId(form.dataset.id);
    if (!me || !other) return;
    const message = Store.chatMessages(Store.pairId(me.id, other.id))?.find(item => item.id === el.dataset.id);
    if (!message || message.recalled) return;
    chatReplyDraft = { otherId: other.id, message, author: replyAuthor(message, me, other) };
    chatReplyPreview(form);
    form.querySelector('textarea').focus();
  },
  'recall-chat'(el) {
    const me = currentUser();
    const otherId = document.querySelector('.chat-form')?.dataset.id;
    if (!me || !otherId) return;
    const message = Store.chatMessages(Store.pairId(me.id, otherId))?.find(item => item.id === el.dataset.id);
    if (!message || message.senderId !== me.id || message.recalled) return;
    confirmDialog(ui('收回訊息'), esc(ui('收回後，雙方都會看到「訊息已收回」。')),
      () => run(() => Store.recallMessage(otherId, message.id), '訊息已收回'), ui('收回訊息'), true);
    document.querySelector('.modal-actions [data-action="close-modal"]')?.focus();
  },
  'cancel-chat-reply'(el) {
    chatReplyDraft = null;
    chatReplyPreview(el.form);
    el.form.querySelector('textarea').focus();
  },
  'jump-chat-reply'(el) {
    const rows = document.querySelectorAll('.chat-messages [data-message-id]');
    const message = Array.from(rows).find(row => row.dataset.messageId === el.dataset.id);
    message?.focus();
    message?.scrollIntoView({ block: 'nearest' });
  },

  /* ----- 搜尋 ----- */
  'proposal-wheel'(el) { openProposalWheel(el); },
  'home-peer'() {
    searchState.mode = 'peer';
    searchState.native = '';
    resetSearchPages();
    location.hash = '#/search';
  },
  'reset-search'(el) {
    Object.assign(searchState, DEFAULT_SEARCH);
    resetSearchPages();
    redrawSearch(el.closest('#search-applied') ? '#search-form [name="target"]' : '#search-form [data-action="reset-search"]');
  },
  'remove-search-filter'(el) {
    const index = Array.from(document.querySelectorAll('.discover-chip')).indexOf(el);
    removeSearchFilter(el.dataset.key, el.dataset.value);
    resetSearchPages();
    rememberSearchDisclosure();
    refresh();
    const remaining = document.querySelectorAll('.discover-chip');
    (remaining[Math.min(index, remaining.length - 1)] ?? document.querySelector('#search-form [name="target"]'))?.focus({ preventScroll: true });
  },
  'more-search'(el) {
    const group = el.dataset.group;
    const me = currentUser();
    if (!me || !['main', 'partial'].includes(group)) return;
    const oldLimit = searchView[group];
    searchView[group] += SEARCH_PAGE_SIZE;
    document.getElementById('search-results').innerHTML = searchResultsHtml(me);
    const firstNew = document.querySelectorAll('[data-search-group="' + group + '"] .discover-profile')[oldLimit];
    firstNew?.focus();
  },
  'adjust-search'() {
    const field = document.querySelector('#search-form [name="target"]');
    field?.focus();
    field?.scrollIntoView({ block: 'center' });
  },

  /* ----- 邀請 ----- */
  'open-invite'(el) {
    const me = currentUser();
    const o = byId(el.dataset.id);
    const m = computeMatch(me, o, 'exchange');
    const suggestion = ui('嗨，我是 {name}！我的母語是 {native}，正在學 {learning}。想問問你有沒有興趣成為語言學伴？', {
      name: me.name, native: localizedLanguages(me.native), learning: localizedLanguages(me.learning.map(item => item.lang)),
    });
    openModal(ui('邀請 {name} 成為語伴', { name: o.name }), `<form data-form="invite" data-to="${o.id}" novalidate>
      <div class="invite-target">${avatar(o, 'sm')}<div><strong>${esc(o.name)}</strong><small class="muted">${searchLabel('母語：{languages}', { languages: localizedLanguages(o.native) })} · ${searchLabel('條件適配度')} ${esc(uiPercent(m.score))}</small></div></div>
      <label class="field"><span data-ui-text="邀請訊息">邀請訊息</span><textarea name="message" rows="5" maxlength="300">${esc(suggestion)}</textarea></label>
      <p class="hint" data-ui-text="雙方配對成功後才會顯示聯絡方式。">雙方配對成功後才會顯示聯絡方式。</p>
      <div class="modal-actions"><button type="button" class="btn ghost" data-action="close-modal" data-ui-text="取消">取消</button><button class="btn primary" type="submit" data-ui-text="送出邀請">送出邀請</button></div>
    </form>`);
  },
  'inv-accept'(el) {
    const me = currentUser();
    const inv = db().invitations.find(i => i.id === el.dataset.id);
    if (!inv || inv.status !== 'pending' || inv.toId !== me.id) return;
    el.disabled = true;
    run(() => Store.acceptInvite(inv.id), '配對成功');
  },
  'inv-reject'(el) {
    const inv = db().invitations.find(i => i.id === el.dataset.id);
    openModal(ui('婉拒邀請'), `<form data-form="reject" data-id="${inv.id}">
      <p><b>${esc(byId(inv.fromId)?.name)}</b></p>
      <label class="field"><span data-ui-text="回覆（選填）">回覆（選填）</span><textarea name="reply" rows="3" maxlength="150"></textarea></label>
      <div class="modal-actions"><button type="button" class="btn ghost" data-action="close-modal" data-ui-text="取消">取消</button><button class="btn danger" type="submit" data-ui-text="婉拒">婉拒</button></div></form>`);
  },
  'inv-cancel'(el) {
    confirmDialog(ui('取消邀請'), searchLabel('確定要取消這份尚未被回覆的邀請嗎？'), () => {
      const inv = db().invitations.find(i => i.id === el.dataset.id);
      if (!inv || inv.status !== 'pending') return;
      run(() => Store.cancelInvite(inv.id), '已取消邀請');
    }, ui('取消邀請'), true);
  },

  /* ----- 交流安排 ----- */
  'mt-edit'(el) {
    const m = db().meetings.find(x => x.id === el.dataset.id);
    if (m) openMeetingEdit(m);
  },
  'mt-confirm'(el) { openMeetingResponse(el, 'confirmed'); },
  'mt-decline'(el) { openMeetingResponse(el, 'declined'); },
  'mt-cancel'(el) {
    confirmDialog('取消交流', '確定要取消／撤回這次交流安排嗎？', () => updateMeeting(el.dataset.id, 'cancelled', '已取消交流安排'), '確定取消', true);
  },

  /* ----- 安全：檢舉與封鎖 ----- */
  'open-report'(el) {
    const o = byId(el.dataset.id);
    openModal(`檢舉 ${o.name}`, `<form data-form="report" data-id="${o.id}" novalidate>
      <label class="field"><span>檢舉原因</span><select name="reason"><option value="">請選擇</option>${C.REPORT_REASONS.map(r => `<option>${esc(r)}</option>`).join('')}</select></label>
      <label class="field"><span>詳細說明</span><textarea name="detail" rows="4" maxlength="300" placeholder="請描述發生的狀況，協助管理者判斷"></textarea></label>
      <label class="check"><input type="checkbox" name="alsoBlock"> 同時封鎖此使用者</label>
      <p class="hint">檢舉內容僅平台管理者可見，對方不會知道是誰檢舉。</p>
      <div class="modal-actions"><button type="button" class="btn ghost" data-action="close-modal" data-ui-text="取消">取消</button><button class="btn danger" type="submit">送出檢舉</button></div></form>`);
  },
  block(el) {
    const o = byId(el.dataset.id);
    confirmDialog(`封鎖 ${o.name}`, '封鎖後雙方將無法在搜尋中看到彼此、無法送出邀請，未完成的邀請與交流邀約會自動取消。可隨時在「隱私與封鎖」解除。', () => {
      run(() => Store.block(o.id), `已封鎖 ${o.name}`).then(ok => { if (ok) location.hash = '#/search'; });
    }, '封鎖', true);
  },
  unblock(el) {
    run(() => Store.unblock(el.dataset.id), '已解除封鎖');
  },

  /* ----- 管理者 ----- */
  'rp-handle'(el) {
    const r = db().reports.find(x => x.id === el.dataset.id);
    const target = byId(r.targetId);
    const act = el.dataset.act;
    const handle = () => run(() => Store.handleReport(r.id, act), '檢舉已處理');
    if (act === 'suspend') confirmDialog('停權帳號', `確定要停權「${esc(target.name)}」嗎？停權後該帳號無法登入，也不會出現在搜尋結果。`, handle, '停權', true);
    else handle();
  },
  'photo-google'() {
    run(() => Store.setPhoto(Store.googlePhoto), '已換成 Google 頭貼').then(ok => { if (ok) refreshAvatarsSoon(); });
  },
  'photo-remove'() {
    run(() => Store.setPhoto(''), '已移除頭貼').then(ok => { if (ok) refreshAvatarsSoon(); });
  },
  'admin-remove-photo'(el) {
    const u = byId(el.dataset.id);
    confirmDialog('移除頭貼', `確定要移除「${esc(u.name)}」的頭貼嗎？`, () => run(() => Store.adminRemovePhoto(u.id), '已移除頭貼'), '移除', true);
  },
  'me-menu'(el) {
    const open = document.querySelector('.me-menu');
    if (open) { closeMeMenu(); return; }
    const me = currentUser();
    if (!me) return;
    document.body.insertAdjacentHTML('beforeend', meMenuHtml(me));
    el.setAttribute('aria-expanded', 'true');
    document.querySelector('.me-menu a, .me-menu button')?.focus();
  },
  'acct-toggle'(el) {
    const u = byId(el.dataset.id);
    if (u.status === 'active') {
      confirmDialog('停權帳號', `確定要停權「${esc(u.name)}」嗎？`, () => run(() => Store.setUserStatus(u.id, 'suspended'), '帳號已停權'), '停權', true);
    } else {
      run(() => Store.setUserStatus(u.id, 'active'), '帳號已恢復');
    }
  },
};

/* ==========================================================
 * 事件綁定
 * ========================================================== */
document.addEventListener('submit', e => {
  const f = e.target.closest('form[data-form]');
  if (!f) return;
  e.preventDefault();
  forms[f.dataset.form]?.(f, new FormData(f));
});

document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const fn = actions[el.dataset.action];
  if (fn) { e.preventDefault(); fn(el); }
});

function onSearchChange(e) {
  const f = e.target.form ?? e.target.closest('form[data-form="search"]');
  if (f?.dataset.form !== 'search') return;
  const prevMode = searchState.mode;
  const prevTarget = searchState.target;
  const previous = JSON.stringify(searchState);
  readSearchForm(f);
  if (previous === JSON.stringify(searchState)) return;
  resetSearchPages();
  const me = currentUser();
  if (!me) return;
  if (searchState.mode !== prevMode || searchState.target !== prevTarget) {
    redrawSearch(e.target.name === 'mode' ? '#search-form [name="mode"]:checked' : '#search-form [name="target"]');
  } else {
    renderSearchResults(me);
  }
}
document.addEventListener('change', onSearchChange);
document.addEventListener('change', e => {
  if (e.target.matches('select[name="ui-locale"]')) {
    const locale = applyUiLocale(e.target.value);
    try { localStorage.setItem(LOCALE_KEY, locale); } catch { /* 套用到目前頁面 */ }
    managedFontLocale = undefined;
    refresh();
    const select = document.querySelector('select[name="ui-locale"]');
    select?.focus({ preventScroll: true });
    return;
  }

  if (e.target.matches('select[name="font-language"]')) {
    managedFontLocale = e.target.value;
    updateFontPicker(managedFontLocale);
    return;
  }
  if (e.target.matches('input[name="reading-font"]')) {
    const input = e.target;
    const panel = input.closest('.settings-fonts');
    const locale = panel.querySelector('[name="font-language"]').value;
    const font = FONT_REGISTRY.get(input.value);
    if (!FONT_LANGUAGES[locale].fonts.includes(font?.id)) return;
    const token = Symbol();
    fontSelectionRequests.set(locale, token);
    settingsStatus('資料載入中…');
    loadReadingFont(font, locale).then(() => {
      if (fontSelectionRequests.get(locale) !== token) return;
      fontPreferences.set(locale, font.id);
      useLanguageFont(locale, font);
      settingsStatus(saveFontPreferences() ? '已套用字體' : '無法儲存在此瀏覽器');
      const options = document.getElementById('reading-font-options');
      if (options && options.closest('details').querySelector('[name="font-language"]').value === locale) {
        const focus = document.activeElement === input;
        updateFontPicker(locale);
        if (focus) document.querySelector('[name="reading-font"]:checked')?.focus({ preventScroll: true });
      }
    }).catch(() => {
      if (fontSelectionRequests.get(locale) !== token) return;
      const active = fontPreferences.get(locale) ?? FONT_LANGUAGES[locale].fonts[0];
      const radio = panel.querySelector('[value="' + active + '"]');
      if (radio) radio.checked = true;
      settingsStatus('字體未能載入');
    });
    return;
  }
  if (!e.target.matches('.settings-theme-card input')) return;
  const selected = applyTheme(e.target.value);
  storeAppearance(THEME_KEY, selected);
  refreshThemeCards('[value="' + selected + '"]');
});
function onProposalTimeChange(e) {
  const field = e.target;
  if (!['date', 'startTime', 'endTime'].includes(field.name)) return;
  const form = field.closest?.('form[data-form="propose"]');
  if (!form) return;
  const dateChanged = field.name === 'date';
  if (dateChanged && e.type !== 'change') return;
  if (!dateChanged && e.type === 'change') return;
  const me = currentUser();
  const partner = byId(form.dataset.partner);
  if (!me || !partner) return;
  if (!dateChanged && e.type === 'focusout') {
    const minute = parseClockInput(field.value);
    if (Number.isFinite(minute)) field.value = clockValue(minute);
  } else if (!dateChanged && field.value.replace(':', '').length < 4) {
    proposalTimeFeedback(form);
    return;
  }
  validateProposalTime(form, me, partner);
}
document.addEventListener('input', onProposalTimeChange);
document.addEventListener('change', onProposalTimeChange);
document.addEventListener('focusout', onProposalTimeChange);
document.addEventListener('input', e => {
  if (e.target.id === 'theme-search') {
    themeSearch = e.target.value;
    document.getElementById('theme-results').innerHTML = themeResults(activeThemeGroup()[1]);
    for (const group of document.querySelectorAll('[data-action="theme-category"]')) {
      group.setAttribute('aria-pressed', !themeSearch.trim() && !themeFavoritesOnly && group.dataset.value === activeThemeGroup()[0]);
    }
    return;
  }
  if (e.target.id !== 'settings-text-size') return;
  const [id, , percentage] = UI_SIZES[e.target.valueAsNumber];
  applyUiSize(id);
  const percent = uiPercent(percentage);
  e.target.setAttribute('aria-valuetext', percent);
  document.getElementById('settings-text-percent').textContent = percent;
});
document.addEventListener('change', e => {
  if (e.target.id === 'settings-text-size') storeAppearance(UI_SIZE_KEY, UI_SIZES[e.target.valueAsNumber][0]);
});
document.addEventListener('toggle', e => {
  if (!e.target.isConnected) return;
  if (e.target.matches?.('.schedule-compare[open]')) {
    const me = currentUser();
    const partnerId = e.target.closest('.schedule-partner').dataset.partner;
    const partner = me && partnersOf(me).find(o => o.id === partnerId);
    const body = e.target.querySelector('.schedule-compare-body');
    if (partner && !body.hasChildNodes()) body.innerHTML = availCompare(me.availability, partner.availability);
  }
  if (e.target.id === 'reading-size') sizePanelOpen = e.target.open;
  if (e.target.id === 'reading-fonts') {
    fontPanelOpen = e.target.open;
    loadFontPicker(e.target);
  }
}, true);
document.addEventListener('input', e => { if (e.target.name === 'keyword') onSearchChange(e); });

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') closeModal();
  if (e.key !== 'Tab') return;
  const dialog = document.querySelector('.modal:has([data-form="meeting-response"])');
  if (!dialog) return;
  const buttons = [...dialog.querySelectorAll('button:not(:disabled)')];
  const edge = e.shiftKey ? buttons[0] : buttons.at(-1);
  if (document.activeElement !== edge && dialog.contains(document.activeElement)) return;
  e.preventDefault();
  (e.shiftKey ? buttons.at(-1) : buttons[0]).focus();
});

window.addEventListener('hashchange', e => {
  const previous = new URL(e.oldURL).hash;
  const next = location.hash;
  if (previous === '#/search') {
    searchView.y = window.scrollY;
    rememberSearchDisclosure();
    searchView.detailId = next.startsWith('#/user/') ? next.slice('#/user/'.length) : null;
  } else if (next.startsWith('#/user/') && previous !== '#/search') {
    searchView.detailId = null;
  }
  const returning = next === '#/search' && previous.startsWith('#/user/') && previous.slice('#/user/'.length) === searchView.detailId;
  router();
  if (next.startsWith('#/schedule/')) {
    const target = next.slice('#/schedule/'.length);
    const heading = target === 'confirm' ? 'meeting-inbox-title' : 'meeting-' + target;
    const element = document.getElementById(heading) ?? document.getElementById('meeting-upcoming-title');
    if (element) { element.focus(); return; }
  }
  if (!returning) {
    window.scrollTo(0, 0);
    return;
  }
  const card = Array.from(document.querySelectorAll('[data-candidate]')).find(el => el.dataset.candidate === searchView.detailId);
  (card?.querySelector('.discover-profile') ?? document.getElementById('search-results-title'))?.focus({ preventScroll: true });
  const y = searchView.y;
  window.scrollTo(0, y);
  requestAnimationFrame(() => { if (location.hash === '#/search') window.scrollTo(0, y); });
});

/* ==========================================================
 * 即時更新：Firestore 資料變動時重新繪製
 * 使用者正在輸入或開著對話框時先不重繪，避免打斷操作
 * ========================================================== */
let userEditing = false;
let needsRender = false;
let renderQueued = false;

document.addEventListener('input', e => {
  if (e.target.closest('form[data-form="profile"], form[data-form="privacy"], form[data-form="password"]')) userEditing = true;
});
document.addEventListener('change', e => {
  if (e.target.closest('form[data-form="profile"], form[data-form="privacy"]')) userEditing = true;
});

/* ---------- 提出交流時間：依交流方式切換「會議連結／見面地點」 ---------- */
document.addEventListener('change', e => {
  if (!e.target.matches('form[data-form="propose"] select[name="mode"], form[data-form="meeting-edit"] select[name="mode"]')) return;
  const f = e.target.form;
  const online = isOnlineMode(e.target.value);
  f.querySelector('.f-link').hidden = !online;
  f.querySelector('.f-place').hidden = online;
});

/* ---------- 頭貼：裁成正方形並壓縮成小圖（約 10–30KB），直接存在使用者資料中 ---------- */
function compressPhoto(file, size = 192) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) return reject(new Error('請選擇圖片檔。'));
    if (file.size > 15 * 1024 * 1024) return reject(new Error('圖片太大了，請選擇 15MB 以下的檔案。'));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, size, size);
      ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
      URL.revokeObjectURL(url);
      let q = 0.85;
      let data = canvas.toDataURL('image/jpeg', q);
      while (data.length > 60000 && q > 0.4) { q -= 0.1; data = canvas.toDataURL('image/jpeg', q); }
      resolve(data);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('無法讀取這張圖片，請換一張試試（建議 JPG 或 PNG）。')); };
    img.src = url;
  });
}
document.addEventListener('change', e => {
  if (e.target.dataset?.actionChange !== 'photo-upload') return;
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  run(async () => Store.setPhoto(await compressPhoto(file)), '頭貼已更新').then(ok => { if (ok) refreshAvatarsSoon(); });
});
/** 表單有未儲存的修改時頁面不會整頁重繪，這裡只更新頭貼圖片 */
function refreshAvatarsSoon() {
  setTimeout(() => {
    const me = currentUser();
    if (!me || !userEditing) return;
    document.querySelectorAll('.photo-card .avatar, .sidebar-user .avatar').forEach(el => {
      el.outerHTML = avatar(me, el.classList.contains('lg') ? 'lg' : 'sm');
    });
  }, 400);
}

/* ---------- 聊天輸入框：Enter 送出、Shift+Enter 換行（中文輸入法選字中不送出） ---------- */
document.addEventListener('keydown', e => {
  const ta = e.target.closest?.('form[data-form="chat"] textarea');
  if (!ta || e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229) return;
  e.preventDefault();
  ta.form.requestSubmit();
});
document.addEventListener('compositionend', e => {
  const draft = e.target.closest?.('form[data-form="chat"] textarea');
  if (draft) updateChatDraftFont(draft);
});

document.addEventListener('input', e => {
  const ta = e.target.closest?.('form[data-form="chat"] textarea');
  if (!ta) return;
  if (!e.isComposing) updateChatDraftFont(ta);
  ta.style.height = 'auto';
  ta.style.height = `${Math.min(ta.scrollHeight, 140)}px`;
});

/* ---------- 手機版頭像選單：點選項或點外面就關閉 ---------- */
function closeMeMenu() {
  document.querySelector('.me-menu')?.remove();
  document.querySelector('.me-btn')?.setAttribute('aria-expanded', 'false');
}
document.addEventListener('click', e => {
  if (!document.querySelector('.me-menu')) return;
  if (e.target.closest('.me-btn')) return;
  if (!e.target.closest('.me-menu') || e.target.closest('a, button')) setTimeout(closeMeMenu, 0);
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMeMenu(); });

/* ---------- 時段表：用滑鼠拖曳一次選取多格（觸控螢幕維持點一下切換） ---------- */
let paintValue = null;
let suppressCellClick = false;
document.addEventListener('pointerdown', e => {
  const cell = e.target.closest('.cell-edit');
  if (!cell || e.pointerType === 'touch' || e.button !== 0) return;
  e.preventDefault();
  const input = cell.querySelector('input');
  paintValue = !input.checked;
  input.checked = paintValue;
  suppressCellClick = true;
  userEditing = true;
});
document.addEventListener('pointermove', e => {
  if (paintValue === null) return;
  const cell = document.elementFromPoint(e.clientX, e.clientY)?.closest('.cell-edit');
  if (cell) cell.querySelector('input').checked = paintValue;
});
document.addEventListener('pointerup', () => { paintValue = null; });
document.addEventListener('click', e => {
  // 滑鼠已在 pointerdown 切換過，避免接著的 click 又切換一次
  if (suppressCellClick && e.target.closest('.cell-edit')) e.preventDefault();
  suppressCellClick = false;
}, true);

function tryRender() {
  if (document.querySelector('.proposal-wheel-dialog[open]')) { needsRender = true; return; }
  if (Store.phase !== lastPhase) { refresh(); return; } // 登入狀態改變：立即切換畫面
  if (!document.querySelector('.modal-backdrop') && document.getElementById('chat-list') && refreshChatPartial()) { needsRender = false; return; }
  const ae = document.activeElement;
  const typing = ae && ae.matches('input:not([type=checkbox]):not([type=radio]), textarea, select');
  if (document.querySelector('.modal-backdrop') || typing || userEditing) { needsRender = true; return; }
  needsRender = false;
  refresh();
}

function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  // 用 setTimeout 而非 requestAnimationFrame：分頁在背景時 rAF 會暫停，畫面會卡在載入中
  setTimeout(() => { renderQueued = false; tryRender(); }, 16);
}
setInterval(() => { if (needsRender) tryRender(); }, 1000);

function start() {
  Store.onChange(scheduleRender);
  router();
}
if (window.Store) start();
else window.addEventListener('store-ready', start, { once: true });
