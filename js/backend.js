/**
 * 資料層：Firebase Authentication + Cloud Firestore
 *
 * 對應 DFD 的資料儲存：
 *   D1 使用者帳號與檔案  users/{uid}（公開檔案）
 *                         users/{uid}/private/info（信箱、平台通知：本人與管理者可讀）
 *                         users/{uid}/shared/info （聯絡方式與完整資料：本人、語伴與管理者可讀）
 *                         blocks/{封鎖者_被封鎖者}
 *   D2 學伴邀請          invitations/{id}、pairs/{uidA_uidB}（配對成功的語伴關係）
 *                         pairs/{uidA_uidB}/messages/{id}（語伴聊天訊息：只有雙方可讀寫）
 *   D3 交流安排          meetings/{id}
 *   D4 檢舉紀錄          reports/{id}
 *
 * 畫面程式（app.js）只透過 window.Store 讀取快取資料、呼叫非同步動作；
 * Firestore 的即時監聽（onSnapshot）會在資料變動時通知畫面重新繪製，
 * 所以另一位使用者送出邀請時，對方的畫面會自動更新。
 */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getAuth, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut,
  sendEmailVerification, sendPasswordResetEmail, updateProfile, reload, updatePassword,
  reauthenticateWithCredential, EmailAuthProvider, connectAuthEmulator, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  getFirestore, connectFirestoreEmulator, collection, collectionGroup, doc, query, where,
  onSnapshot, getDoc, setDoc, updateDoc, deleteDoc, writeBatch, arrayUnion, orderBy, limit,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const cfg = window.FIREBASE_CONFIG || {};
const app = initializeApp(cfg);
const auth = getAuth(app);
const fs = getFirestore(app);
if (window.USE_FIREBASE_EMULATOR) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(fs, '127.0.0.1', 8080);
}

// 政大信箱：學號@nccu.edu.tw 或政大 Google 帳號 學號@g.nccu.edu.tw
const NCCU = /^[^\s@]+@(g\.)?nccu\.edu\.tw$/i;
const pairId = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
const now = () => Date.now();

/* ==========================================================
 * 狀態
 *   phase：loading（讀取中）／signedOut（未登入）／unverified（信箱尚未驗證）／ready
 * ========================================================== */
const state = { phase: 'loading', authUser: null, isAdmin: false };
let raw = null;
let unsubs = [];
let partnerUnsubs = new Map();
let chat = null; // 目前開啟的聊天室 { pid, messages, unsub }
let session = null; // 目前開啟的交流模式 { id, state, unsub }（meetings/{id}/session/state，雙方同步）
let built = null;
const listeners = new Set();

function emptyRaw() {
  return {
    users: new Map(), shared: new Map(), privates: new Map(),
    invitations: new Map(), meetings: new Map(), reports: new Map(), pairs: new Map(), logs: new Map(),
    myBlocks: new Map(), blockedMe: new Map(),
    pending: new Set(),
  };
}

function emit() {
  built = null;
  listeners.forEach(fn => {
    try { fn(); } catch (e) { console.error(e); }
  });
}

function teardown() {
  closeChat();
  closeSession();
  unsubs.forEach(u => u());
  partnerUnsubs.forEach(u => u());
  unsubs = [];
  partnerUnsubs = new Map();
  raw = null;
  built = null;
  state.isAdmin = false;
}

const snapMap = snap => new Map(snap.docs.map(d => [d.id, d.data()]));

/** 監聽：key 用來追蹤「第一次資料是否已載入」 */
function listen(key, target, onData) {
  raw.pending.add(key);
  const unsub = onSnapshot(target, snap => {
    if (!raw) return;
    onData(snap);
    raw.pending.delete(key);
    if (state.phase === 'loading' && raw.pending.size === 0) state.phase = 'ready';
    emit();
  }, err => {
    console.warn(`[${key}] 讀取失敗：`, err.code || err);
    if (!raw) return;
    raw.pending.delete(key);
    if (state.phase === 'loading' && raw.pending.size === 0) state.phase = 'ready';
    emit();
  });
  unsubs.push(unsub);
}

