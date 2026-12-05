const AKEY = 'fake-auth';
const SKEY = 'fake-auth-current';
const accounts = () => JSON.parse(localStorage.getItem(AKEY) || '{}');
const saveAccounts = a => localStorage.setItem(AKEY, JSON.stringify(a));
const err = code => Object.assign(new Error(code), { code });
const cbs = [];
const auth = { currentUser: null };

function makeUser(email) {
  const a = accounts()[email];
  return {
    uid: a.uid, email, emailVerified: !!a.emailVerified, displayName: a.displayName || null,
    providerData: [{ providerId: a.google ? 'google.com' : 'password', photoURL: a.google ? 'https://lh3.googleusercontent.com/a/fake-photo' : null }],
    getIdToken: async () => 'fake-token',
  };
}
function setCurrent(user) {
  auth.currentUser = user;
  if (user) sessionStorage.setItem(SKEY, user.email); else sessionStorage.removeItem(SKEY);
  setTimeout(() => cbs.forEach(cb => cb(auth.currentUser)), 5);
}
const saved = sessionStorage.getItem(SKEY);
if (saved && accounts()[saved]) auth.currentUser = makeUser(saved);

export const getAuth = () => auth;
export const connectAuthEmulator = () => {};
export function onAuthStateChanged(a, cb) { cbs.push(cb); setTimeout(() => cb(auth.currentUser), 5); return () => {}; }
export async function createUserWithEmailAndPassword(a, email, password) {
  const all = accounts();
  if (all[email]) throw err('auth/email-already-in-use');
  if (password.length < 6) throw err('auth/weak-password');
  all[email] = { uid: 'u' + Math.random().toString(36).slice(2, 12), password, emailVerified: false };
  saveAccounts(all);
  setCurrent(makeUser(email));
  return { user: auth.currentUser };
}
export async function signInWithEmailAndPassword(a, email, password) {
  const acc = accounts()[email];
  if (!acc || acc.password !== password) throw err('auth/invalid-credential');
  setCurrent(makeUser(email));
  return { user: auth.currentUser };
}
export async function signOut() { setCurrent(null); }
export async function sendEmailVerification(user) {
  const mail = JSON.parse(localStorage.getItem('fake-mail') || '[]');
  mail.push({ to: user.email, type: 'verify' });
  localStorage.setItem('fake-mail', JSON.stringify(mail));
}
export async function sendPasswordResetEmail(a, email) {
  const mail = JSON.parse(localStorage.getItem('fake-mail') || '[]');
  mail.push({ to: email, type: 'reset' });
  localStorage.setItem('fake-mail', JSON.stringify(mail));
}
export async function updateProfile(user, { displayName }) {
  const all = accounts(); all[user.email].displayName = displayName; saveAccounts(all);
  user.displayName = displayName;
}
export async function reload(user) { user.emailVerified = !!accounts()[user.email].emailVerified; }
export const EmailAuthProvider = { credential: (email, password) => ({ email, password }) };
export async function reauthenticateWithCredential(user, cred) {
  if (accounts()[user.email].password !== cred.password) throw err('auth/invalid-credential');
}
export async function updatePassword(user, next) {
  const all = accounts(); all[user.email].password = next; saveAccounts(all);
}

// Google 登入：測試以 window.__fakeGoogle = { email, name } 模擬使用者在彈出視窗選的帳號
export class GoogleAuthProvider { setCustomParameters(p) { this.params = p; } }
export async function signInWithPopup(a, provider) {
  window.__lastGoogleParams = provider.params;
  const pick = window.__fakeGoogle;
  if (!pick) throw err('auth/popup-closed-by-user');
  const all = accounts();
  if (!all[pick.email]) all[pick.email] = { uid: 'g' + Math.random().toString(36).slice(2, 12), emailVerified: true, displayName: pick.name, google: true };
  else all[pick.email].google = true;
  saveAccounts(all);
  setCurrent(makeUser(pick.email));
  return { user: auth.currentUser };
}
export async function signInWithRedirect() { throw err('auth/operation-not-supported-in-this-environment'); }
export async function getRedirectResult() { return null; }
