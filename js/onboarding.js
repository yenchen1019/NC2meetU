'use strict';
/**
 * 新手上路
 *   1. 首次登入強制設定資料：母語、學習語言、學習目標、交流方式、可交流時段都填好之前，
 *      只能停留在設定精靈（#/onboarding），不能使用其他頁面。
 *   2. 導覽：設定完成後自動帶使用者認識各功能，之後可在側邊欄按「?」重新觀看。
 */

/* ---------- 1. 首次登入設定精靈 ---------- */
/** 媒合必要的資料是否還沒填完（管理者不需要） */
function needsOnboarding(me) {
  return me.role !== 'admin'
    && !(me.native.length && me.learning.length && me.goals.length && me.modes.length && me.availability.length);
}

const OB_STEPS = ['基本資料', '語言', '目標與方式', '可交流時段'];
let obDraft = null;

function obDraftFor(me) {
  if (!obDraft || obDraft.uid !== me.id) {
    obDraft = {
      uid: me.id, name: me.name, department: me.department, bio: me.bio, contact: me.contact,
      native: [...me.native], learning: me.learning.map(x => ({ ...x })), goals: [...me.goals],
      modes: [...me.modes], availability: [...me.availability],
    };
  }
  return obDraft;
}

function viewOnboarding(me, param) {
  const d = obDraftFor(me);
  const step = Math.min(OB_STEPS.length, Math.max(1, Number(param) || 1));
  const progress = OB_STEPS.map((label, i) => `<li class="${i + 1 < step ? 'done' : ''} ${i + 1 === step ? 'current' : ''}">
    <span class="ob-dot">${i + 1 < step ? ICONS.check : i + 1}</span><span>${esc(ui(label))}</span></li>`).join('');
  const bodies = {
    1: `<h1>${esc(ui('歡迎加入 NC²meetU！'))}</h1>
      <p class="muted">${esc(ui('花一分鐘設定你的語言檔案，系統才能幫你找到互補的語伴。標 * 的是必填。'))}</p>
      <div class="ob-photo">${avatar(me, 'lg')}
        <label class="btn soft sm">${ICONS.photo}${esc(ui('上傳頭貼（選填）'))}<input type="file" accept="image/*" data-action-change="photo-upload" hidden></label></div>
      <label class="field"><span>${esc(ui('顯示名稱'))} *</span><input name="name" value="${esc(d.name)}" maxlength="30" required></label>
      <label class="field"><span>${esc(ui('系所 / 年級'))}</span><input name="department" value="${esc(d.department)}" maxlength="40" placeholder="${esc(ui('例如：資訊管理學系 碩一'))}"></label>`,
    2: `<h1>${esc(ui('你會說什麼、想學什麼？'))}</h1>
      <p class="muted">${esc(ui('系統會幫你找「母語是你想學的語言」、而且「想學你的母語」的同學。'))}</p>
      <div class="field"><span>${esc(ui('母語（可複選）'))} *</span>${checkChips('native', C.LANGS, d.native)}</div>
      <div class="field"><span>${esc(ui('想學習的語言與目前程度'))} *</span>
        <div id="learn-rows">${(d.learning.length ? d.learning : [undefined]).map(x => learnRow(x)).join('')}</div>
        <button type="button" class="btn ghost sm" data-action="add-learn-row">${ICONS.plus}${esc(ui('新增語言'))}</button>
        <p class="hint">${esc(ui('程度說明：入門＝會基本問候；初級＝簡單日常對話；中級＝可聊熟悉的話題；中高級＝可討論抽象議題；高級＝接近母語流利度。'))}</p></div>`,
    3: `<h1>${esc(ui('你想怎麼練習？'))}</h1>
      <div class="field"><span>${esc(ui('學習目標'))} *</span>${checkChips('goals', C.GOALS, d.goals)}</div>
      <div class="field"><span>${esc(ui('偏好的交流方式'))} *</span>${checkChips('modes', C.MODES, d.modes)}</div>
      <label class="field"><span>${esc(ui('自我介紹'))}</span><textarea name="bio" rows="3" maxlength="300" placeholder="${esc(ui('介紹你的興趣、學習動機與希望的交流方式'))}">${esc(d.bio)}</textarea></label>
      <label class="field"><span>${esc(ui('聯絡方式（僅配對成功的語伴可見）'))}</span><input name="contact" value="${esc(d.contact)}" maxlength="60" placeholder="${esc(ui('例如：LINE ID、Instagram、Email'))}"></label>`,
    4: `<h1>${esc(ui('你什麼時候有空？'))}</h1>
      <p class="muted">${esc(ui('至少選一個小時。系統會比對雙方時段，找出共同空檔；之後隨時可以修改。'))}</p>
      <p class="hint">${esc(ui('點選格子切換，也可以按住滑鼠拖曳一次選取多個小時。'))}</p>
      ${availEditor(d.availability)}`,
  };
  return `<div class="ob-page">
    <header class="ob-top">${BRAND_MARK}<span class="brand-name">${BRAND_WORDMARK}</span>
      <button class="link-btn" data-action="logout">${esc(ui('登出'))}</button></header>
    <ol class="ob-steps" aria-label="${esc(ui('設定進度'))}">${progress}</ol>
    <form class="card ob-card" data-form="onboarding" data-step="${step}" novalidate>
      ${bodies[step]}
      <div class="ob-actions">
        ${step > 1 ? `<button type="button" class="btn ghost" data-action="ob-back" data-step="${step}">${ICONS.back} ${esc(ui('上一步'))}</button>` : '<span></span>'}
        <button class="btn primary" type="submit">${step < OB_STEPS.length ? `${esc(ui('下一步'))} ${ICONS.forward}` : `${ICONS.check} ${esc(ui('完成設定'))}`}</button>
      </div>
    </form>
  </div>`;
}

