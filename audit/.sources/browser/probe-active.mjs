import { chromium } from 'playwright';
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox','--disable-dev-shm-usage','--enable-features=WebAssemblyUnlimitedSyncCompilation'] });
const page = await browser.newPage();
page.on('console', m => console.log('CONSOLE', m.type(), m.text().slice(0,300)));
page.on('pageerror', e => console.log('PAGEERROR', e.message.slice(0,500)));
await page.goto('http://127.0.0.1:4173/audit/evidence/harness/engine.html', { waitUntil: 'load', timeout: 60000 });
const res = await page.evaluate(async () => {
  try {
    const E = await import('/audit/.sources/unpacked/takeon-engine-0.3.0-solar.1/package/dist/index.js');
    return { keys: Object.keys(E).length, preloadCore: typeof E.preloadCore, createRoverGame: typeof E.createRoverGame, deploy: typeof E.startRoverDeploy, explo: typeof E.explorationRoverPart, flat: typeof E.FlatRenderer };
  } catch (e) { return { error: String(e && e.stack || e) }; }
});
console.log(JSON.stringify(res));
await browser.close();
