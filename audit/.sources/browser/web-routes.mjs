import { chromium } from 'playwright';
import fs from 'node:fs';
const OUT = '/workspace/chats/bac32c02aa735ab50828c314/audit/evidence/raw';
fs.mkdirSync(OUT + '/web', { recursive: true });
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox','--disable-dev-shm-usage'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const logs = [];
page.on('console', m => { if (m.type()==='error') logs.push('console: '+m.text().slice(0,250)); });
page.on('pageerror', e => logs.push('pageerror: '+e.message.slice(0,350)));
const results = [];
for (const route of ['/editor', '/survey', '/', '/customize']) {
  logs.length = 0;
  let status = 'ok';
  try {
    await page.goto('http://127.0.0.1:3400' + route, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(route === '/editor' || route === '/survey' ? 8000 : 3500);
    await page.screenshot({ path: `${OUT}/web/${route === '/' ? 'home' : route.slice(1)}.png`, fullPage: false });
    const meta = await page.evaluate(() => ({
      title: document.title,
      text: document.body.innerText.replace(/\s+/g, ' ').slice(0, 420),
      canvases: [...document.querySelectorAll('canvas')].map(c => [c.width, c.height, c.clientWidth, c.clientHeight]),
    }));
    results.push({ route, status, ...meta, errors: logs.slice() });
    console.log(route, 'title=', meta.title, 'canvases=', JSON.stringify(meta.canvases), 'errors=', logs.length);
  } catch (e) {
    results.push({ route, status: 'failed', error: String(e).slice(0,400), errors: logs.slice() });
    console.log(route, 'FAILED', e.message.slice(0,150));
  }
}
fs.writeFileSync(`${OUT}/web/routes.json`, JSON.stringify(results, null, 2));
await browser.close();