/** 讀取目前步驟的欄位到草稿；validate 為 true 時檢查必填，回傳錯誤訊息 */
function obCollect(f, validate) {
  const d = obDraft;
  const fd = new FormData(f);
  const step = Number(f.dataset.step);
  if (step === 1) {
    d.name = String(fd.get('name') || '').trim();
    d.department = String(fd.get('department') || '').trim();
    if (validate && !d.name) return '請輸入顯示名稱。';
  } else if (step === 2) {
    d.native = fd.getAll('native');
    const levels = fd.getAll('learn-level').map(Number);
    d.learning = fd.getAll('learn-lang').map((lang, i) => ({ lang, level: levels[i] })).filter(x => x.lang);
    if (!validate) return '';
    if (!d.native.length) return '請至少選擇一種母語。';
    if (!d.learning.length) return '請至少新增一種想學習的語言。';
    if (new Set(d.learning.map(x => x.lang)).size !== d.learning.length) return '學習語言不可重複。';
    const clash = d.learning.find(x => d.native.includes(x.lang));
    if (clash) return ui('「{language}」已設為母語，不能同時設為學習語言。', { language: uiLanguage(clash.lang) });
  } else if (step === 3) {
    d.goals = fd.getAll('goals');
    d.modes = fd.getAll('modes');
    d.bio = String(fd.get('bio') || '').trim();
    d.contact = String(fd.get('contact') || '').trim();
    if (validate && !d.goals.length) return '請至少選擇一個學習目標。';
    if (validate && !d.modes.length) return '請至少選擇一種交流方式。';
  } else if (step === 4) {
    d.availability = sortSlots(fd.getAll('availability'));
    if (validate && !d.availability.length) return '請至少選擇一個可交流的時段。';
  }
  return '';
}

forms.onboarding = f => {
  if (!obDraft) return;
  const err = obCollect(f, true);
  if (err) return showFormError(f, ui(err));
  const step = Number(f.dataset.step);
  userEditing = false;
  if (step < OB_STEPS.length) { location.hash = `#/onboarding/${step + 1}`; return; }
  const d = obDraft;
  run(() => Store.saveProfile({
    name: d.name, native: d.native, learning: d.learning, goals: d.goals, modes: d.modes,
    department: d.department, bio: d.bio, contact: d.contact, availability: d.availability,
  }), ui('設定完成！來認識一下各個功能吧'), f).then(ok => {
    if (!ok) return;
    obDraft = null;
    location.hash = '#/home';
  });
};

actions['ob-back'] = el => {
  const f = el.closest('form');
  obCollect(f, false);
  userEditing = false;
  location.hash = `#/onboarding/${Math.max(1, Number(el.dataset.step) - 1)}`;
};

// 精靈填到一半時，背景資料更新不要重繪而清掉輸入
document.addEventListener('input', e => { if (e.target.closest('form[data-form="onboarding"]')) userEditing = true; });
document.addEventListener('change', e => { if (e.target.closest('form[data-form="onboarding"]')) userEditing = true; });

/* ---------- 2. 導覽 ---------- */
const TOUR_STEPS = [
  { sel: null, title: '歡迎來到 NC²meetU！', text: '花 30 秒認識一下主要功能，帶你從找語伴一路到安排第一次交流。' },
  { sel: '#side-nav a[href="#/search"], #tabbar a[href="#/search"]', title: '搜尋學伴', text: '依語言、程度、學習目標與共同時段找語伴，每位候選人都會顯示契合度和符合的條件。' },
  { sel: '#side-nav a[href="#/invitations"], #tabbar a[href="#/invitations"]', title: '邀請管理', text: '在這裡送出、接受或婉拒學伴邀請。對方接受後就成為語伴，才看得到彼此的聯絡方式。' },
  { sel: '#side-nav a[href="#/chat"], #tabbar a[href="#/chat"]', title: '聊天', text: '和配對成功的語伴一對一聊天，打聲招呼、約時間都在這裡。' },
  { sel: '#side-nav a[href="#/schedule"], #tabbar a[href="#/schedule"]', title: '交流安排', text: '比對雙方的共同時段、提出交流時間；線上交流可以附上 Google Meet 連結。' },
  { sel: '#side-nav a[href="#/profile"], .me-btn', title: '我的語言檔案', text: '隨時修改語言、目標和可交流時段。資料越完整，媒合越準確。（手機版在右上角的頭像裡）' },
  { sel: '#side-nav a[href^="#/settings"], .me-btn', title: '設定', text: '隱私設定、封鎖名單、外觀主題和介面語言都在這裡。（手機版在右上角的頭像裡）' },
  { sel: '.sidebar-user [data-action="start-tour"], .me-btn', title: '準備好了！', text: '想再看一次導覽，隨時按「?」（手機版在右上角的頭像裡）。現在就去找第一位語伴吧！' },
];
let tour = null;
let tourDismissed = false; // 這次登入已看完或略過，不再自動跳出

