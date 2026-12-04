/**
 * 建立示範資料（12 位示範使用者、邀請、交流安排、檢舉紀錄）
 *
 * 使用方式：
 *   1. Firebase 主控台 →「專案設定」→「服務帳戶」→「產生新的私密金鑰」，
 *      下載的 JSON 存成專案根目錄的 service-account.json（已列入 .gitignore，請勿上傳）
 *   2. npm install
 *   3. npm run seed          建立示範資料（已存在的帳號會略過）
 *      npm run seed:reset    先刪除示範帳號與所有示範資料再重建
 *
 * 示範帳號的信箱已設為「已驗證」，密碼：一般使用者 demo123、管理者 admin123
 * 正式上線前請執行 npm run seed:reset -- --delete-only 移除示範資料。
 */
import { readFileSync, existsSync } from 'node:fs';
import { initializeApp, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { buildDemo } from './demo-data.mjs';

const args = new Set(process.argv.slice(2));
const keyPath = new URL('../service-account.json', import.meta.url);

if (process.env.FIRESTORE_EMULATOR_HOST) {
  initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-nc2meetu' });
  console.log('使用 Firebase 模擬器');
} else if (existsSync(keyPath)) {
  initializeApp({ credential: cert(JSON.parse(readFileSync(keyPath, 'utf8'))) });
} else {
  console.error('找不到 service-account.json，請參考檔案開頭的說明。');
  process.exit(1);
}

const auth = getAuth();
const db = getFirestore();
const { accounts, docs } = buildDemo();

async function deleteDemo() {
  const uids = accounts.map(a => a.uid);
  await auth.deleteUsers(uids).catch(() => {});
  const paths = Object.keys(docs);
  for (let i = 0; i < paths.length; i += 400) {
    const batch = db.batch();
    paths.slice(i, i + 400).forEach(p => batch.delete(db.doc(p)));
    await batch.commit();
  }
  // 示範帳號之後新增的邀請、交流與檢舉也一併刪除
  for (const name of ['invitations', 'meetings', 'reports']) {
    const snap = await db.collection(name).get();
    const batch = db.batch();
    snap.docs.filter(d => (d.data().participants || [d.data().reporterId, d.data().targetId]).some(id => uids.includes(id)))
      .forEach(d => batch.delete(d.ref));
    await batch.commit();
  }
  for (const name of ['pairs', 'blocks']) {
    const snap = await db.collection(name).get();
    const batch = db.batch();
    snap.docs.filter(d => uids.some(u => d.id.includes(u))).forEach(d => batch.delete(d.ref));
    await batch.commit();
  }
  console.log('已刪除示範資料');
}

async function createDemo() {
  for (const a of accounts) {
    try {
      await auth.createUser({ uid: a.uid, email: a.email, password: a.password, displayName: a.displayName, emailVerified: true });
      console.log(`建立帳號 ${a.email}`);
    } catch (e) {
      if (e.code === 'auth/uid-already-exists' || e.code === 'auth/email-already-exists') console.log(`略過（已存在）${a.email}`);
      else throw e;
    }
  }
  const batch = db.batch();
  Object.entries(docs).forEach(([path, data]) => batch.set(db.doc(path), data));
  await batch.commit();
  console.log(`寫入 ${Object.keys(docs).length} 筆示範文件`);
}

if (args.has('--reset') || args.has('--delete-only')) await deleteDemo();
if (!args.has('--delete-only')) await createDemo();
console.log('完成！登入頁要顯示示範帳號，請把 js/firebase-config.js 的 SHOW_DEMO_ACCOUNTS 改成 true。');
process.exit(0);
