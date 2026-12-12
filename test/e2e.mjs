/**
 * 端對端測試：用假 Firebase（test/fake-firebase）取代真正的 SDK，
 * 在同一個瀏覽器開多個分頁，模擬多位使用者同時操作。
 *   node test/e2e.mjs            （需要 Playwright：npm i -D playwright）
 */
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { buildDemo } from '../scripts/demo-data.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SHOTS = join(ROOT, 'test', 'screenshots');
await mkdir(SHOTS, { recursive: true });

/* ---------- 靜態伺服器 ---------- */
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' };
const server = createServer(async (req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '');
  try {
    const file = (!p || p === '.') ? 'index.html' : p;
    const body = await readFile(join(ROOT, file));
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404); res.end();
  }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;

/* ---------- 測試工具 ---------- */
let passed = 0;
const failures = [];
async function step(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✔ ${name}`);
  } catch (e) {
    failures.push(name);
    console.log(`  ✘ ${name}\n      ${String(e.message).split('\n')[0]}`);
  }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
await context.route('https://www.gstatic.com/firebasejs/**', async route => {
  const file = new URL(route.request().url()).pathname.split('/').pop();
  route.fulfill({ contentType: 'text/javascript', body: await readFile(join(ROOT, 'test', 'fake-firebase', file)) });
});
const consoleErrors = [];

async function newPage(label) {
  const page = await context.newPage();
  page.on('pageerror', e => consoleErrors.push(`[${label}] ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(`[${label}] ${m.text()}`); });
  page.on('dialog', d => d.dismiss());
  await page.goto(BASE);
  return page;
}

async function login(page, email, pw) {
  await page.goto(`${BASE}#/login`);
  await page.fill('form[data-form="login"] [name=email]', email);
  await page.fill('form[data-form="login"] [name=password]', pw);
  await page.click('form[data-form="login"] button[type=submit]');
}
const toastText = page => page.locator('.toast').last().textContent({ timeout: 4000 });
async function expectToast(page, text) {
  await page.locator('.toast', { hasText: text }).first().waitFor({ timeout: 5000 })
    .catch(async () => { throw new Error(`沒有出現「${text}」，最後的訊息：${await toastText(page).catch(() => '無')}`); });
}

/** 快速完成首次登入設定精靈，並略過導覽 */
async function completeOnboarding(page, { native = '中文', learn = '日文', goal = '日常會話', mode = '線上視訊', slot = '1-h19' } = {}) {
  const pick = (name, value) => page.click(`form[data-form=onboarding] label:has(> input[name=${name}][value="${value}"])`);
  const next = () => page.click('form[data-form=onboarding] button[type=submit]');
  await page.waitForSelector('form[data-form=onboarding][data-step="1"]', { timeout: 5000 });
  await next();
  await page.waitForSelector('form[data-form=onboarding][data-step="2"]');
  await pick('native', native);
  await page.selectOption('select[name=learn-lang]', learn);
  await next();
  await page.waitForSelector('form[data-form=onboarding][data-step="3"]');
  await pick('goals', goal); await pick('modes', mode);
  await next();
  await page.waitForSelector('form[data-form=onboarding][data-step="4"]');
  await pick('availability', slot);
  await next();
  await page.waitForSelector('.tour-layer', { timeout: 5000 });
  await page.click('[data-action=tour-skip]');
  await page.waitForSelector('.tour-layer', { state: 'detached' });
}

/* ---------- 準備：寫入示範資料 ---------- */
const demo = buildDemo();
const setup = await context.newPage();
await setup.goto(BASE);
await setup.evaluate(({ docs, accounts }) => {
  localStorage.clear();
  localStorage.setItem('fake-db', JSON.stringify(docs));
  const auth = {};
  accounts.forEach(a => { auth[a.email] = { uid: a.uid, password: a.password, emailVerified: true, displayName: a.displayName }; });
  localStorage.setItem('fake-auth', JSON.stringify(auth));
}, demo);
await setup.close();

const NEW_EMAIL = '114306019@nccu.edu.tw';