/* ==========================================================
 * 登入狀態處理
 * ========================================================== */
let generation = 0;
async function handleUser(user) {
  const gen = ++generation;
  teardown();
  state.authUser = user;
  if (!user) {
    state.phase = 'signedOut';
    return emit();
  }
  if (!NCCU.test(user.email || '')) {
    await signOut(auth);
    return;
  }
  if (!user.emailVerified) {
    state.phase = 'unverified';
    return emit();
  }
  state.phase = 'loading';
  emit();
  try {
    await ensureProfile(user);
  } catch (e) {
    console.error(e);
    state.phase = 'error';
    state.error = errorText(e);
    return emit();
  }
  if (gen !== generation) return; // 期間內已登出、切換帳號或重新整理
  subscribe(user);
}

/** 第一次（已驗證後）登入時建立使用者文件 */
async function ensureProfile(user) {
  const ref = doc(fs, 'users', user.uid);
  const snap = await getDoc(ref);
  if (snap.exists()) {
    state.isAdmin = snap.data().role === 'admin';
    return;
  }
  const batch = writeBatch(fs);
  batch.set(ref, {
    name: user.displayName || user.email.split('@')[0],
    role: 'user',
    status: 'active',
    department: '', bio: '', native: [], learning: [], goals: [], modes: [], availability: [],
    privacy: { searchable: true, showDepartment: true, showBio: true, showAvailability: true },
    createdAt: now(),
  });
  batch.set(doc(fs, 'users', user.uid, 'private', 'info'), { email: user.email, notices: [] });
  batch.set(doc(fs, 'users', user.uid, 'shared', 'info'), { contact: '', department: '', bio: '', availability: [] });
  await batch.commit();
}

function subscribe(user) {
  raw = emptyRaw();
  const uid = user.uid;

  listen('users', collection(fs, 'users'), s => { raw.users = snapMap(s); });
  listen('myPrivate', doc(fs, 'users', uid, 'private', 'info'), s => { raw.privates.set(uid, s.exists() ? s.data() : {}); });
  listen('myShared', doc(fs, 'users', uid, 'shared', 'info'), s => { if (s.exists()) raw.shared.set(uid, s.data()); });

  if (state.isAdmin) {
    // 管理者：檢舉紀錄、所有使用者的信箱與資料、所有邀請與交流（停權時需一併取消）
    listen('reports', collection(fs, 'reports'), s => { raw.reports = snapMap(s); });
    listen('privates', collectionGroup(fs, 'private'), s => {
      s.docs.forEach(d => raw.privates.set(d.ref.parent.parent.id, d.data()));
    });
    listen('shared', collectionGroup(fs, 'shared'), s => {
      s.docs.forEach(d => raw.shared.set(d.ref.parent.parent.id, d.data()));
    });
    listen('invitations', collection(fs, 'invitations'), s => { raw.invitations = snapMap(s); });
    listen('meetings', collection(fs, 'meetings'), s => { raw.meetings = snapMap(s); });
    listen('pairs', collection(fs, 'pairs'), s => { raw.pairs = snapMap(s); });
    return;
  }

  listen('invitations', query(collection(fs, 'invitations'), where('participants', 'array-contains', uid)),
    s => { raw.invitations = snapMap(s); });
  listen('meetings', query(collection(fs, 'meetings'), where('participants', 'array-contains', uid)),
    s => { raw.meetings = snapMap(s); });
  listen('myBlocks', query(collection(fs, 'blocks'), where('blocker', '==', uid)),
    s => { raw.myBlocks = snapMap(s); syncPartners(); });
  listen('blockedMe', query(collection(fs, 'blocks'), where('blocked', '==', uid)),
    s => { raw.blockedMe = new Map(s.docs.map(d => [d.data().blocker, d.data()])); syncPartners(); });
  listen('logs', query(collection(fs, 'exchangeLogs'), where('participants', 'array-contains', uid)),
    s => { raw.logs = snapMap(s); });
  listen('pairs', query(collection(fs, 'pairs'), where('members', 'array-contains', uid)),
    s => { raw.pairs = snapMap(s); syncPartners(); });
}

