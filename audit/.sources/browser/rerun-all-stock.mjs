import { chromium } from 'playwright';
import fs from 'node:fs';
const OUT = '/workspace/chats/bac32c02aa735ab50828c314/audit/evidence/raw';
fs.mkdirSync(OUT + '/items', { recursive: true });
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--enable-features=WebAssemblyUnlimitedSyncCompilation'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 1 });
page.on('console', m => { const t=m.text(); if (!t.startsWith('[harness]')) console.log('CONSOLE', m.type(), t.slice(0,500)); });
page.on('pageerror', e => console.log('PAGEERROR', e.message.slice(0,800)));
await page.goto('http://127.0.0.1:4173/audit/evidence/harness/engine.html', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => window.H && document.getElementById('status').textContent === 'ready', null, { timeout: 30000 });
async function saveItems(name, res) {
  fs.writeFileSync(`${OUT}/${name}.json`, JSON.stringify(res, (k,v) => (k==='png'?undefined:v), 2));
  for (const it of res) fs.writeFileSync(`${OUT}/items/${name}__${it.id.replace(/[^a-z0-9._-]+/gi,'_')}.png`, Buffer.from(it.png.split(',')[1],'base64'));
  console.log(name, res.length);
}
for (const fn of ['structureSheet','landerSheet','constructionSheet','roverSheet']) await saveItems(fn, await page.evaluate((fn) => window.H[fn](), fn));
fs.writeFileSync(`${OUT}/catalog.json`, JSON.stringify(await page.evaluate(() => window.H.catalog()), null, 2));
console.log('catalog saved');
const fp = await page.evaluate(() => window.H.fieldPair());
fs.writeFileSync(`${OUT}/fieldPair.json`, JSON.stringify({ ...fp, isoPng: undefined, flatPng: undefined, flatWholePng: undefined }, null, 2));
for (const k of ['isoPng','flatPng','flatWholePng']) fs.writeFileSync(`${OUT}/field-${k.replace('Png','')}.png`, Buffer.from(fp[k].split(',')[1],'base64'));
console.log('fieldPair survives=', fp.survives, 'built=', fp.built.length, 'failed=', JSON.stringify(fp.failed), 'kinds=', JSON.stringify(fp.snapshotEntityKindsAfter), 'source=', fp.source);
const ls = await page.evaluate(() => window.H.landingSurfaces());
fs.writeFileSync(`${OUT}/landingSurfaces.json`, JSON.stringify(ls.map(({png,...x})=>x), null, 2));
for (const it of ls) fs.writeFileSync(`${OUT}/landing-${it.id}.png`, Buffer.from(it.png.split(',')[1],'base64'));
console.log('landing', ls.map(x=>x.id).join(','));
await browser.close();
