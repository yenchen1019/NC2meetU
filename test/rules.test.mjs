// Firestore 安全規則測試（在本機模擬器執行，不會碰到正式資料）
// 執行：npm run test:rules
import { readFileSync } from 'node:fs';
import { before, after, beforeEach, describe, test } from 'node:test';
import {
  initializeTestEnvironment, assertSucceeds, assertFails,
} from '@firebase/rules-unit-testing';
import {
  doc, getDoc, setDoc, updateDoc, writeBatch,
} from 'firebase/firestore';

let env;

// 假資料：alice 和 bob 是語伴；carol 不是任何人的語伴；dave 被停權；admin 是管理者
const NCCU = uid => ({ email: `${uid}@g.nccu.edu.tw`, email_verified: true });
const user = (uid, extra = {}) => ({ name: uid, role: 'user', status: 'active', ...extra });

const as = uid => env.authenticatedContext(uid, NCCU(uid)).firestore();

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-nc2meetu',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  });
});
after(async () => { await env?.cleanup(); });

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'users/alice'), user('alice'));
    await setDoc(doc(db, 'users/bob'), user('bob'));
    await setDoc(doc(db, 'users/carol'), user('carol'));
    await setDoc(doc(db, 'users/dave'), user('dave', { status: 'suspended' }));
    await setDoc(doc(db, 'users/admin'), user('admin', { role: 'admin' }));
    await setDoc(doc(db, 'users/alice/private/info'), { email: 'alice@g.nccu.edu.tw', notices: [] });
    await setDoc(doc(db, 'users/bob/shared/info'), { contact: 'line: bob_nccu' });
    await setDoc(doc(db, 'pairs/alice_bob'), { members: ['alice', 'bob'], invitationId: 'inv0' });
    await setDoc(doc(db, 'pairs/alice_bob/messages/m1'), { senderId: 'alice', text: '안녕하세요', createdAt: new Date() });
    await setDoc(doc(db, 'invitations/inv1'), {
      fromId: 'carol', toId: 'bob', participants: ['carol', 'bob'], status: 'pending', message: '想練韓文',
    });
    await setDoc(doc(db, 'reports/r1'), { reporterId: 'alice', targetId: 'carol', status: 'open', reason: '騷擾' });
  });
});

describe('① 登入身分', () => {
  test('信箱尚未驗證的政大帳號，讀不到任何使用者資料', async () => {
    const db = env.authenticatedContext('alice', { email: 'alice@g.nccu.edu.tw', email_verified: false }).firestore();
    await assertFails(getDoc(doc(db, 'users/bob')));
  });
  test('非政大信箱（例如 Gmail）即使已驗證也讀不到', async () => {
    const db = env.authenticatedContext('eve', { email: 'eve@gmail.com', email_verified: true }).firestore();
    await assertFails(getDoc(doc(db, 'users/bob')));
  });
  test('已驗證的政大帳號可以讀別人的公開檔案', async () => {
    await assertSucceeds(getDoc(doc(as('carol'), 'users/bob')));
  });
});

describe('② 帳號權限', () => {
  test('使用者不能把自己的角色改成管理者', async () => {
    await assertFails(updateDoc(doc(as('alice'), 'users/alice'), { role: 'admin' }));
  });
  test('被停權的使用者不能自己恢復帳號', async () => {
    await assertFails(updateDoc(doc(as('dave'), 'users/dave'), { status: 'active' }));
  });
  test('管理者可以停權其他使用者', async () => {
    await assertSucceeds(updateDoc(doc(as('admin'), 'users/carol'), { status: 'suspended' }));
  });
  test('別人讀不到我的私人資料（信箱、通知）', async () => {
    await assertFails(getDoc(doc(as('bob'), 'users/alice/private/info')));
  });
});

describe('③ 聯絡方式只對語伴公開', () => {
  test('語伴可以讀到對方的聯絡方式', async () => {
    await assertSucceeds(getDoc(doc(as('alice'), 'users/bob/shared/info')));
  });
  test('不是語伴的人讀不到聯絡方式', async () => {
    await assertFails(getDoc(doc(as('carol'), 'users/bob/shared/info')));
  });
  test('封鎖之後，語伴也讀不到聯絡方式', async () => {
    await env.withSecurityRulesDisabled(ctx =>
      setDoc(doc(ctx.firestore(), 'blocks/bob_alice'), { blocker: 'bob', blocked: 'alice' }));
    await assertFails(getDoc(doc(as('alice'), 'users/bob/shared/info')));
  });
});