/** 語伴的聯絡方式與完整資料：配對成功且雙方未封鎖時才監聽（安全規則也同樣限制） */
function syncPartners() {
  const uid = state.authUser.uid;
  const blocked = new Set([...raw.myBlocks.values()].map(b => b.blocked));
  const want = new Set();
  raw.pairs.forEach(p => {
    const other = p.members.find(m => m !== uid);
    if (other && !blocked.has(other) && !raw.blockedMe.has(other)) want.add(other);
  });
  partnerUnsubs.forEach((unsub, id) => {
    if (!want.has(id)) { unsub(); partnerUnsubs.delete(id); raw.shared.delete(id); }
  });
  want.forEach(id => {
    if (partnerUnsubs.has(id)) return;
    partnerUnsubs.set(id, onSnapshot(doc(fs, 'users', id, 'shared', 'info'), s => {
      if (!raw) return;
      if (s.exists()) raw.shared.set(id, s.data());
      emit();
    }, () => {}));
  });
}

/* ---------- 聊天室：只監聽目前開啟的那一個 ---------- */
function openChat(pid) {
  if (chat?.pid === pid) return;
  closeChat();
  chat = { pid, messages: null, unsub: null };
  const q = query(collection(fs, 'pairs', pid, 'messages'), orderBy('createdAt', 'desc'), limit(300));
  chat.unsub = onSnapshot(q, s => {
    if (!chat || chat.pid !== pid) return;
    chat.messages = s.docs.map(d => ({ ...d.data(), id: d.id })).sort((a, b) => a.createdAt - b.createdAt);
    emit();
  }, err => {
    console.warn('[chat] 讀取失敗：', err.code || err);
    if (chat && chat.pid === pid) { chat.messages = []; chat.error = true; emit(); }
  });
}
function closeChat() {
  if (chat?.unsub) chat.unsub();
  chat = null;
}

/* ---------- 交流模式：計時器與話題卡的共享狀態 ---------- */
function openSession(meetingId) {
  if (session?.id === meetingId) return;
  closeSession();
  session = { id: meetingId, state: undefined, unsub: null };
  session.unsub = onSnapshot(doc(fs, 'meetings', meetingId, 'session', 'state'), s => {
    if (!session || session.id !== meetingId) return;
    session.state = s.exists() ? s.data() : null;
    emit();
  }, err => {
    console.warn('[session] 讀取失敗：', err.code || err);
    if (session && session.id === meetingId) { session.state = null; session.error = true; emit(); }
  });
}
function closeSession() {
  if (session?.unsub) session.unsub();
  session = null;
}

onAuthStateChanged(auth, user => { handleUser(user); });
getRedirectResult(auth).catch(e => console.warn('Google 跳轉登入失敗：', e.code || e));

/* ==========================================================
 * 組合快取：轉成畫面使用的格式（與原型的資料結構相同）
 * ========================================================== */
const DEFAULT_PRIVACY = { searchable: true, showDepartment: true, showBio: true, showAvailability: true };