console.log('\n① 註冊與政大信箱驗證');
const A = await newPage('A');
await step('非政大信箱無法註冊', async () => {
  await A.goto(`${BASE}#/register`);
  await A.fill('[name=name]', '申同學');
  await A.fill('form[data-form="register"] [name=email]', 'someone@gmail.com');
  await A.fill('form[data-form="register"] [name=password]', 'secret123');
  await A.fill('[name=password2]', 'secret123');
  await A.check('[name=agree]');
  await A.click('form[data-form="register"] button[type=submit]');
  const msg = await A.locator('.form-error').textContent();
  assert(msg.includes('政大信箱'), msg);
});
await step('政大信箱註冊後顯示驗證頁', async () => {
  await A.fill('form[data-form="register"] [name=email]', NEW_EMAIL);
  await A.click('form[data-form="register"] button[type=submit]');
  await A.waitForSelector('text=請驗證你的政大信箱', { timeout: 5000 });
  const mail = await A.evaluate(() => JSON.parse(localStorage.getItem('fake-mail')));
  assert(mail.some(m => m.to === '114306019@nccu.edu.tw' && m.type === 'verify'), '沒有寄出驗證信');
});
await step('未點驗證連結前無法進入系統', async () => {
  await A.click('[data-action=check-verified]');
  await expectToast(A, '尚未偵測到驗證');
  await A.reload();
  await A.waitForSelector('text=請驗證你的政大信箱');
});
await step('完成驗證後強制進入設定精靈，資料填完前不能使用其他頁面', async () => {
  await A.evaluate(email => {
    const a = JSON.parse(localStorage.getItem('fake-auth')); a[email].emailVerified = true;
    localStorage.setItem('fake-auth', JSON.stringify(a));
  }, NEW_EMAIL);
  await A.click('[data-action=check-verified]');
  await A.waitForSelector('form[data-form=onboarding][data-step="1"]', { timeout: 5000 });
  const exists = await A.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('fake-db'))).some(k => k.endsWith('/private/info') && JSON.parse(localStorage.getItem('fake-db'))[k].email === '114306019@nccu.edu.tw'));
  assert(exists, '沒有建立使用者文件');
  assert((await A.inputValue('form[data-form=onboarding] [name=name]')) === '申同學', '顯示名稱沒有預先帶入');
  await A.goto(`${BASE}#/search`);
  await A.waitForSelector('form[data-form=onboarding]');
  assert(A.url().includes('#/onboarding'), '未完成設定卻能進入搜尋頁');
});
await step('設定精靈四步驟（必填檢查、上一步保留資料），完成後進入系統', async () => {
  const pick = async (name, value) => {
    await A.click(`form[data-form=onboarding] label:has(> input[name=${name}][value="${value}"])`);
    assert(await A.isChecked(`form[data-form=onboarding] input[name=${name}][value="${value}"]`), `${name}=${value} 未勾選`);
  };
  const next = () => A.click('form[data-form=onboarding] button[type=submit]');
  await A.fill('[name=department]', '資訊管理學系 大二');
  await next();
  await A.waitForSelector('form[data-form=onboarding][data-step="2"]');
  await next();
  assert((await A.textContent('.form-error')).includes('母語'), '沒有檢查母語');
  await pick('native', '中文');
  await A.selectOption('select[name=learn-lang]', '韓文');
  await A.selectOption('select[name=learn-level]', '2');
  await next();
  await A.waitForSelector('form[data-form=onboarding][data-step="3"]');
  await A.click('[data-action=ob-back]');
  await A.waitForSelector('form[data-form=onboarding][data-step="2"]');
  assert(await A.isChecked('form[data-form=onboarding] input[name=native][value="中文"]'), '上一步後資料不見了');
  await next();
  await A.waitForSelector('form[data-form=onboarding][data-step="3"]');
  await next();
  assert((await A.textContent('.form-error')).includes('學習目標'), '沒有檢查學習目標');
  await pick('goals', '日常會話');
  await pick('modes', '校內面對面');
  await A.fill('[name=bio]', '韓文輔系，想練習韓文會話！');
  await A.fill('[name=contact]', 'LINE ID：swim_nccu');
  await next();
  await A.waitForSelector('form[data-form=onboarding][data-step="4"]');
  await A.screenshot({ path: join(SHOTS, '01-onboarding.png') });
  await next();
  assert((await A.textContent('.form-error')).includes('時段'), '沒有檢查可交流時段');
  for (const k of ['2-h13', '2-h14', '5-h9', '0-h19']) await pick('availability', k);
  await next();
  await expectToast(A, '設定完成');
  await A.waitForSelector('.sidebar');
});
await step('設定完成後自動開始導覽，聚光框依序指向各功能；看完不再自動跳出', async () => {
  await A.waitForSelector('.tour-layer.centered .tour-tip', { timeout: 5000 });
  await A.click('[data-action=tour-next]');
  await A.waitForFunction(() => document.querySelector('.tour-tip h3')?.textContent === '搜尋學伴');
  const spot = await A.locator('.tour-spot').boundingBox();
  const link = await A.locator('#side-nav a[href="#/search"]').boundingBox();
  assert(spot && link && Math.abs(spot.y - link.y) < 12, '聚光框沒有對準「搜尋學伴」');
  await A.screenshot({ path: join(SHOTS, '01-tour.png') });
  for (let i = 0; i < 6; i++) await A.click('[data-action=tour-next]');
  await A.waitForFunction(() => document.querySelector('.tour-tip h3')?.textContent === '準備好了！');
  await A.click('[data-action=tour-next]');
  await A.waitForSelector('.tour-layer', { state: 'detached' });
  await A.waitForFunction(() => Store.db.users.find(u => u.id === Store.authUser.uid)?.tourDone === true, null, { timeout: 5000 })
    .catch(() => { throw new Error('沒有記錄已看過導覽'); });
  await A.reload();
  await A.waitForSelector('.sidebar');
  await A.waitForTimeout(800);
  assert(!(await A.locator('.tour-layer').count()), '看過導覽後重新整理又跳出');
  await A.click('[data-action=start-tour]');
  await A.waitForSelector('.tour-layer');
  await A.click('[data-action=tour-skip]');
  await A.waitForSelector('.tour-layer', { state: 'detached' });
  await A.goto(`${BASE}#/profile`);
  await A.waitForSelector('form[data-form=profile]');
});

await step('時段表為一小時一格（08:00–22:00），舊資料自動換算', async () => {
  const rows = await A.locator('form[data-form=profile] table.avail tbody tr').count();
  assert(rows === 14, `時段列數 ${rows}`);
  // 拖曳選取：週四 17:00 拖到 19:00（三格），再拖回取消
  await A.locator('label.cell-edit:has(> input[value="3-h18"])').scrollIntoViewIfNeeded();
  const box = async k => (await A.locator(`label.cell-edit:has(> input[value="${k}"])`).boundingBox());
  const a = await box('3-h17'); const b = await box('3-h19');
  await A.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await A.mouse.down();
  await A.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 6 }); await A.mouse.up();
  for (const k of ['3-h17', '3-h18', '3-h19']) assert(await A.isChecked(`input[value="${k}"]`), `${k} 未選取`);
  await A.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await A.mouse.down();
  await A.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 6 }); await A.mouse.up();
  for (const k of ['3-h17', '3-h18', '3-h19']) assert(!(await A.isChecked(`input[value="${k}"]`)), `${k} 未取消`);
  // 模擬舊版兩小時一格的資料（陳怡君：週一、週三 19:00–21:00）
  await A.evaluate(() => {
    const db = JSON.parse(localStorage.getItem('fake-db'));
    db['users/u_yijun'].availability = ['0-5', '2-5'];
    localStorage.setItem('fake-db', JSON.stringify(db));
  });
  await A.reload();
  await A.waitForSelector('.sidebar');
  const conv = await A.evaluate(() => Store.db.users.find(u => u.id === 'u_yijun').availability);
  assert(JSON.stringify(conv) === JSON.stringify(['0-h19', '0-h20', '2-h19', '2-h20']), `換算結果 ${conv}`);
});