describe('④ 學伴邀請與配對', () => {
  const invite = (from, to, message = '一起練習吧') =>
    ({ fromId: from, toId: to, participants: [from, to], status: 'pending', message });

  test('可以送出邀請給其他使用者', async () => {
    await assertSucceeds(setDoc(doc(as('carol'), 'invitations/new'), invite('carol', 'alice')));
  });
  test('邀請訊息超過 300 字會被拒絕', async () => {
    await assertFails(setDoc(doc(as('carol'), 'invitations/new'), invite('carol', 'alice', '字'.repeat(301))));
  });
  test('被對方封鎖時不能送出邀請', async () => {
    await env.withSecurityRulesDisabled(ctx =>
      setDoc(doc(ctx.firestore(), 'blocks/alice_carol'), { blocker: 'alice', blocked: 'carol' }));
    await assertFails(setDoc(doc(as('carol'), 'invitations/new'), invite('carol', 'alice')));
  });
  test('被停權的使用者不能送出邀請', async () => {
    await assertFails(setDoc(doc(as('dave'), 'invitations/new'), invite('dave', 'alice')));
  });
  test('不是邀請雙方的人讀不到邀請內容', async () => {
    await assertFails(getDoc(doc(as('alice'), 'invitations/inv1')));
  });
  test('受邀者接受邀請時，同時建立語伴關係', async () => {
    const db = as('bob');
    const batch = writeBatch(db);
    batch.update(doc(db, 'invitations/inv1'), { status: 'accepted', updatedAt: new Date() });
    batch.set(doc(db, 'pairs/bob_carol'), { members: ['carol', 'bob'], invitationId: 'inv1' });
    await assertSucceeds(batch.commit());
  });
  test('邀請還沒被接受時，不能自己建立語伴關係', async () => {
    await assertFails(setDoc(doc(as('carol'), 'pairs/bob_carol'), { members: ['carol', 'bob'], invitationId: 'inv1' }));
  });
});

describe('⑤ 聊天與收回訊息', () => {
  test('語伴可以傳訊息給對方', async () => {
    await assertSucceeds(setDoc(doc(as('bob'), 'pairs/alice_bob/messages/m2'),
      { senderId: 'bob', text: '你好', createdAt: new Date() }));
  });
  test('不是語伴的人讀不到聊天訊息', async () => {
    await assertFails(getDoc(doc(as('carol'), 'pairs/alice_bob/messages/m1')));
  });
  test('管理者也讀不到聊天訊息', async () => {
    await assertFails(getDoc(doc(as('admin'), 'pairs/alice_bob/messages/m1')));
  });
  test('發送者可以收回自己的訊息', async () => {
    await assertSucceeds(updateDoc(doc(as('alice'), 'pairs/alice_bob/messages/m1'), { text: '', recalled: true }));
  });
  test('不能收回對方傳的訊息', async () => {
    await assertFails(updateDoc(doc(as('bob'), 'pairs/alice_bob/messages/m1'), { text: '', recalled: true }));
  });
  test('收回時不能偷改成別的內容', async () => {
    await assertFails(updateDoc(doc(as('alice'), 'pairs/alice_bob/messages/m1'), { text: '改過的話', recalled: true }));
  });
});

describe('⑥ 交流安排與檢舉', () => {
  test('會議連結不接受 http(s) 以外的網址', async () => {
    await assertFails(setDoc(doc(as('alice'), 'meetings/new'), {
      proposerId: 'alice', partnerId: 'bob', participants: ['alice', 'bob'],
      status: 'proposed', mode: '線上視訊', link: 'javascript:alert(1)',
    }));
  });
  test('一般使用者讀不到別人送出的檢舉', async () => {
    await assertFails(getDoc(doc(as('carol'), 'reports/r1')));
  });
});