function build() {
  if (built) return built;
  const me = state.authUser?.uid;
  if (!raw || !me) return (built = { users: [], invitations: [], meetings: [], reports: [], pairs: [], logs: [] });
  const myBlocked = [...raw.myBlocks.values()].map(b => b.blocked);

  const users = [...raw.users].map(([id, d]) => {
    const u = {
      role: 'user', status: 'active', name: '', department: '', bio: '',
      native: [], learning: [], goals: [], modes: [], availability: [], contact: '',
      email: '', notices: [], createdAt: 0,
      ...d,
      id,
      privacy: { ...DEFAULT_PRIVACY, ...(d.privacy || {}) },
    };
    const sh = raw.shared.get(id);
    if (sh) {
      ['contact', 'department', 'bio', 'availability'].forEach(k => { if (sh[k] !== undefined) u[k] = sh[k]; });
    }
    const pv = raw.privates.get(id);
    if (pv) {
      u.email = pv.email || '';
      u.notices = pv.notices || [];
    }
    u.availability = normalizeSlots(u.availability); // 舊版兩小時一格自動換算
    u.blocked = id === me ? myBlocked : (raw.blockedMe.has(id) ? [me] : []);
    return u;
  });
  const meUser = users.find(u => u.id === me);
  if (meUser && !meUser.email) meUser.email = state.authUser.email;

  const list = m => [...m].map(([id, d]) => ({ ...d, id }));
  built = {
    users,
    invitations: list(raw.invitations),
    meetings: list(raw.meetings),
    reports: list(raw.reports),
    pairs: list(raw.pairs),
    logs: list(raw.logs),
  };
  return built;
}

/* ==========================================================
 * 錯誤訊息
 * ========================================================== */
function errorText(e) {
  const code = e?.code || '';
  const map = {
    'auth/email-already-in-use': '此信箱已註冊過，請直接登入。',
    'auth/invalid-credential': '信箱或密碼錯誤。',
    'auth/invalid-login-credentials': '信箱或密碼錯誤。',
    'auth/wrong-password': '密碼錯誤。',
    'auth/user-not-found': '找不到此帳號。',
    'auth/invalid-email': '信箱格式不正確。',
    'auth/weak-password': '密碼至少需要 6 碼。',
    'auth/too-many-requests': '嘗試次數過多，請稍後再試。',
    'auth/network-request-failed': '網路連線失敗，請確認網路後再試。',
    'auth/requires-recent-login': '為了安全，請重新登入後再試一次。',
    'auth/user-disabled': '此帳號已被停用。',
    'auth/popup-closed-by-user': '已取消 Google 登入。',
    'auth/cancelled-popup-request': '已取消 Google 登入。',
    'auth/popup-blocked': '瀏覽器擋住了登入視窗，請允許此網站開啟彈出式視窗後再試一次。',
    'auth/operation-not-allowed': '尚未在 Firebase 啟用這種登入方式，請聯絡管理者。',
    'auth/unauthorized-domain': '此網址尚未加入 Firebase 的「已授權網域」。',
    'auth/account-exists-with-different-credential': '此信箱已用其他方式註冊，請改用信箱密碼登入。',
    'permission-denied': '沒有權限執行此操作（可能已被封鎖或帳號狀態異常）。',
    'unavailable': '目前無法連線到伺服器，請稍後再試。',
  };
  return map[code] || e?.message || '發生未知錯誤，請稍後再試。';
}

/* ==========================================================
 * 動作（皆為非同步；失敗時丟出含中文訊息的 Error）
 * ========================================================== */
async function wrap(fn) {
  try {
    return await fn();
  } catch (e) {
    console.error(e);
    const err = new Error(errorText(e));
    err.code = e?.code;
    throw err;
  }
}

const meId = () => state.authUser.uid;
const meDoc = () => build().users.find(u => u.id === meId());

/** 依隱私設定，把可公開的欄位寫入公開檔案；完整資料寫入 shared（僅語伴可讀） */
function publicFields(full, privacy) {
  return {
    department: privacy.showDepartment ? full.department : '',
    bio: privacy.showBio ? full.bio : '',
    availability: privacy.showAvailability ? full.availability : [],
  };
}

function cancelPendingOps(batch, aId, bId) {
  const t = now();
  build().invitations.forEach(i => {
    if (i.status === 'pending' && i.participants?.includes(aId) && i.participants?.includes(bId)) {
      batch.update(doc(fs, 'invitations', i.id), { status: 'cancelled', updatedAt: t });
    }
  });
  build().meetings.forEach(m => {
    if (m.status === 'proposed' && m.participants?.includes(aId) && m.participants?.includes(bId)) {
      batch.update(doc(fs, 'meetings', m.id), { status: 'cancelled', updatedAt: t });
    }
  });
}

