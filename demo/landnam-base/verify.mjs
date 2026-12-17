// Browser play-through for the Landnám base-site demo.
// Usage: node demo/landnam-base/verify.mjs
// Needs a running `npm run demo:landnam` server and Playwright+Chromium in
// PLAYWRIGHT_ROOT (defaults to _hosts/pw).
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = resolve(ROOT, 'audit/evidence/landnam-base-demo');
const URL = process.env.DEMO_URL || 'http://127.0.0.1:4173/demo/landnam-base/';
const PW_ROOT = resolve(ROOT, process.env.PLAYWRIGHT_ROOT || '_hosts/pw');
const { chromium } = createRequire(pathToFileURL(resolve(PW_ROOT, 'package.json')))('playwright');

const MODES = [
  { name: 'landscape', viewport: { width: 1280, height: 800 } },
  { name: 'portrait', viewport: { width: 390, height: 844 } },
  { name: 'portrait-small', viewport: { width: 360, height: 640 } },
  { name: 'phone-landscape', viewport: { width: 844, height: 390 } },
];
const PART_ORDER = ['engine', 'fuel-tank', 'lander'];
const ROCKET_ID = 'prospector';

function assert(condition, message) {
  if (!condition) throw new Error(`ASSERT: ${message}`);
}
const near = (a, b, tolerance = 0.75) => Math.abs(a - b) <= tolerance;
function sameRect(a, b) {
  return near(a.x, b.x) && near(a.y, b.y) && near(a.width, b.width) && near(a.height, b.height);
}
function sameJson(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

async function readUi(page) {
  return page.evaluate(() => {
    const rectOf = id => {
      const element = document.getElementById(id);
      if (!element || element.hidden || element.offsetParent === null) return null;
      const r = element.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom };
    };
    return {
      viewport: { width: window.innerWidth, height: window.innerHeight },
      rects: {
        back: rectOf('back-button'),
        rollout: rectOf('rollout-button'),
        primary: rectOf('primary-button'),
        viewChip: rectOf('view-chip'),
        status: rectOf('status-panel'),
      },
      snapshot: window.__baseDemo.snapshot(),
    };
  });
}

async function shot(page, name) {
  const file = resolve(OUT, `${name}.png`);
  await page.screenshot({ path: file });
  return file;
}

async function waitFor(page, expression, label) {
  await page.waitForFunction(expression, undefined, { timeout: 8000 }).catch(() => {
    throw new Error(`timed out waiting for ${label}`);
  });
}

const evidence = { url: URL, startedAt: new Date().toISOString(), modes: {} };

