// 手機版截圖：用示範資料登入，逐頁截圖（iPhone 尺寸）
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { buildDemo } from '../scripts/demo-data.mjs';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = join(ROOT, 'test', 'screenshots', 'mobile');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' };
const server = createServer(async (req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '');
  const file = (!p || p === '.') ? 'index.html' : p;
  try { const body = await readFile(join(ROOT, file)); res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['iPhone 13'] });
await ctx.route('https://www.gstatic.com/firebasejs/**', async route => {
  const f = new URL(route.request().url()).pathname.split('/').pop();
  route.fulfill({ contentType: 'text/javascript', body: await readFile(join(ROOT, 'test', 'fake-firebase', f)) });
});
await ctx.route('https://lh3.googleusercontent.com/**', r => r.abort());
await ctx.route('https://fonts.googleapis.com/**', r => r.abort());
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.goto(BASE);
const demo = buildDemo();
await page.evaluate(({ docs, accounts }) => {
  localStorage.clear(); localStorage.setItem('fake-db', JSON.stringify(docs));
  const a = {}; accounts.forEach(x => { a[x.email] = { uid: x.uid, password: x.password, emailVerified: true, displayName: x.displayName }; });
  localStorage.setItem('fake-auth', JSON.stringify(a));
}, demo);
const shot = async (name, full = false) => { await page.waitForTimeout(500); await page.screenshot({ path: join(OUT, `${name}.png`), fullPage: full }); };
await page.goto(`${BASE}#/login`); await page.reload(); await page.waitForSelector('form[data-form=login]'); await shot('00-login');
await page.fill('[name=email]', '111356001@nccu.edu.tw'); await page.fill('[name=password]', 'demo123');
await page.click('form[data-form=login] button[type=submit]'); await page.waitForSelector('.sidebar');
const pages = [['01-home', '#/home'], ['02-search', '#/search'], ['03-user', '#/user/u_yuki'], ['04-invitations', '#/invitations'],
  ['05-chat-list', '#/chat'], ['06-chat', '#/chat/u_yuki'], ['07-schedule', '#/schedule'], ['08-profile', '#/profile'], ['09-settings', '#/settings']];
for (const [n, h] of pages) { await page.goto(`${BASE}${h}`); await page.waitForSelector('.main'); await shot(n); await shot(n + '-full', true); }
// 導覽
await page.goto(`${BASE}#/home`); await page.click('.me-btn'); await page.click('.me-menu [data-action=start-tour]'); await page.waitForSelector('.tour-layer');
await shot('10-tour-1'); await page.click('[data-action=tour-next]'); await shot('10-tour-2'); await page.click('[data-action=tour-next]'); await page.click('[data-action=tour-next]'); await shot('10-tour-4');
await page.click('[data-action=tour-next]'); await page.click('[data-action=tour-next]'); await shot('10-tour-6'); await page.click('[data-action=tour-skip]');
await page.click('.me-btn'); await shot('11-me-menu');
console.log('errors:', errors);
await browser.close(); server.close();