function maybeStartTour(me) {
  if (me.role === 'admin' || me.tourDone || tourDismissed || tour || needsOnboarding(me)) return;
  setTimeout(() => { const cur = currentUser(); if (cur && !cur.tourDone && !tour && !tourDismissed) startTour(); }, 400);
}

function startTour() {
  endTour(false);
  const layer = document.createElement('div');
  layer.className = 'tour-layer';
  layer.innerHTML = `<div class="tour-spot"></div>
    <div class="tour-tip" role="dialog" aria-modal="true" aria-labelledby="tour-title"></div>`;
  document.body.appendChild(layer);
  tour = { i: 0, layer, timer: setInterval(placeTour, 300) };
  renderTour();
}

function renderTour() {
  if (!tour) return;
  const s = TOUR_STEPS[tour.i];
  const last = tour.i === TOUR_STEPS.length - 1;
  const tip = tour.layer.querySelector('.tour-tip');
  tip.innerHTML = `<p class="tour-count">${tour.i + 1} / ${TOUR_STEPS.length}</p>
    <h3 id="tour-title">${esc(ui(s.title))}</h3><p>${esc(ui(s.text))}</p>
    <div class="tour-actions">
      ${last ? '<span></span>' : `<button class="link-btn" data-action="tour-skip">${esc(ui('略過導覽'))}</button>`}
      <span class="tour-nav">
        ${tour.i > 0 ? `<button class="btn ghost sm" data-action="tour-prev">${esc(ui('上一步'))}</button>` : ''}
        <button class="btn primary sm" data-action="tour-next">${esc(ui(last ? '開始使用' : tour.i === 0 ? '開始導覽' : '下一步'))}</button>
      </span>
    </div>`;
  tourTarget(s)?.scrollIntoView({ block: 'nearest', inline: 'center' });
  placeTour();
  tip.querySelector('[data-action="tour-next"]')?.focus();
}

/** 依目標元素的位置放置聚光框與說明框（元素重繪或視窗大小改變時也會跟著移動） */
function placeTour() {
  if (!tour) return;
  const s = TOUR_STEPS[tour.i];
  const spot = tour.layer.querySelector('.tour-spot');
  const tip = tour.layer.querySelector('.tour-tip');
  const r = tourTarget(s)?.getBoundingClientRect();
  const visible = r && r.width > 0 && r.height > 0;
  tour.layer.classList.toggle('centered', !visible);
  if (!visible) { spot.removeAttribute('style'); tip.removeAttribute('style'); return; }
  const pad = 6;
  Object.assign(spot.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` });
  const tw = tip.offsetWidth;
  const th = tip.offsetHeight;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let left = r.right + 16;
  let top = r.top + r.height / 2 - th / 2;
  if (left + tw > vw - 12) { // 右邊放不下：放在下方或上方
    left = Math.min(Math.max(12, r.left + r.width / 2 - tw / 2), vw - tw - 12);
    top = r.bottom + 14 + th < vh ? r.bottom + 14 : r.top - th - 14;
  }
  tip.style.left = `${Math.max(12, left)}px`;
  tip.style.top = `${Math.min(Math.max(12, top), vh - th - 12)}px`;
}

/** 同一步驟可列出桌機與手機版的元素，取第一個看得到的 */
function tourTarget(s) {
  if (!s.sel) return null;
  return [...document.querySelectorAll(s.sel)].find(el => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  }) || null;
}

function endTour(done = true) {
  if (!tour) return;
  clearInterval(tour.timer);
  tour.layer.remove();
  tour = null;
  if (done) {
    tourDismissed = true;
    const me = currentUser();
    if (me && !me.tourDone) Store.markTourDone().catch(() => {});
  }
}

Object.assign(actions, {
  'start-tour'() { startTour(); },
  'tour-next'() {
    if (!tour) return;
    if (tour.i >= TOUR_STEPS.length - 1) { endTour(true); return; }
    tour.i++;
    renderTour();
  },
  'tour-prev'() { if (tour && tour.i > 0) { tour.i--; renderTour(); } },
  'tour-skip'() { endTour(true); },
});

document.addEventListener('keydown', e => {
  if (!tour) return;
  if (e.key === 'Escape') { e.stopPropagation(); endTour(true); }
  if (e.key === 'ArrowRight') actions['tour-next']();
  if (e.key === 'ArrowLeft') actions['tour-prev']();
}, true);
window.addEventListener('resize', () => placeTour());
