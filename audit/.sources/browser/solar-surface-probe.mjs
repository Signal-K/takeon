import { chromium } from 'playwright';
const OUT = '/workspace/chats/bac32c02aa735ab50828c314/audit/evidence/raw/solar';
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox','--disable-dev-shm-usage'] });
const page = await browser.newPage({ viewport: { width: 1320, height: 860 }, deviceScaleFactor: 1 });
await page.goto('http://127.0.0.1:4343/', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => document.querySelectorAll('#body option').length > 0, null, { timeout: 30000 });
async function settle() { await page.waitForFunction(() => { const s=document.querySelector('#status').textContent; return s && !s.startsWith('Generating') && document.querySelector('#name').textContent!=='Loading…'; }, null, {timeout:60000}); await page.waitForTimeout(250); }
await page.click('#surface');
await page.selectOption('#body','mars');
await page.fill('#seed','42');
await page.click('#generate');
await settle();
const box = await page.locator('#view').boundingBox();
// drag upward to increase |rotation[1]| toward grazing view
await page.mouse.move(box.x + box.width/2, box.y + box.height/2);
await page.mouse.down();
await page.mouse.move(box.x + box.width/2 + 40, box.y + box.height/2 - 110, { steps: 10 });
await page.mouse.up();
await page.waitForTimeout(300);
await page.locator('#view').screenshot({ path: `${OUT}/surface-mars-grazing.png` });
// Moon too
await page.selectOption('#body','moon');
await page.click('#generate');
await settle();
await page.mouse.move(box.x + box.width/2, box.y + box.height/2);
await page.mouse.down();
await page.mouse.move(box.x + box.width/2 - 30, box.y + box.height/2 - 110, { steps: 10 });
await page.mouse.up();
await page.waitForTimeout(300);
await page.locator('#view').screenshot({ path: `${OUT}/surface-moon-grazing.png` });
await browser.close();
