import { chromium } from 'playwright';
import fs from 'node:fs';
const OUT = '/workspace/chats/bac32c02aa735ab50828c314/audit/evidence/raw';
const names = process.argv.slice(2);
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox','--disable-dev-shm-usage'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 1 });
page.on('pageerror', e => console.log('PAGEERROR', e.message.slice(0,500)));
await page.goto('http://127.0.0.1:4173/audit/evidence/harness/engine.html', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => window.H && document.getElementById('status').textContent === 'ready', null, { timeout: 30000 });
for (const name of names) {
  const res = await page.evaluate((fn) => window.H[fn](), name);
  const list = Array.isArray(res) ? res : res.items;
  fs.writeFileSync(`${OUT}/${name}.json`, JSON.stringify(res, (k,v) => (k==='png'?undefined:v), 2));
  for (const it of list) fs.writeFileSync(`${OUT}/items/${name}__${it.id.replace(/[^a-z0-9._-]+/gi,'_')}.png`, Buffer.from(it.png.split(',')[1],'base64'));
  console.log(name, list.length);
}
await browser.close();