// This VM has no system Chromium libraries. If the local sysroot prepared for
// verification exists, point the browser at it; normal machines need nothing.
const SYSROOT = resolve(ROOT, '_hosts/sysroot');
const launchEnv = { ...process.env };
if (existsSync(resolve(SYSROOT, 'etc/fonts/fonts.conf'))) {
  const libPath = `${SYSROOT}/usr/lib/x86_64-linux-gnu:${SYSROOT}/lib/x86_64-linux-gnu`;
  launchEnv.LD_LIBRARY_PATH = process.env.LD_LIBRARY_PATH ? `${libPath}:${process.env.LD_LIBRARY_PATH}` : libPath;
  launchEnv.FONTCONFIG_FILE = resolve(SYSROOT, 'etc/fonts/fonts.conf');
  launchEnv.FONTCONFIG_PATH = resolve(SYSROOT, 'etc/fonts');
}
const browser = await chromium.launch({ headless: true, env: launchEnv });
try {
  for (const mode of MODES) {
    mkdirSync(OUT, { recursive: true });
    const context = await browser.newContext({ viewport: mode.viewport, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const errors = [];
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    page.on('pageerror', error => errors.push(String(error)));

    await page.goto(URL, { waitUntil: 'load' });
    await waitFor(page, () => window.__baseDemoReady === true, 'demo ready');

    const steps = {};
    const ui0 = await readUi(page);
    assert(ui0.snapshot.view === 'workshop', 'starts in workshop');
    assert(ui0.snapshot.siteCreates === 1, 'site created once');
    assert(ui0.snapshot.site.seed === 12612, 'seed is 12612');
    assert(ui0.snapshot.rocket.rocketId === ROCKET_ID, 'rocket id is prospector');
    assert(ui0.snapshot.rocket.orientation === 'east', 'orientation is east');
    assert(sameJson(ui0.snapshot.rocket.fittedParts, PART_ORDER), `initial fitted parts: ${ui0.snapshot.rocket.fittedParts}`);
    assert(ui0.snapshot.site.revision === 0, 'initial site revision 0');
    assert(ui0.rects.back !== null, 'Back visible');
    assert(ui0.snapshot.overlay.backDisabled === true, 'Back disabled in workshop');
    steps.workshopBefore = ui0;
    await shot(page, `workshop-before-fit.${mode.name}`);

    // 1. Fit the booster with the primary action.
    await page.click('#primary-button');
    await waitFor(page, () => window.__baseDemo.snapshot().rocket.fittedParts.includes('booster'), 'booster fitted');
    const ui1 = await readUi(page);
    assert(ui1.snapshot.view === 'workshop', 'still in workshop after fit');
    assert(sameJson(ui1.snapshot.rocket.fittedParts, [...PART_ORDER, 'booster']), 'booster added to fitted parts');
    assert(ui1.snapshot.site.revision === 1, 'fit bumps revision to 1');
    assert(ui1.snapshot.siteCreates === 1, 'fit does not recreate site');
    assert(ui1.snapshot.overlay.primary === 'Remove booster', 'primary label switches to Remove booster');
    assert(ui1.snapshot.overlay.backDisabled === true, 'Back still disabled in workshop');
    steps.workshopAfterFit = ui1;
    await shot(page, `workshop-after-fit.${mode.name}`);

    // 2. Roll out to the launchpad.
    await page.click('#rollout-button');
    await waitFor(page, () => window.__baseDemo.snapshot().view === 'launchpad', 'launchpad view');
    const ui2 = await readUi(page);
    assert(sameJson(ui2.snapshot.site, ui1.snapshot.site), 'site snapshot is untouched by view switch');
    assert(sameJson(ui2.snapshot.rocket, ui1.snapshot.rocket), 'rocket id, orientation, parts carry over');
    assert(ui2.snapshot.siteCreates === 1, 'view switch does not recreate site');
    assert(sameJson(ui2.snapshot.terrainSamples, ui1.snapshot.terrainSamples), 'terrain samples stable');
    assert(ui2.snapshot.overlay.primary === 'Back to workshop', 'primary label Back to workshop on pad');
    assert(ui2.snapshot.overlay.rolloutHidden === true, 'Roll out hidden on pad');
    assert(ui2.snapshot.overlay.backDisabled === false, 'Back enabled on pad');
    assert(sameRect(ui2.rects.back, ui1.rects.back), `Back stays put across views: ${JSON.stringify(ui1.rects.back)} vs ${JSON.stringify(ui2.rects.back)}`);
    assert(sameRect(ui2.rects.primary, ui1.rects.primary), `primary stays put across views: ${JSON.stringify(ui1.rects.primary)} vs ${JSON.stringify(ui2.rects.primary)}`);
    steps.launchpad = ui2;
    await shot(page, `launchpad-after-fit.${mode.name}`);

    // 3. Back to workshop; the build must survive.
    await page.click('#back-button');
    await waitFor(page, () => window.__baseDemo.snapshot().view === 'workshop', 'back to workshop');
    const ui3 = await readUi(page);
    assert(sameJson(ui3.snapshot.site, ui2.snapshot.site), 'site snapshot preserved on return');
    assert(sameJson(ui3.snapshot.rocket, ui2.snapshot.rocket), 'build preserved on return');
    assert(ui3.snapshot.siteCreates === 1, 'return does not recreate site');
    assert(ui3.snapshot.site.revision === 1, 'revision unchanged by round trip');
    assert(sameRect(ui3.rects.back, ui0.rects.back), `Back back in workshop spot: ${JSON.stringify(ui0.rects.back)} vs ${JSON.stringify(ui3.rects.back)}`);
    assert(sameRect(ui3.rects.primary, ui0.rects.primary), `primary back in workshop spot: ${JSON.stringify(ui0.rects.primary)} vs ${JSON.stringify(ui3.rects.primary)}`);
    assert(sameJson(ui3.snapshot.terrainSamples, ui0.snapshot.terrainSamples), 'terrain samples stable across round trip');
    steps.workshopAfterReturn = ui3;
    await shot(page, `workshop-after-return.${mode.name}`);

    // 4. Interactive canvas: click the parts rack to remove the booster, then
    // the rocket to refit it. Hotspots come from the scene, not test geometry.
    const spots = await page.evaluate(() => window.__baseDemo.hotspots());
    const rackSpot = spots.find(spot => spot.name === 'rack');
    assert(rackSpot, 'rack hotspot is exposed');
    assert(spots.some(spot => spot.name === 'rocket'), 'rocket hotspot is exposed');
    await page.mouse.click(rackSpot.x, rackSpot.y);
    await waitFor(page, () => !window.__baseDemo.snapshot().rocket.fittedParts.includes('booster'), 'rack click removes booster');
    const removed = await readUi(page);
    assert(removed.snapshot.site.revision === 2, 'removal bumps revision to 2');
    assert(sameJson(removed.snapshot.rocket.fittedParts, PART_ORDER), 'booster removed from fitted parts');
    assert(removed.snapshot.overlay.primary === 'Fit booster', 'primary label back to Fit booster');
    const rocketSpot = (await page.evaluate(() => window.__baseDemo.hotspots())).find(spot => spot.name === 'rocket');
    assert(rocketSpot, 'rocket hotspot stays exposed after removal');
    await page.mouse.click(rocketSpot.x, rocketSpot.y);
    await waitFor(page, () => window.__baseDemo.snapshot().rocket.fittedParts.includes('booster'), 'rocket click refits booster');
    const refit = await readUi(page);
    assert(refit.snapshot.site.revision === 3, 'refit bumps revision to 3');
    assert(sameJson(refit.snapshot.rocket.fittedParts, [...PART_ORDER, 'booster']), 'booster fitted again');
    steps.canvasToggle = { removedAt: removed.snapshot, refitAt: refit.snapshot };

    // 5. Second round trip must work the same way after the canvas round trip.
    await page.click('#rollout-button');
    await waitFor(page, () => window.__baseDemo.snapshot().view === 'launchpad', 'second launchpad view');
    const ui4 = await readUi(page);
    assert(sameJson(ui4.snapshot.site, refit.snapshot.site), 'second view switch leaves site untouched');
    assert(ui4.snapshot.siteCreates === 1, 'still one site');
    assert(sameRect(ui4.rects.primary, refit.rects.primary), 'primary stays put on second switch');
    steps.launchpadSecond = ui4;
    await page.click('#primary-button');
    await waitFor(page, () => window.__baseDemo.snapshot().view === 'workshop', 'primary returns to workshop');
    const ui5 = await readUi(page);
    assert(sameJson(ui5.snapshot.rocket, ui4.snapshot.rocket), 'primary return keeps build');
    assert(sameJson(ui5.snapshot.site, ui4.snapshot.site), 'primary return keeps site');
    steps.workshopFinal = ui5;

    assert(errors.length === 0, `console errors: ${errors.join(' | ')}`);
    evidence.modes[mode.name] = {
      viewport: mode.viewport,
      stableRects: {
        backWorkshop: ui0.rects.back,
        backLaunchpad: ui2.rects.back,
        primaryWorkshop: ui0.rects.primary,
        primaryLaunchpad: ui2.rects.primary,
        primaryPortraitCheck: ui5.rects.primary,
      },
      buttonAnchors: {
        backLeft: ui0.rects.back.x,
        backTop: ui0.rects.back.y,
        primaryRight: ui0.rects.primary.right,
        primaryBottom: ui0.rects.primary.bottom,
      },
      renders: ui5.snapshot.renderCounts,
      steps,
      consoleErrors: errors,
    };
    console.log(`${mode.name}: OK (siteCreates=${ui5.snapshot.siteCreates}, revision=${ui5.snapshot.site.revision}, fitted=${ui5.snapshot.rocket.fittedParts.join(',')})`);
    await context.close();
  }
  // Narrow phone bounds: 320x568 must keep every overlay control on screen.
  {
    const context = await browser.newContext({ viewport: { width: 320, height: 568 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const errors = [];
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    page.on('pageerror', error => errors.push(String(error)));
    await page.goto(URL, { waitUntil: 'load' });
    await waitFor(page, () => window.__baseDemoReady === true, 'narrow demo ready');
    const ui = await readUi(page);
    const inBounds = rect => rect !== null && rect.x >= 0 && rect.y >= 0 && rect.right <= 320.5 && rect.bottom <= 568.5;
    for (const name of ['back', 'rollout', 'primary', 'viewChip', 'status']) {
      assert(inBounds(ui.rects[name]), `320: ${name} out of bounds ${JSON.stringify(ui.rects[name])}`);
    }
    await page.click('#rollout-button');
    await waitFor(page, () => window.__baseDemo.snapshot().view === 'launchpad', 'narrow launchpad view');
    const padUi = await readUi(page);
    for (const name of ['back', 'primary', 'viewChip', 'status']) {
      assert(inBounds(padUi.rects[name]), `320 pad: ${name} out of bounds ${JSON.stringify(padUi.rects[name])}`);
    }
    assert(padUi.snapshot.siteCreates === 1 && padUi.snapshot.rocket.rocketId === ROCKET_ID, '320: pad view state');
    assert(sameJson(padUi.snapshot.site, ui.snapshot.site), '320: pad switch keeps site');
    await page.click('#primary-button');
    await waitFor(page, () => window.__baseDemo.snapshot().view === 'workshop', 'narrow back to workshop');
    const backUi = await readUi(page);
    assert(sameJson(backUi.snapshot.site, ui.snapshot.site), '320: return keeps site');
    await shot(page, 'narrow-320x568');
    assert(errors.length === 0, `320: console errors: ${errors.join(' | ')}`);
    evidence.narrow320 = { viewport: { width: 320, height: 568 }, rects: ui.rects, padRects: padUi.rects, consoleErrors: errors };
    console.log('narrow-320x568: OK (all controls in bounds)');
    await context.close();
  }

  evidence.finishedAt = new Date().toISOString();
  evidence.ok = true;
  writeFileSync(resolve(OUT, 'evidence.json'), `${JSON.stringify(evidence, null, 2)}\n`);
  console.log(`wrote ${resolve(OUT, 'evidence.json')}`);
} finally {
  await browser.close();
}