const actions = {
  /* ----- 帳號 ----- */
  register: (name, email, password) => wrap(async () => {
    if (!NCCU.test(email)) throw Object.assign(new Error('請使用政大信箱（@g.nccu.edu.tw 或 @nccu.edu.tw）註冊。'), { code: 'custom' });
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    await updateProfile(cred.user, { displayName: name });
    await sendEmailVerification(cred.user);
  }),
  login: (email, password) => wrap(async () => {
    if (!NCCU.test(email)) throw Object.assign(new Error('請使用政大信箱（@g.nccu.edu.tw 或 @nccu.edu.tw）登入。'), { code: 'custom' });
    await signInWithEmailAndPassword(auth, email, password);
  }),
  /** 政大 Google 帳號登入（第一次登入即自動註冊；Google 帳號已驗證，不需驗證信） */
  loginWithGoogle: hint => wrap(async () => {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ hd: 'g.nccu.edu.tw', prompt: 'select_account', ...(hint ? { login_hint: hint } : {}) });
    let cred;
    try {
      cred = await signInWithPopup(auth, provider);
    } catch (e) {
      // 彈出視窗被擋時改用整頁跳轉登入（回來後由 getRedirectResult 處理）
      if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') {
        await signInWithRedirect(auth, provider);
        return;
      }
      throw e;
    }
    if (!NCCU.test(cred.user.email || '')) {
      await signOut(auth);
      throw Object.assign(new Error('請使用政大 Google 帳號（@g.nccu.edu.tw）登入。'), { code: 'custom' });
    }
  }),
  logout: () => wrap(() => signOut(auth)),
  resetPassword: email => wrap(() => sendPasswordResetEmail(auth, email)),
  resendVerification: () => wrap(() => sendEmailVerification(auth.currentUser)),
  /** 使用者點完驗證信後，重新整理登入狀態；回傳是否已驗證 */
  checkVerified: () => wrap(async () => {
    const user = auth.currentUser;
    if (!user) return false;
    await reload(user);
    if (!user.emailVerified) return false;
    await user.getIdToken(true); // 取得含 email_verified 的新憑證，安全規則才會放行
    await handleUser(user);
    return true;
  }),
  changePassword: (current, next) => wrap(async () => {
    const user = auth.currentUser;
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, current));
    await updatePassword(user, next);
  }),

  /* ----- 個人檔案與隱私 ----- */
  saveProfile: fields => wrap(async () => {
    const me = meDoc();
    const full = { department: fields.department, bio: fields.bio, availability: fields.availability };
    const batch = writeBatch(fs);
    batch.update(doc(fs, 'users', me.id), {
      name: fields.name, native: fields.native, learning: fields.learning, goals: fields.goals, modes: fields.modes,
      ...publicFields(full, me.privacy),
    });
    batch.set(doc(fs, 'users', me.id, 'shared', 'info'), { ...full, contact: fields.contact });
    await batch.commit();
  }),
  savePrivacy: privacy => wrap(async () => {
    const me = meDoc();
    await updateDoc(doc(fs, 'users', me.id), {
      privacy,
      ...publicFields({ department: me.department, bio: me.bio, availability: me.availability }, privacy),
    });
  }),
  markTourDone: () => wrap(() => updateDoc(doc(fs, 'users', meId()), { tourDone: true })),
  setPhoto: photo => wrap(() => updateDoc(doc(fs, 'users', meId()), { photo })),
  adminRemovePhoto: uid => wrap(() => updateDoc(doc(fs, 'users', uid), { photo: '' })),
  dismissNotice: idx => wrap(async () => {
    const me = meDoc();
    const notices = me.notices.filter((_, i) => i !== idx);
    await updateDoc(doc(fs, 'users', me.id, 'private', 'info'), { notices });
  }),

  /* ----- 學伴邀請 ----- */
  sendInvite: (toId, message) => wrap(async () => {
    const t = now();
    const ref = doc(collection(fs, 'invitations'));
    await setDoc(ref, {
      fromId: meId(), toId, participants: [meId(), toId], message, status: 'pending', createdAt: t, updatedAt: t,
    });
  }),
  acceptInvite: invId => wrap(async () => {
    const inv = build().invitations.find(i => i.id === invId);
    const t = now();
    const batch = writeBatch(fs);
    batch.update(doc(fs, 'invitations', invId), { status: 'accepted', updatedAt: t });
    batch.set(doc(fs, 'pairs', pairId(inv.fromId, inv.toId)), {
      members: [inv.fromId, inv.toId].sort(), invitationId: invId, createdAt: t,
    });
    // 若我也曾邀請對方，一併視為完成
    build().invitations.forEach(i => {
      if (i.status === 'pending' && i.fromId === meId() && i.toId === inv.fromId) {
        batch.update(doc(fs, 'invitations', i.id), { status: 'accepted', updatedAt: t });
      }
    });
    await batch.commit();
  }),
  rejectInvite: (invId, reply) => wrap(() => updateDoc(doc(fs, 'invitations', invId), { status: 'rejected', reply, updatedAt: now() })),
  cancelInvite: invId => wrap(() => updateDoc(doc(fs, 'invitations', invId), { status: 'cancelled', updatedAt: now() })),

  /* ----- 語伴聊天 ----- */
  sendMessage: (otherId, text, replyTo) => wrap(async () => {
    const pid = pairId(meId(), otherId);
    const t = now();
    const batch = writeBatch(fs);
    batch.set(doc(collection(fs, 'pairs', pid, 'messages')), { senderId: meId(), text, createdAt: t, ...(replyTo ? { replyTo } : {}) });
    batch.update(doc(fs, 'pairs', pid), { lastMessageAt: t, lastSenderId: meId(), [`lastRead.${meId()}`]: t });
    await batch.commit();
  }),
  recallMessage: (otherId, messageId) => wrap(() => updateDoc(
    doc(fs, 'pairs', pairId(meId(), otherId), 'messages', messageId), { text: '', recalled: true }
  )),
  /** 結束交流：更新共享狀態，並寫入交流紀錄（學習歷程與連續週數用） */
  endSession: (meetingId, patch, log) => wrap(async () => {
    const batch = writeBatch(fs);
    batch.set(doc(fs, 'meetings', meetingId, 'session', 'state'), { ...patch, updatedAt: now(), updatedBy: meId() }, { merge: true });
    batch.set(doc(fs, 'exchangeLogs', meetingId), { ...log, updatedAt: now() });
    await batch.commit();
  }),
  updateSession: (meetingId, patch) => wrap(() => setDoc(doc(fs, 'meetings', meetingId, 'session', 'state'),
    { ...patch, updatedAt: now(), updatedBy: meId() }, { merge: true })),
  markChatRead: pid => wrap(() => updateDoc(doc(fs, 'pairs', pid), { [`lastRead.${meId()}`]: now() })),

  /* ----- 交流安排 ----- */
  proposeMeeting: (partnerId, { slot, date, startMinute, endMinute, mode, note, link = '', place = '' }) => wrap(async () => {
    const t = now();
    await setDoc(doc(collection(fs, 'meetings')), {
      proposerId: meId(), partnerId, participants: [meId(), partnerId],
      slot, date, startMinute, endMinute, mode, note, link, place, status: 'proposed', createdAt: t, updatedAt: t,
    });
  }),
  updateMeetingDetails: (id, { mode, link, place }) => wrap(() => updateDoc(doc(fs, 'meetings', id), { mode, link, place, updatedAt: now() })),
  setMeetingStatus: (id, status) => wrap(() => updateDoc(doc(fs, 'meetings', id), { status, updatedAt: now() })),

  /* ----- 檢舉與封鎖 ----- */
  report: (targetId, reason, detail) => wrap(() => setDoc(doc(collection(fs, 'reports')), {
    reporterId: meId(), targetId, reason, detail, status: 'open', createdAt: now(),
  })),
  block: targetId => wrap(async () => {
    const batch = writeBatch(fs);
    batch.set(doc(fs, 'blocks', `${meId()}_${targetId}`), { blocker: meId(), blocked: targetId, createdAt: now() });
    cancelPendingOps(batch, meId(), targetId);
    await batch.commit();
  }),
  unblock: targetId => wrap(() => deleteDoc(doc(fs, 'blocks', `${meId()}_${targetId}`))),

  /* ----- 管理者 ----- */
  handleReport: (reportId, act) => wrap(async () => {
    const r = build().reports.find(x => x.id === reportId);
    const t = now();
    const batch = writeBatch(fs);
    if (act === 'dismiss') {
      batch.update(doc(fs, 'reports', r.id), { status: 'dismissed', action: '駁回（未違規）', handledAt: t });
    } else if (act === 'warn') {
      batch.update(doc(fs, 'reports', r.id), { status: 'resolved', action: '已發出警告', handledAt: t });
      batch.update(doc(fs, 'users', r.targetId, 'private', 'info'), {
        notices: arrayUnion({ text: `你的帳號因「${r.reason}」被檢舉並經管理者確認，請遵守社群規範，再次違規可能會被停權。`, at: t }),
      });
    } else {
      batch.update(doc(fs, 'reports', r.id), { status: 'resolved', action: '帳號停權', handledAt: t });
      build().reports.forEach(x => {
        if (x.id !== r.id && x.targetId === r.targetId && x.status === 'open') {
          batch.update(doc(fs, 'reports', x.id), { status: 'resolved', action: '帳號停權（併案處理）', handledAt: t });
        }
      });
      suspendOps(batch, r.targetId);
    }
    await batch.commit();
  }),
  setUserStatus: (uid, status) => wrap(async () => {
    const batch = writeBatch(fs);
    if (status === 'suspended') suspendOps(batch, uid);
    else batch.update(doc(fs, 'users', uid), { status });
    await batch.commit();
  }),
};

