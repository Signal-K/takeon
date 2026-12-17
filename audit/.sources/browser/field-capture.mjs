import { chromium } from 'playwright';
import fs from 'node:fs';
const OUT = '/workspace/chats/bac32c02aa735ab50828c314/audit/evidence/raw';
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--enable-features=WebAssemblyUnlimitedSyncCompilation'] });
const page = await browser.newPage({ viewport: { width: 1700, height: 1200 }, deviceScaleFactor: 1 });
page.on('console', m => console.log('CONSOLE', m.type(), m.text().slice(0,400)));
page.on('pageerror', e => console.log('PAGEERROR', e.message.slice(0,700)));
await page.goto('http://127.0.0.1:4173/audit/evidence/harness/field.html', { waitUntil: 'load', timeout: 60000 });
try {
  await page.waitForFunction(() => window.fieldReady || window.fieldError, null, { timeout: 45000 });
} catch (e) { console.log('wait failed'); }
await page.waitForTimeout(2000);
const st = await page.evaluate(() => ({ ready: !!window.fieldReady, error: window.fieldError || null, status: document.getElementById('status').textContent }));
console.log('STATE', JSON.stringify(st).slice(0,600));
await page.locator('#field-surface').screenshot({ path: `${OUT}/field3d-surface.png` });
await page.locator('#field-orbit').screenshot({ path: `${OUT}/field3d-orbit.png` });
fs.writeFileSync(`${OUT}/fieldScene.json`, JSON.stringify(st, null, 2));
await browser.close();