await step('上傳頭貼：自動裁成小圖，側邊欄與個人頁都更新', async () => {
  // 在瀏覽器產生一張 800×500 的 PNG 當作上傳檔
  const b64 = await A.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 800; c.height = 500;
    const x = c.getContext('2d'); x.fillStyle = '#e64980'; x.fillRect(0, 0, 800, 500); x.fillStyle = '#fff'; x.fillRect(300, 150, 200, 200);
    return c.toDataURL('image/png').split(',')[1];
  });
  await A.goto(`${BASE}#/profile`);
  await A.setInputFiles('input[data-action-change=photo-upload]', { name: 'me.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
  await expectToast(A, '頭貼已更新');
  await A.waitForSelector('.sidebar-user img.avatar');
  const photo = await A.evaluate(() => Store.db.users.find(u => u.id === Store.authUser.uid).photo);
  assert(photo.startsWith('data:image/jpeg;base64,') && photo.length < 60000, `頭貼格式或大小不對（${photo.length}）`);
  const dims = await A.evaluate(src => new Promise(r => { const i = new Image(); i.onload = () => r([i.width, i.height]); i.src = src; }), photo);
  assert(dims[0] === 192 && dims[1] === 192, `沒有裁成正方形：${dims}`);
  await A.waitForSelector('.photo-card [data-action=photo-remove]');
  await A.screenshot({ path: join(SHOTS, '11-photo.png') });
});
await step('非圖片檔會被拒絕', async () => {
  await A.setInputFiles('input[data-action-change=photo-upload]', { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
  await expectToast(A, '請選擇圖片檔');
});

console.log('\n② 搜尋與媒合');
await step('搜尋到母語韓文的金敏俊，契合度排序第一', async () => {
  await A.goto(`${BASE}#/search`);
  await A.waitForSelector('.cand');
  const first = await A.locator('.cand h3').first().textContent();
  assert(first.includes('金敏俊'), `第一位是 ${first}`);
  await A.screenshot({ path: join(SHOTS, '02-search.png') });
});
await step('搜尋按鈕可用；關鍵字可找到語言條件不符的同學', async () => {
  await A.fill('form[data-form=search] [name=keyword]', '陳怡君');
  await A.click('form[data-form=search] button[type=submit]');
  await A.waitForSelector('text=其他符合「陳怡君」的同學');
  await A.waitForSelector('.cand h3:has-text("陳怡君")');
  await A.click('[data-action=reset-search]');
  await A.waitForSelector('.cand h3:has-text("金敏俊")');
});
await step('未配對前看不到對方聯絡方式', async () => {
  await A.goto(`${BASE}#/user/u_minjun`);
  await A.waitForSelector('.profile-hero');
  const html = await A.content();
  assert(!html.includes('minjun_k'), '聯絡方式外洩');
  assert(html.includes('配對成功後才會顯示聯絡方式'), '缺少隱私提示');
});
await step('送出學伴邀請', async () => {
  await A.click('.profile-hero [data-action=open-invite]');
  await A.click('form[data-form=invite] button[type=submit]');
  await expectToast(A, '已向 金敏俊 送出');
});

console.log('\n③ 多人即時互動（另一位使用者在另一個分頁）');
const B = await newPage('B');
await login(B, '113ex004@nccu.edu.tw', 'demo123');
await B.waitForSelector('.sidebar');
await step('金敏俊登入後看到待回覆邀請', async () => {
  await B.goto(`${BASE}#/invitations`);
  await B.waitForSelector('text=申同學');
  assert(await B.locator('.inv [data-action=inv-accept]').count() === 1, '找不到接受按鈕');
});
await step('金敏俊接受邀請，A 的畫面即時更新為語伴', async () => {
  await B.click('.inv [data-action=inv-accept]');
  await expectToast(B, '配對成功');
  await A.goto(`${BASE}#/user/u_minjun`);
  await A.waitForSelector('text=我的語伴', { timeout: 5000 });
  await A.waitForSelector('text=minjun_k', { timeout: 5000 });
});
await step('主題圖庫的 120 組主題通過色彩與預覽驗證', async () => {
  await A.addScriptTag({ path: join(ROOT, 'test', 'theme-audit.js') });
  const audit = await A.evaluate(() => auditThemeTokens());
  assert(audit.themes === 120 && audit.groups.every(count => count === 30), '主題分類數量錯誤');
  assert(audit.issues.length === 0, audit.issues.join('\n'));
});
await step('日文邀請頁會翻譯介面並保留邀請原文', async () => {
  await B.goto(`${BASE}#/invitations`);
  const original = await B.locator('.inv-msg').first().textContent();
  await B.goto(`${BASE}#/settings/language`);
  await B.locator('[name=ui-locale]').selectOption('ja');
  await B.goto(`${BASE}#/invitations`);
  await B.getByText('受け取った招待', { exact: true }).waitFor();
  await B.getByText('マッチ成立', { exact: true }).first().waitFor();
  await B.getByText('交流を予定する', { exact: true }).first().waitFor();
  assert(await B.locator('.inv-msg').first().textContent() === original, '邀請原文應保留');
  await B.goto(`${BASE}#/settings/language`);
  await B.locator('[name=ui-locale]').selectOption('zh-Hant-TW');
});
await step('配對後雙方都能看到彼此聯絡方式', async () => {
  await B.goto(`${BASE}#/user/${await A.evaluate(() => Store.authUser.uid)}`);
  await B.waitForSelector('text=swim_nccu', { timeout: 5000 });
});
await step('語伴聊天：A 傳訊息，B 即時看到未讀並回覆；A 打字中也收得到', async () => {
  await A.goto(`${BASE}#/chat/u_minjun`);
  await A.waitForSelector('text=已經配對成功');
  await A.fill('form[data-form=chat] textarea', '안녕하세요！我想練韓文會話～');
  await A.press('form[data-form=chat] textarea', 'Enter');
  await A.waitForSelector('.msg.mine:has-text("안녕하세요")');
  // B：側邊欄出現未讀
  await B.goto(`${BASE}#/home`);
  await B.waitForSelector('#side-nav a[href="#/chat"] .badge', { timeout: 5000 });
  await B.click('#side-nav a[href="#/chat"]');
  await B.waitForSelector('.chat-item .dot');
  await B.click('.chat-item:has-text("申同學")');
  await B.waitForSelector('.msg.theirs:has-text("안녕하세요")');
  await B.waitForSelector('#side-nav a[href="#/chat"] .badge', { state: 'detached', timeout: 5000 });
  // A 正在輸入（輸入框有焦點、有未送出的字）時，B 回覆
  await A.fill('form[data-form=chat] textarea', '打到一半');
  await A.focus('form[data-form=chat] textarea');
  await B.fill('form[data-form=chat] textarea', '반가워요! 第一行\n第二行');
  await B.click('form[data-form=chat] button[type=submit]');
  await A.waitForSelector('.msg.theirs:has-text("반가워요")', { timeout: 5000 });
  assert((await A.inputValue('form[data-form=chat] textarea')) === '打到一半', '輸入中的文字被清掉');
  assert(await A.locator('.msg.theirs .bubble br').count() === 1, '換行沒有保留');
  await A.screenshot({ path: join(SHOTS, '08-chat.png') });
  await A.fill('form[data-form=chat] textarea', '');
});
await step('收回自己的訊息後，雙方與既有的回覆引用都只顯示已收回', async () => {
  const original = '這則測試訊息會收回';
  await A.fill('form[data-form=chat] textarea', original);
  await A.press('form[data-form=chat] textarea', 'Enter');
  const received = B.locator('.msg.theirs').filter({ hasText: original });
  await received.waitFor();
  assert(await received.locator('[data-action=recall-chat]').count() === 0, '不能收回對方的訊息');
  await received.locator('[data-action=reply-chat]').click();
  await B.fill('form[data-form=chat] textarea', '原訊息收回後保留這則回覆');
  await B.press('form[data-form=chat] textarea', 'Enter');
  await B.waitForSelector('.chat-quote');
  await A.locator('.msg.mine').filter({ hasText: original }).locator('[data-action=recall-chat]').click();
  await A.click('.modal [data-action=confirm-ok]');
  await A.waitForSelector('.msg.mine .chat-recalled');
  await B.waitForSelector('.msg.theirs .chat-recalled');
  await B.waitForSelector('.chat-quote:has-text("訊息已收回")');
  assert(await B.locator('#chat-messages').getByText(original, { exact: true }).count() === 0, '聊天中殘留原文');
});
await step('不能和非語伴聊天；HTML 不會被執行', async () => {
  await A.goto(`${BASE}#/chat/u_kevin`);
  await A.waitForSelector('text=只能和配對成功的語伴聊天');
  await A.goto(`${BASE}#/chat/u_minjun`);
  await A.fill('form[data-form=chat] textarea', '<img src=x onerror="window.__xss=1">');
  await A.press('form[data-form=chat] textarea', 'Enter');
  await A.waitForSelector('.msg.mine:has-text("<img")');
  assert(!(await A.evaluate(() => window.__xss)), '訊息中的 HTML 被執行了');
});
await step('語伴看得到對方的頭貼', async () => {
  await B.goto(`${BASE}#/chat`);
  await B.waitForSelector('.chat-item:has-text("申同學") img.avatar');
});
await step('A 提出共同時段，B 即時收到並確認', async () => {
  await A.goto(`${BASE}#/schedule`);
  const schedule = A.locator('.schedule-partner').first();
  assert(!(await schedule.locator('form[data-form=propose]').isVisible()), '語伴安排預設收合');
  await schedule.locator(':scope > summary').click();
  assert(await schedule.locator('.avail').count() === 0, '時段表應按需載入');
  await schedule.locator('.schedule-compare summary').click();
  await schedule.locator('.avail').waitFor();
  await schedule.locator('.schedule-compare summary').click();
  await schedule.locator('.proposal-extras summary').click();
  await A.waitForSelector('form[data-form=propose]');
  const start = await A.inputValue('form[data-form=propose] [name=startTime]');
  const [hour, minute] = start.split(':').map(Number);
  const end = hour * 60 + minute + 30;
  await A.fill('form[data-form=propose] [name=endTime]', `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`);
  assert(!(await A.isVisible('.proposal-time-error')), '半小時的共同空檔應可送出');
  assert(await A.isVisible('form[data-form=propose] [name=place]'), '面對面應顯示見面地點欄位');
  assert(!(await A.isVisible('form[data-form=propose] [name=link]')), '面對面不應顯示會議連結');
  await A.fill('form[data-form=propose] [name=place]', '道藩樓 1F');
  await A.fill('form[data-form=propose] [name=note]', '先韓文後中文');
  await A.click('form[data-form=propose] button[type=submit]');
  await expectToast(A, '等待對方確認');
  await B.goto(`${BASE}#/home`);
  await B.click('.home-task-list a[href="#/schedule/confirm"]');
  await B.waitForSelector('[data-action=mt-confirm]', { timeout: 5000 });
  await B.click('[data-action=mt-confirm]');
  const review = B.locator('form[data-form=meeting-response]');
  assert((await review.textContent()).includes('道藩樓 1F'), '確認前應顯示交流地點');
  await B.keyboard.press('Escape');
  await B.click('[data-action=mt-confirm]');
  await review.locator('button[type=submit]').click();
  await expectToast(B, '已確認');
  await A.waitForSelector('text=道藩樓 1F', { timeout: 5000 });
  await A.goto(`${BASE}#/home`);
  await A.waitForSelector('.home-exchanges >> text=金敏俊', { timeout: 5000 });
  await A.screenshot({ path: join(SHOTS, '03-home.png') });
});
await step('交流確認後可修改見面地點，對方即時看到', async () => {
  await A.goto(`${BASE}#/schedule`);
  await A.click('.meet [data-action=mt-edit]');
  await A.fill('form[data-form=meeting-edit] [name=place]', '綜院一樓咖啡廳');
  await A.click('form[data-form=meeting-edit] button[type=submit]');
  await expectToast(A, '已更新');
  await B.goto(`${BASE}#/schedule`);
  await B.waitForSelector('.meeting-location:has-text("綜院一樓咖啡廳")', { timeout: 5000 });
});
await step('雙方都只偏好面對面時，仍可選線上視訊並看到建立 Meet 按鈕；已確認的交流可改成線上', async () => {
  await A.goto(`${BASE}#/schedule`);
  await A.locator('.schedule-partner > summary').first().click();
  const f = A.locator('form[data-form=propose]').first();
  await f.locator('.proposal-extras summary').click();
  const opts = await f.locator('[name=mode] option').allTextContents();
  assert(opts.length === 3 && opts[0].includes('雙方都偏好') && opts.some(o => o.startsWith('線上視訊')), `選項：${opts}`);
  await f.locator('[name=mode]').selectOption('線上視訊');
  assert(await f.locator('a[href="https://meet.google.com/new"]').isVisible(), '看不到建立 Google Meet 按鈕');
  // 把已確認的面對面交流改成線上，並附上連結；對方即時看到加入會議
  await A.locator('.meet [data-action=mt-edit]').first().click();
  await A.selectOption('form[data-form=meeting-edit] [name=mode]', '線上視訊');
  await A.fill('form[data-form=meeting-edit] [name=link]', 'https://meet.google.com/xyz-abcd-efg');
  await A.click('form[data-form=meeting-edit] button[type=submit]');
  await expectToast(A, '已更新');
  await B.goto(`${BASE}#/schedule`);
  await B.waitForSelector('.meet a[href="https://meet.google.com/xyz-abcd-efg"]', { timeout: 5000 });
});
await step('線上視訊：可貼 Meet 連結（拒絕不合法網址），確認後出現「加入會議」', async () => {
  const M = await newPage('M2');
  await login(M, '111356001@nccu.edu.tw', 'demo123');
  await M.waitForSelector('.sidebar');
  await M.goto(`${BASE}#/schedule`);
  const schedule = M.locator('.schedule-partner:has-text("佐藤 由紀")');
  await schedule.locator(':scope > summary').click();
  const f = schedule.locator('form[data-form=propose]');
  await f.locator('.proposal-extras summary').click();
  await f.locator('[name=mode]').selectOption('線上視訊');
  assert(await f.locator('[name=link]').isVisible(), '線上應顯示會議連結欄位');
  assert(await f.locator('a[href="https://meet.google.com/new"]').count() === 1, '缺少建立 Google Meet 按鈕');
  await f.locator('[name=link]').fill('javascript:alert(1)');
  await f.locator('button[type=submit]').click();
  assert((await f.locator('.form-error').textContent()).includes('格式不正確'), '沒有擋下不合法網址');
  await f.locator('[name=link]').fill('https://meet.google.com/abc-defg-hij');
  await f.locator('button[type=submit]').click();
  await expectToast(M, '等待對方確認');
  await M.waitForSelector('.meet a[href="https://meet.google.com/abc-defg-hij"]', { timeout: 5000 });
  // 示範資料：王小明與由紀過去 3 週每週都有交流 → 🔥3；本週還沒交流 → 首頁提醒
  await M.goto(`${BASE}#/progress`);
  await M.waitForSelector('.streak-list .list-item:has-text("佐藤 由紀") .streak:has-text("3")');
  assert((await M.locator('.progress-stats b').nth(3).textContent()).includes('3'), '最長連續週數應為 3');
  await M.screenshot({ path: join(SHOTS, '15-progress.png'), fullPage: true });
  await M.goto(`${BASE}#/home`);
  await M.waitForSelector('text=這週還沒跟 佐藤 由紀 交流');
  // 由紀確認後，首頁「即將進行的交流」出現加入會議
  const Y = await newPage('Y');
  await login(Y, '113ex001@nccu.edu.tw', 'demo123');
  await Y.waitForSelector('.sidebar');
  await Y.goto(`${BASE}#/schedule`);
  await Y.locator('.meet:has(a[href="https://meet.google.com/abc-defg-hij"]) [data-action=mt-confirm]').click();
  await Y.click('form[data-form=meeting-response] button[type=submit]');
  await expectToast(Y, '已確認');
  await Y.goto(`${BASE}#/home`);
  await Y.waitForSelector('.list-item a[href="https://meet.google.com/abc-defg-hij"]');
  await Y.screenshot({ path: join(SHOTS, '10-home-meet.png') });
  await M.close(); await Y.close();
});
console.log('\n③-2 交流模式（雙語輪替計時器＋破冰話題，雙方同步）');
let sessionUrl = '';
await step('已確認的交流有「開始交流」，預設先說對方母語（韓文）再說我的母語（中文）', async () => {
  await A.goto(`${BASE}#/schedule`);
  const btn = A.locator('.meet .session-start-btn').first();
  await btn.waitFor();
  sessionUrl = await btn.getAttribute('href');
  await btn.click();
  await A.waitForSelector('form[data-form=session-start]');
  assert((await A.inputValue('[name=lang0]')) === '韓文' && (await A.inputValue('[name=lang1]')) === '中文', '預設語言順序錯誤');
  await A.selectOption('[name=minutes]', '5');
  await A.screenshot({ path: join(SHOTS, '12-session-setup.png') });
});
await step('開始後雙方畫面同步：計時、目前語言與話題相同', async () => {
  await A.click('form[data-form=session-start] button[type=submit]');
  await A.waitForSelector('#session-time');
  assert((await A.textContent('#session-lang')).includes('韓文'), '目前語言應為韓文');
  await B.goto(`${BASE}${sessionUrl}`);
  await B.waitForSelector('#session-time', { timeout: 5000 });
  assert((await B.textContent('#session-lang')).includes('韓文'), 'B 的目前語言應為韓文');
  const [ta, tb] = [await A.textContent('.topic-zh'), await B.textContent('.topic-zh')];
  assert(ta === tb, `話題不同步：${ta} / ${tb}`);
  const t1 = await A.textContent('#session-time');
  await A.waitForTimeout(1300);
  assert((await A.textContent('#session-time')) !== t1, '倒數沒有在跑');
  const sa = await A.textContent('#session-time'); const sb = await B.textContent('#session-time');
  const sec = s => Number(s.split(':')[0]) * 60 + Number(s.split(':')[1]);
  assert(Math.abs(sec(sa) - sec(sb)) <= 1, `雙方時間不一致：${sa} / ${sb}`);
  await A.screenshot({ path: join(SHOTS, '13-session-live.png') });
});
await step('B 換話題，A 立即看到；換下一個語言後雙方都變成中文', async () => {
  const before = await A.textContent('.topic-zh');
  await B.click('[data-action=session-topic]');
  await A.waitForFunction(b => document.querySelector('.topic-zh')?.textContent !== b, before, { timeout: 5000 });
  await A.click('[data-action=session-skip]');
  await A.waitForFunction(() => document.querySelector('#session-lang')?.textContent.includes('中文'), null, { timeout: 5000 });
  await B.waitForFunction(() => document.querySelector('#session-lang')?.textContent.includes('中文'), null, { timeout: 5000 });
  assert((await B.textContent('#session-round')).includes('第 2 輪'), '輪次沒有更新');
});
await step('暫停會同步，結束後雙方都看到交流總結', async () => {
  await B.click('[data-action=session-pause]');
  await A.waitForSelector('text=已暫停', { timeout: 5000 });
  const p1 = await A.textContent('#session-time');
  await A.waitForTimeout(1200);
  assert((await A.textContent('#session-time')) === p1, '暫停後仍在倒數');
  await A.click('[data-action=session-end]');
  await A.click('[data-action=confirm-ok]');
  await A.waitForSelector('text=交流完成', { timeout: 5000 });
  await B.waitForSelector('text=交流完成', { timeout: 5000 });
  assert((await B.locator('.summary-topics li').count()) === 2, '總結的話題數應為 2');
  const stats = await B.locator('.summary-stats b').allTextContents();
  const sec = s => Number(s.split(':')[0]) * 60 + Number(s.split(':')[1]);
  assert(sec(stats[0]) < 30 && sec(stats[1]) < 30, `跳過的時間不應算進說話時間：${stats}`);
  await B.screenshot({ path: join(SHOTS, '14-session-summary.png') });
});
await step('交流總結可一鍵「下週同一時間再約」，對方收到待確認', async () => {
  await B.click('[data-action=session-again]');
  await expectToast(B, '已提出下週同一時間');
  await B.waitForSelector('text=已約好下週');
  await A.goto(`${BASE}#/schedule`);
  await A.waitForSelector('.meet [data-action=mt-confirm]', { timeout: 5000 });
});
await step('學習歷程：記錄交流次數、各語言說話時間、徽章；聊天列表顯示 🔥 連續週數', async () => {
  await A.goto(`${BASE}#/progress`);
  await A.waitForSelector('text=我的語言學習歷程');
  const first = await A.locator('.progress-stats b').first().textContent();
  assert(parseInt(first, 10) === 1, `完成的交流應為 1，實際 ${first}`);
  assert(await A.locator('.lang-bar-row').count() === 2, '應顯示韓文與中文的說話時間');
  assert(await A.locator('.milestone.got:has-text("第一次交流")').count() === 1, '應取得「第一次交流」徽章');
  await A.goto(`${BASE}#/chat`);
  await A.waitForSelector('.chat-item:has-text("金敏俊") .streak');
});
await step('隱私：關閉公開系所後，非語伴看不到；語伴仍看得到', async () => {
  await A.goto(`${BASE}#/settings/privacy`);
  await A.click('form[data-form=privacy] label:has(> input[name=showDepartment])');
  assert(!(await A.isChecked('form[data-form=privacy] [name=showDepartment]')), '未取消勾選');
  await A.click('form[data-form=privacy] button[type=submit]');
  await expectToast(A, '隱私設定已更新');
  const uidA = await A.evaluate(() => Store.authUser.uid);
  const pub = await A.evaluate(id => JSON.parse(localStorage.getItem('fake-db'))[`users/${id}`].department, uidA);
  assert(pub === '', `公開檔案仍有系所：${pub}`);
  // 系所設為不公開後，連語伴也看不到（設定說明：只有自己看得到）；聯絡方式語伴仍看得到
  await B.goto(`${BASE}#/user/${uidA}`);
  await B.waitForSelector('text=系所未公開');
  await B.waitForSelector('text=swim_nccu');
});

console.log('\n④ 檢舉、封鎖與管理者');
await step('A 檢舉並封鎖 Kevin，Kevin 從搜尋結果消失', async () => {
  await A.goto(`${BASE}#/user/u_kevin`);
  await A.waitForSelector('.profile-hero');
  await A.click('[data-action=open-report]');
  await A.selectOption('form[data-form=report] [name=reason]', '廣告或詐騙');
  await A.fill('form[data-form=report] [name=detail]', '一直推銷投資群組');
  await A.check('form[data-form=report] [name=alsoBlock]');
  await A.click('form[data-form=report] button[type=submit]');
  await expectToast(A, '已送出檢舉');
  const db = await A.evaluate(() => JSON.parse(localStorage.getItem('fake-db')));
  assert(db[`blocks/${await A.evaluate(() => Store.authUser.uid)}_u_kevin`], '沒有建立封鎖紀錄');
});
const K = await newPage('K');
await login(K, '113ex009@nccu.edu.tw', 'demo123');
await K.waitForSelector('.sidebar');
await step('被封鎖的 Kevin 搜尋不到 A', async () => {
  await K.goto(`${BASE}#/search`);
  await K.waitForSelector('#search-results');
  assert(!(await K.content()).includes('申同學'), 'Kevin 仍看得到 A');
});
await step('非交流雙方打開交流模式網址會被擋下', async () => {
  await K.goto(`${BASE}${sessionUrl}`);
  await K.waitForSelector('text=找不到這次交流');
});
const C = await newPage('C');
await login(C, 'admin@nccu.edu.tw', 'admin123');
await step('管理者看到 3 筆待處理檢舉', async () => {
  await C.waitForSelector('text=檢舉處理');
  await C.waitForSelector('.inv');
  const n = await C.locator('.inv [data-act=suspend]').count();
  assert(n === 3, `待處理數 ${n}`);
  await C.screenshot({ path: join(SHOTS, '04-admin.png') });
});
await step('管理者對其中一筆發出警告，被檢舉者首頁收到通知', async () => {
  // 先建立一筆檢舉金敏俊的紀錄，再警告
  await B.evaluate(() => Store.report('u_ming', '其他', '測試警告'));
  await C.waitForSelector('text=被檢舉：王小明', { timeout: 5000 });
  await C.locator('.inv:has-text("被檢舉：王小明") [data-act=warn]').click();
  await expectToast(C, '已處理');
  const M = await newPage('M');
  await login(M, '111356001@nccu.edu.tw', 'demo123');
  await M.waitForSelector('text=平台通知', { timeout: 5000 });
  await M.click('[data-action=notice-dismiss]');
  await M.waitForSelector('text=平台通知', { state: 'detached', timeout: 5000 });
  await M.close();
});
await step('管理者停權 Kevin，其他待處理檢舉併案結案', async () => {
  await C.goto(`${BASE}#/admin`);
  await C.locator('.inv:has-text("被檢舉：Kevin Lee") [data-act=suspend]').first().click();
  await C.click('[data-action=confirm-ok]');
  await expectToast(C, '已處理');
  await C.waitForFunction(() => document.querySelectorAll('.inv [data-act=suspend]').length === 0, null, { timeout: 5000 });
});
await step('Kevin 的畫面立即被登出並顯示停權訊息', async () => {
  await K.waitForSelector('form[data-form=login]', { timeout: 5000 });
  await K.waitForSelector('text=已被平台停權', { timeout: 5000 });
});
await step('管理者可移除不當頭貼', async () => {
  await C.goto(`${BASE}#/admin/accounts`);
  await C.locator('tr:has-text("申同學") [data-action=admin-remove-photo]').click();
  await C.click('[data-action=confirm-ok]');
  await expectToast(C, '已移除頭貼');
  const photo = await C.evaluate(() => Store.db.users.find(u => u.name === '申同學').photo);
  assert(photo === '', '頭貼沒有被移除');
});
await step('管理者帳號管理頁可看到信箱並恢復帳號', async () => {
  await C.goto(`${BASE}#/admin/accounts`);
  await C.waitForSelector('text=113ex009@nccu.edu.tw');
  await C.locator('tr:has-text("Kevin Lee") [data-action=acct-toggle]').click();
  await expectToast(C, '已恢復');
});

console.log('\n⑤ 登入頁：政大 Google 帳號與曾經登入的帳號');
const G = await newPage('G');
await step('登入頁有品牌主視覺、Google 登入與曾經登入的帳號', async () => {
  await G.goto(`${BASE}#/login`);
  await G.waitForSelector('.auth-hero .hero-brand');
  await G.waitForSelector('[data-action=google-login]');
  const saved = await G.locator('.saved-acc small').allTextContents();
  assert(saved.includes('113ex004@nccu.edu.tw') && saved.includes('admin@nccu.edu.tw'), `曾經登入：${saved}`);
  await G.screenshot({ path: join(SHOTS, '06-login.png'), fullPage: true });
  await G.setViewportSize({ width: 390, height: 844 });
  await G.screenshot({ path: join(SHOTS, '07-login-mobile.png'), fullPage: true });
  await G.setViewportSize({ width: 1280, height: 860 });
});
await step('非政大 Google 帳號會被拒絕', async () => {
  await G.evaluate(() => { window.__fakeGoogle = { email: 'someone@gmail.com', name: '外校' }; });
  await G.click('[data-action=google-login]');
  await expectToast(G, '請使用政大 Google 帳號');
  await G.waitForSelector('[data-action=google-login]');
});
await step('政大 Google 帳號免驗證信直接進入系統，且只限政大網域', async () => {
  await G.evaluate(() => { window.__fakeGoogle = { email: '114306064@g.nccu.edu.tw', name: '陳同學' }; });
  await G.click('[data-action=google-login]');
  await completeOnboarding(G);
  await G.waitForSelector('.sidebar', { timeout: 5000 });
  assert((await G.evaluate(() => window.__lastGoogleParams.hd)) === 'g.nccu.edu.tw', '沒有限制網域');
  await G.goto(`${BASE}#/settings/account`);
  await G.waitForSelector('text=不需要在這裡設定');
});
await step('Google 帳號可一鍵使用 Google 頭貼，也可移除', async () => {
  await G.goto(`${BASE}#/profile`);
  await G.click('[data-action=photo-google]');
  await expectToast(G, '已換成 Google 頭貼');
  await G.waitForSelector('.sidebar-user img.avatar[src="https://lh3.googleusercontent.com/a/fake-photo"]');
  await G.click('[data-action=photo-remove]');
  await expectToast(G, '已移除頭貼');
  await G.waitForSelector('.sidebar-user span.avatar');
});
await step('點選曾經登入的 Google 帳號可直接再登入', async () => {
  await G.click('[data-action=logout]');
  await G.waitForSelector('.saved-acc');
  await G.locator('.saved-acc:has-text("114306064@g.nccu.edu.tw")').click();
  await G.waitForSelector('.sidebar', { timeout: 5000 });
  assert((await G.evaluate(() => window.__lastGoogleParams.login_hint)) === '114306064@g.nccu.edu.tw', '沒有帶入帳號提示');
});
await step('點選曾經登入的信箱帳號會帶入信箱；可從裝置移除', async () => {
  await G.click('[data-action=logout]');
  await G.waitForSelector('.saved-acc');
  const acc = G.locator('.saved-acc[data-google=""]').first();
  const email = await acc.getAttribute('data-email');
  await acc.click();
  assert((await G.inputValue('form[data-form=login] [name=email]')) === email, '沒有帶入信箱');
  await G.locator(`li:has(.saved-acc[data-email="${email}"]) [data-action=saved-remove]`).click();
  await G.reload();
  await G.waitForSelector('.saved-acc');
  assert(!(await G.locator(`.saved-acc[data-email="${email}"]`).count()), '沒有移除');
  await G.close();
});

console.log('\n⑥ 其他');
await step('變更密碼後可用新密碼登入', async () => {
  await A.goto(`${BASE}#/settings/account`);
  await A.fill('form[data-form=password] [name=current]', 'secret123');
  await A.fill('form[data-form=password] [name=next]', 'newpass456');
  await A.fill('form[data-form=password] [name=next2]', 'newpass456');
  await A.click('form[data-form=password] button[type=submit]');
  await expectToast(A, '密碼已更新');
  await A.click('[data-action=logout]');
  await login(A, NEW_EMAIL, 'secret123');
  assert((await A.locator('.form-error').textContent()).includes('錯誤'), '舊密碼仍可登入');
  await login(A, NEW_EMAIL, 'newpass456');
  await A.waitForSelector('.sidebar');
});
await step('忘記密碼寄出重設信', async () => {
  const P = await newPage('P');
  await P.goto(`${BASE}#/forgot`);
  await P.fill('form[data-form=forgot] [name=email]', NEW_EMAIL);
  await P.click('form[data-form=forgot] button[type=submit]');
  await expectToast(P, '重設密碼的連結已寄出');
  const mail = await P.evaluate(() => JSON.parse(localStorage.getItem('fake-mail')));
  assert(mail.some(m => m.type === 'reset'), '沒有寄出重設信');
  await P.close();
});
await step('沒有權限讀取時（模擬規則擋下）畫面不會壞掉', async () => {
  const uidA = await A.evaluate(() => Store.authUser.uid);
  await B.evaluate(id => { window.__fakeDeny = (op, path) => op === 'read' && path === `users/${id}/shared/info`; }, uidA);
  await B.reload();
  await B.waitForSelector('.sidebar');
  await B.goto(`${BASE}#/schedule`);
  await B.waitForSelector('text=申同學');
});
await step('手機版版面可正常顯示', async () => {
  await A.setViewportSize({ width: 390, height: 844 });
  await A.goto(`${BASE}#/search`);
  await A.waitForSelector('.cand');
  await A.screenshot({ path: join(SHOTS, '05-mobile.png') });
  await A.goto(`${BASE}#/chat/u_minjun`);
  await A.waitForSelector('.msg');
  await A.screenshot({ path: join(SHOTS, '09-chat-mobile.png') });
});
await step('手機版：底部分頁列可切換頁面，右上角頭像選單有語言檔案、設定、導覽、登出', async () => {
  assert(await A.isVisible('#tabbar'), '看不到底部分頁列');
  assert(!(await A.isVisible('#side-nav')), '手機版不應顯示側邊導覽');
  for (const [route, label] of [['schedule', '交流'], ['invitations', '邀請'], ['search', '搜尋']]) {
    await A.click(`#tabbar a[href="#/${route}"]`);
    await A.waitForSelector(`#tabbar a.active[href="#/${route}"]`);
    assert((await A.textContent(`#tabbar a[href="#/${route}"]`)).includes(label), `分頁「${label}」名稱錯誤`);
  }
  await A.click('.me-btn');
  await A.waitForSelector('.me-menu');
  await A.click('.me-menu a[href="#/profile"]');
  await A.waitForSelector('form[data-form=profile]');
  assert(!(await A.locator('.me-menu').count()), '點選後選單沒有關閉');
  await A.click('.me-btn');
  await A.click('.me-menu [data-action=start-tour]');
  await A.waitForSelector('.tour-layer');
  await A.click('[data-action=tour-next]');
  const spot = await A.locator('.tour-spot').boundingBox();
  const tab = await A.locator('#tabbar a[href="#/search"]').boundingBox();
  assert(spot && tab && Math.abs(spot.y - tab.y) < 12, '手機版導覽沒有指向底部的「搜尋」');
  await A.click('[data-action=tour-skip]');
  await A.setViewportSize({ width: 1280, height: 860 });
});

const realErrors = consoleErrors.filter(e => !e.includes('讀取失敗') && !e.includes('permission-denied') && !e.includes('invalid-credential') && !e.includes('請使用政大') && !e.includes('Failed to load resource'));
await step('過程中沒有 JavaScript 錯誤', async () => {
  assert(!realErrors.length, realErrors.join('\n'));
});

console.log(`\n結果：${passed} 通過、${failures.length} 失敗`);
await browser.close();
server.close();
process.exit(failures.length ? 1 : 0);