function suspendOps(batch, uid) {
  batch.update(doc(fs, 'users', uid), { status: 'suspended' });
  const t = now();
  build().invitations.forEach(i => {
    if (i.status === 'pending' && i.participants?.includes(uid)) batch.update(doc(fs, 'invitations', i.id), { status: 'cancelled', updatedAt: t });
  });
  build().meetings.forEach(m => {
    if (m.status === 'proposed' && m.participants?.includes(uid)) batch.update(doc(fs, 'meetings', m.id), { status: 'cancelled', updatedAt: t });
  });
}

/* ==========================================================
 * 對外介面
 * ========================================================== */
window.Store = {
  get phase() { return state.phase; },
  get error() { return state.error; },
  get authUser() { return state.authUser; },
  /** Google 帳號的頭貼網址（只接受 Google 的圖片網域） */
  get googlePhoto() {
    const url = state.authUser?.providerData?.find(p => p.providerId === 'google.com')?.photoURL || state.authUser?.photoURL || '';
    return /^https:\/\/lh[0-9]\.googleusercontent\.com\//.test(url) ? url : '';
  },
  get isGoogleUser() { return !!state.authUser?.providerData?.some(p => p.providerId === 'google.com'); },
  get db() { return build(); },
  onChange(fn) { listeners.add(fn); },
  openChat,
  closeChat,
  openSession,
  closeSession,
  /** 交流模式的共享狀態：undefined = 讀取中、null = 尚未開始 */
  sessionState(meetingId) { return session?.id === meetingId ? session.state : undefined; },
  sessionError(meetingId) { return session?.id === meetingId && !!session.error; },
  /** 目前開啟聊天室的訊息；尚未載入時為 null */
  chatMessages(pid) { return chat?.pid === pid ? chat.messages : null; },
  chatError(pid) { return chat?.pid === pid && !!chat.error; },
  pairId,
  ...actions,
};
window.dispatchEvent(new Event('store-ready'));
