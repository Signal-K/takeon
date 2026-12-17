import { chromium } from 'playwright';
import fs from 'node:fs';
const OUT = '/workspace/chats/bac32c02aa735ab50828c314/audit/evidence/raw';
fs.mkdirSync(OUT + '/solar', { recursive: true });
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox','--disable-dev-shm-usage'] });
const page = await browser.newPage({ viewport: { width: 1320, height: 860 }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', m => { if (m.type()==='error') errors.push(m.text().slice(0,300)); });
page.on('pageerror', e => errors.push(e.message.slice(0,500)));
await page.goto('http://127.0.0.1:4343/', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => document.querySelectorAll('#body option').length > 0, null, { timeout: 30000 });
async function settle() {
  await page.waitForFunction(() => {
    const s = document.querySelector('#status').textContent;
    return s && !s.startsWith('Generating') && document.querySelector('#name').textContent !== 'Loading…';
  }, null, { timeout: 60000 });
  await page.waitForTimeout(350);
}
async function capture(id, view, seed) {
  await page.click(view === 'surface' ? '#surface' : '#orbit');
  await page.selectOption('#body', id);
  await page.fill('#seed', String(seed));
  await page.click('#generate');
  await settle();
  const meta = await page.evaluate(() => ({
    name: document.querySelector('#name').textContent,
    type: document.querySelector('#type').textContent,
    climate: document.querySelector('#climate').textContent,
    status: document.querySelector('#status').textContent,
    canvas: [document.querySelector('#view').width, document.querySelector('#view').height],
  }));
  meta.id = id; meta.view = view; meta.seed = seed; meta.errors = errors.slice();
  const shot = await page.locator('#view').screenshot({ path: `${OUT}/solar/${view}-${id}.png` });
  const data = await page.evaluate(() => document.querySelector('#view').toDataURL('image/png'));
  fs.writeFileSync(`${OUT}/solar/${view}-${id}-canvas.png`, Buffer.from(data.split(',')[1], 'base64'));
  console.log(view, id, seed, JSON.stringify({ name: meta.name, type: meta.type, status: meta.status.slice(0,90), canvas: meta.canvas }));
  return meta;
}
const results = [];
for (const id of ['earth', 'moon', 'mars']) results.push(await capture(id, 'orbit', 42));
await page.screenshot({ path: `${OUT}/solar/studio-mars-orbit-page.png` });
for (const id of ['moon', 'mars', 'earth']) {
  try { results.push(await capture(id, 'surface', 42)); }
  catch (e) { results.push({ id, view: 'surface', seed: 42, failed: String(e).slice(0,300), status: await page.locator('#status').innerText().catch(()=>''), errors }); console.log('surface failed', id, e.message.slice(0,120)); }
}
await page.screenshot({ path: `${OUT}/solar/studio-surface-page.png` });
fs.writeFileSync(`${OUT}/solar/results.json`, JSON.stringify(results, null, 2));
await browser.close();
