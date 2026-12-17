import { chromium } from 'playwright';
import fs from 'node:fs';
const OUT = '/workspace/chats/bac32c02aa735ab50828c314/audit/evidence/raw';
fs.mkdirSync(OUT + '/items', { recursive: true });
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox','--disable-dev-shm-usage'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 1 });
page.on('console', m => { const t=m.text(); if (!t.startsWith('[harness] harness loaded')) console.log('CONSOLE', m.type(), t.slice(0,500)); });
page.on('pageerror', e => console.log('PAGEERROR', e.message.slice(0,800)));
await page.goto('http://127.0.0.1:4173/audit/evidence/harness/engine.html', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => window.H && document.getElementById('status').textContent === 'ready', null, { timeout: 30000 });
console.log('loaded');
async function saveItems(name, res) {
  fs.writeFileSync(`${OUT}/${name}.json`, JSON.stringify(res, (k,v) => (k==='png'?undefined:v), 2));
  for (const it of res) fs.writeFileSync(`${OUT}/items/${name}__${it.id.replace(/[^a-z0-9._-]+/gi,'_')}.png`, Buffer.from(it.png.split(',')[1],'base64'));
  console.log(name, res.length, 'items', res.map(x=>x.id).slice(0,5).join(','), '...');
}
for (const fn of ['structureSheet','landerSheet','constructionSheet','roverSheet']) {
  const res = await page.evaluate((fn) => window.H[fn](), fn);
  await saveItems(fn, res);
}
const exp = await page.evaluate(() => window.H.explorationSheet());
fs.writeFileSync(`${OUT}/explorationSheet.json`, JSON.stringify({ ...exp, items: exp.items.map(({png,...x})=>x) }, null, 2));
for (const it of exp.items) fs.writeFileSync(`${OUT}/items/explorationSheet__${it.id}.png`, Buffer.from(it.png.split(',')[1],'base64'));
console.log('explorationSheet', exp.items.length, 'stockSourceHasFactory=', exp.stockSourceHasFactory);
const base = await page.evaluate(() => window.H.baseScene());
fs.writeFileSync(`${OUT}/baseScene.json`, JSON.stringify({ ...base, hubPng: undefined, envPng: undefined, launchpadPng: undefined, portraitPng: undefined }, null, 2));
for (const k of ['hubPng','envPng','launchpadPng','portraitPng']) fs.writeFileSync(`${OUT}/base-${k.replace('Png','')}.png`, Buffer.from(base[k].split(',')[1],'base64'));
console.log('baseScene ok', JSON.stringify(base.worldCoordinates));
await browser.close();
