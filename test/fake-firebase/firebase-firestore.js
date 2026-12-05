const KEY = 'fake-db';
let data = JSON.parse(localStorage.getItem(KEY) || '{}');
const listeners = new Set();
const err = code => Object.assign(new Error(code), { code });

// 測試可設定的權限檢查：window.__fakeDeny = (op, path) => true 代表拒絕
const denied = (op, path) => typeof window.__fakeDeny === 'function' && window.__fakeDeny(op, path, data);

function persist() {
  localStorage.setItem(KEY, JSON.stringify(data));
  notify();
}
window.addEventListener('storage', e => {
  if (e.key === KEY) { data = JSON.parse(e.newValue || '{}'); notify(); }
});

const docRef = path => {
  const segs = path.split('/');
  const parentPath = segs.slice(0, -1).join('/');
  return { type: 'doc', path, id: segs[segs.length - 1], get parent() { return collRef(parentPath); } };
};
const collRef = path => {
  const segs = path.split('/');
  return { type: 'coll', path, id: segs[segs.length - 1], get parent() { return segs.length > 1 ? docRef(segs.slice(0, -1).join('/')) : null; } };
};

export const getFirestore = () => ({});
export const connectFirestoreEmulator = () => {};
export function doc(base, ...segs) {
  if (base && base.type === 'coll') {
    const id = segs[0] || Math.random().toString(36).slice(2, 14);
    return docRef(`${base.path}/${id}`);
  }
  return docRef(segs.join('/'));
}
export const collection = (fs, ...segs) => collRef(segs.join('/'));
export const collectionGroup = (fs, id) => ({ type: 'group', id });
export const where = (field, op, value) => ({ field, op, value });
export const orderBy = (field, dir = 'asc') => ({ orderBy: field, dir });
export const limit = n => ({ limit: n });
export const query = (base, ...cs) => ({
  type: 'query', base,
  wheres: cs.filter(c => c.op),
  order: cs.find(c => c.orderBy),
  max: cs.find(c => c.limit)?.limit,
});
export const arrayUnion = (...values) => ({ __op: 'arrayUnion', values });

const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const docSnap = path => ({
  id: docRef(path).id, ref: docRef(path),
  exists: () => data[path] !== undefined, data: () => clone(data[path]),
});

function runQuery(target) {
  const base = target.type === 'query' ? target.base : target;
  const wheres = target.type === 'query' ? target.wheres : [];
  let list = Object.keys(data).filter(p => {
    const segs = p.split('/');
    if (segs.length % 2) return false;
    const parent = segs.slice(0, -1).join('/');
    if (base.type === 'coll' && parent !== base.path) return false;
    if (base.type === 'group' && segs[segs.length - 2] !== base.id) return false;
    return wheres.every(w => {
      const v = data[p][w.field];
      if (w.op === '==') return v === w.value;
      if (w.op === 'array-contains') return Array.isArray(v) && v.includes(w.value);
      throw new Error('unsupported op ' + w.op);
    });
  }).sort();
  if (target.order) {
    const f = target.order.orderBy, k = target.order.dir === 'desc' ? -1 : 1;
    list.sort((a, b) => (data[a][f] > data[b][f] ? k : data[a][f] < data[b][f] ? -k : 0));
  }
  if (target.max) list = list.slice(0, target.max);
  return list;
}

function evaluate(l) {
  if (l.target.type === 'doc') {
    if (denied('read', l.target.path)) return { error: err('permission-denied') };
    const snap = docSnap(l.target.path);
    return { key: JSON.stringify(data[l.target.path] ?? null), snap };
  }
  const paths = runQuery(l.target);
  const docs = paths.map(docSnap);
  return { key: JSON.stringify(paths.map(p => [p, data[p]])), snap: { docs, size: docs.length, empty: !docs.length } };
}

function notify() {
  listeners.forEach(l => {
    const r = evaluate(l);
    if (r.error) { if (!l.errored) { l.errored = true; l.onError?.(r.error); } return; }
    l.errored = false;
    if (r.key !== l.last) { l.last = r.key; l.next(r.snap); }
  });
}

export function onSnapshot(target, next, onError) {
  const l = { target, next, onError, last: null };
  listeners.add(l);
  setTimeout(() => {
    if (!listeners.has(l)) return;
    const r = evaluate(l);
    if (r.error) { l.errored = true; onError?.(r.error); return; }
    l.last = r.key; next(r.snap);
  }, 10);
  return () => listeners.delete(l);
}

export async function getDoc(ref) {
  if (denied('read', ref.path)) throw err('permission-denied');
  return docSnap(ref.path);
}

function applyFields(base, fields) {
  const out = { ...(base || {}) };
  Object.entries(fields).forEach(([k, v]) => {
    if (v && v.__op === 'arrayUnion') {
      const arr = Array.isArray(out[k]) ? [...out[k]] : [];
      v.values.forEach(x => { if (!arr.some(y => JSON.stringify(y) === JSON.stringify(x))) arr.push(x); });
      out[k] = arr;
    } else if (k.includes('.')) {
      const [a, b] = k.split('.');
      out[a] = { ...(out[a] || {}), [b]: clone(v) };
    } else out[k] = clone(v);
  });
  return out;
}

function opSet(ref, value, opts) {
  if (denied('write', ref.path)) throw err('permission-denied');
  data[ref.path] = opts?.merge ? applyFields(data[ref.path], value) : applyFields({}, value);
}
function opUpdate(ref, value) {
  if (denied('write', ref.path)) throw err('permission-denied');
  if (data[ref.path] === undefined) throw err('not-found');
  data[ref.path] = applyFields(data[ref.path], value);
}
function opDelete(ref) {
  if (denied('write', ref.path)) throw err('permission-denied');
  delete data[ref.path];
}

const tick = () => new Promise(r => setTimeout(r, 15));
export async function setDoc(ref, value, opts) { await tick(); opSet(ref, value, opts); persist(); }
export async function updateDoc(ref, value) { await tick(); opUpdate(ref, value); persist(); }
export async function deleteDoc(ref) { await tick(); opDelete(ref); persist(); }
export function writeBatch() {
  const ops = [];
  return {
    set(ref, v, o) { ops.push(() => opSet(ref, v, o)); return this; },
    update(ref, v) { ops.push(() => opUpdate(ref, v)); return this; },
    delete(ref) { ops.push(() => opDelete(ref)); return this; },
    async commit() {
      await tick();
      const backup = JSON.stringify(data);
      try { ops.forEach(f => f()); } catch (e) { data = JSON.parse(backup); throw e; }
      persist();
    },
  };
}
