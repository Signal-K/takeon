import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

const ROOT = process.env.ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const OUT = `${ROOT}/audit/evidence/raw/landnam`;
fs.mkdirSync(OUT, { recursive: true });

// Built and served with:
//   NEXT_PUBLIC_TAKEON_SOLAR_PREVIEW=1 NEXT_PUBLIC_LANDNAM_ENV=staging
//   NEXT_PUBLIC_LANDNAM_STAGE_GUEST_ENABLED=true
// Opened on the staging hostname with the stage-guest flag so the account-free outpost save
// uses Landnám's own GuestSolarFieldSync instead of PocketBase.
const BASE = 'http://staging.playlandnam.space:3001';
const LANDNAM = `${ROOT}/audit/.sources/planet-hunters-experiment-1`;
const LAUNCH_ARGS = [
  '--no-sandbox',
  '--disable-dev-shm-usage',
  '--enable-features=WebAssemblyUnlimitedSyncCompilation',
  '--host-resolver-rules=MAP staging.playlandnam.space 127.0.0.1',
];
const date = new Date().toISOString();
const git = (cwd, cmd) => {
  try { return execSync(`git -c safe.directory='*' ${cmd}`, { cwd, encoding: 'utf8' }).trim(); } catch { return null; }
};

const browser = await chromium.launch({ headless: true, args: LAUNCH_ARGS });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
await ctx.addInitScript(() => {
  try { localStorage.setItem('landnam-stage-guest-mode-v1', 'active'); } catch {}
});
const page = await ctx.newPage();
let logs = [];
let pageErrors = [];
page.on('console', m => { if (m.type() === 'error') logs.push(m.text().slice(0, 300)); });
page.on('pageerror', e => pageErrors.push(e.message.slice(0, 400)));

const results = [];
const snapshot = async (id, extra = {}, opts = {}) => {
  const meta = await page.evaluate(() => {
    const solarStorage = {};
    for (const k of Object.keys(localStorage)) {
      if (!k.includes('solar') && !k.includes('landnam-stage-guest')) continue;
      const raw = localStorage.getItem(k);
      try {
        const v = JSON.parse(raw);
        if (v && typeof v === 'object' && v.missions) {
          solarStorage[k] = {
            missions: Object.fromEntries(Object.entries(v.missions).map(([mid, m]) => {
              let core = null;
              try {
                const cs = JSON.parse(m.coreSnapshot);
                core = {
                  bodyId: cs.config?.body?.id ?? null,
                  seed: cs.config?.body?.seed ?? null,
                  dem: cs.config?.body?.dem ?? null,
                  demSize: cs.config?.body?.coreDEM?.size ?? null,
                  landnamTerrain: cs.landnamTerrain ? { bodyId: cs.landnamTerrain.bodyId, zone: cs.landnamTerrain.zone, seed: cs.landnamTerrain.seed } : null,
                };
              } catch {}
              return [mid, { id: m.id ?? null, bodyId: m.bodyId ?? null, seed: m.seed ?? null, core }];
            })),
          };
        } else solarStorage[k] = typeof v === 'string' ? v.slice(0, 120) : v;
      } catch { solarStorage[k] = String(raw).slice(0, 120); }
    }
    return {
      url: location.href,
      title: document.title,
      stageScreen: document.querySelector('main.game-stage')?.getAttribute('data-stage-screen') ?? null,
      sceneRendered: document.querySelector('[data-scene-rendered]')?.getAttribute('data-scene-rendered') ?? null,
      text: document.body.innerText.replace(/\s+/g, ' ').trim().slice(0, 900),
      canvases: [...document.querySelectorAll('canvas')].map(c => [c.width, c.height, c.clientWidth, c.clientHeight]),
      testids: [...document.querySelectorAll('[data-testid]')].map(e => e.getAttribute('data-testid')),
      guestMode: localStorage.getItem('landnam-stage-guest-mode-v1'),
      solarStorageKeys: Object.keys(localStorage).filter(k => k.includes('solar') || k.includes('landnam-stage-guest')),
      solarStorage,
    };
  });
  const file = `${id}.png`;
  if (opts.screenshot !== false) await page.screenshot({ path: `${OUT}/${file}`, fullPage: false });
  const record = {
    id,
    file,
    capturedAt: new Date().toISOString(),
    viewport: page.viewportSize(),
    consoleErrors: logs.slice(),
    pageErrors: pageErrors.slice(),
    ...extra,
    ...meta,
  };
  if (extra.observeSavedField) {
    delete record.observeSavedField;
    const store = Object.entries(meta.solarStorage).find(([k]) => k.includes('guest-solar'))?.[1];
    const entries = Object.entries(store?.missions ?? {});
    record.savedField = entries.length ? { site: entries[0][0], ...entries[0][1] } : null;
  }
  results.push(record);
  console.log(id, '| screen', meta.stageScreen, '| scene', meta.sceneRendered, '| canvases', JSON.stringify(meta.canvases), '| errors', logs.length + pageErrors.length);
  logs = []; pageErrors = [];
};

const waitStage = async () => {
  await page.waitForSelector('[data-stage-ready="true"]', { timeout: 45000 });
};

// 1. Hub — real HubScreen + BaseWorldCanvas sky + drawBaseScene terrain and landing-pad rocket.
await page.setViewportSize({ width: 1440, height: 1000 });
logs = []; pageErrors = [];
await page.goto(`${BASE}/game/stage?preset=hub-pad-l3&time=day`, { waitUntil: 'domcontentloaded', timeout: 60000 });
await waitStage();
await page.waitForSelector('[data-testid="base-world-canvas"]', { timeout: 30000 });
await page.waitForTimeout(4500);
await snapshot('hub', {
  label: 'Hub (Earth Base)',
  preset: 'hub-pad-l3',
  route: '/game/stage?preset=hub-pad-l3&time=day',
  note: 'Real HubScreen with BaseWorldCanvas sky and @takeon/base-scene terrain; loaded via the stage fixture with the documented ?time=day preview lock (the local clock was 02:27). Round landing-pad rocket from stagedRockets.',
});

// 2. LaunchPad — real LaunchPadView inside MissionLaunchControl. Patch only marks Mercury charted/fitted so the review is READY TO LAUNCH.
const launchPatch = encodeURIComponent(JSON.stringify({
  planetScanSatelliteLaunchedAt: 1,
  chartedBodies: { mercury: { chartedAt: 1, researchXpAwarded: 0 } },
  shipCustomizerParts: { lander: 'lander-module-t1' },
  completedMissions: [
    { id: 'flyby-mercury', targetId: 'mercury', completedAt: 1, runId: 'stage-patch', kind: 'client', title: 'Flyby', targetName: 'Mercury' },
    { id: 'orbiter-mercury', targetId: 'mercury', completedAt: 1, runId: 'stage-patch', kind: 'client', title: 'Orbiter', targetName: 'Mercury' },
  ],
}));
logs = []; pageErrors = [];
await page.goto(`${BASE}/game/stage?preset=ui-launch-review&patch=${launchPatch}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
await waitStage();
await page.waitForSelector('[data-testid="launch-pad-closeup"] canvas', { timeout: 30000 });
await page.waitForSelector('[data-testid="mission-launch-control"]', { timeout: 30000 });
await page.waitForTimeout(2500);
await snapshot('launchpad', {
  label: 'LaunchPad',
  preset: 'ui-launch-review + player patch',
  route: '/game/stage?preset=ui-launch-review&patch=…',
  patch: { planetScanSatelliteLaunchedAt: 1, chartedBodies: ['mercury'], shipCustomizerParts: { lander: 'lander-module-t1' }, completedMissions: ['flyby-mercury', 'orbiter-mercury'] },
  note: 'Real LaunchPadView (drawBaseScene + gantry overlay + Prospector rocket) inside MissionLaunchControl, stage fab route. Patch only fills player progress so review is READY TO LAUNCH.',
});

// 3. Workshop — real AgencyWorkshopScreen (hangar).
logs = []; pageErrors = [];
await page.goto(`${BASE}/game/stage?preset=ui-rocket-workshop`, { waitUntil: 'domcontentloaded', timeout: 60000 });
await waitStage();
await page.waitForSelector('[data-testid="workshop-assemble"]', { timeout: 30000 });
await page.waitForTimeout(2500);
await snapshot('workshop', {
  label: 'Workshop',
  preset: 'ui-rocket-workshop',
  route: '/game/stage?preset=ui-rocket-workshop',
  note: 'Real AgencyWorkshopScreen (screen hangar) with CSS/PNG plates and rocket assembly UI.',
});

// 4. Planner — open the embedded MissionPlannerScreen from the Mission Board and pick East.
await page.setViewportSize({ width: 1440, height: 1100 });
logs = []; pageErrors = [];
await page.goto(`${BASE}/game/stage?preset=ui-mission-planner`, { waitUntil: 'domcontentloaded', timeout: 60000 });
await waitStage();
await page.waitForTimeout(1500);
const other = page.locator('[data-testid="location-other-missions"] summary');
if (await other.count()) await other.first().click();
await page.getByRole('button', { name: 'Plan another mission' }).click();
await page.waitForSelector('[data-testid="mission-planner"]', { timeout: 15000 });
const zone = page.locator('[data-testid="planner-zone"]');
const zoneVisible = (await zone.count()) > 0;
let zoneOptions = [];
if (zoneVisible) {
  zoneOptions = await zone.locator('option').allTextContents();
  await zone.selectOption('east');
}
await page.waitForTimeout(1000);
await snapshot('planner', {
  label: 'Mission planner',
  preset: 'ui-mission-planner + UI clicks',
  route: '/game/stage?preset=ui-mission-planner (opened via Other missions here → Plan another mission; zone set to East)',
  zoneSelectorVisible: zoneVisible,
  zoneOptions,
  selectedZone: 'east',
  note: 'Real MissionPlannerScreen embedded in MissionBoard. The Landing site selector appears because the app was built with NEXT_PUBLIC_TAKEON_SOLAR_PREVIEW=1 and the selected destination (Mercury) supports a solar field.',
});

// 5. Touchdown — real LandingScreen with SolarOrbitGlobe + SolarSurface and fitted SVG lander.
const captureTouchdown = async (id, label, targetPct, note) => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  logs = []; pageErrors = [];
  // Freeze Date.now at a chosen instant so the 8 s descent clock is constant while the screenshot is taken.
  const fixedNow = Date.now();
  await page.clock.setFixedTime(fixedNow);
  const startedAt = fixedNow - Math.round((targetPct / 100) * 8000);
  const patch = encodeURIComponent(JSON.stringify({ landingStartedAt: startedAt, shipCustomizerParts: { lander: 'lander-module-t1' } }));
  await page.goto(`${BASE}/game/stage?preset=solar-playtest&patch=${patch}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await waitStage();
  await page.waitForSelector('[data-testid="landing-screen"]', { timeout: 30000 });
  await page.waitForSelector('[data-testid="landing-lander"]', { timeout: 30000 });
  await page.waitForFunction(() => document.querySelectorAll('canvas').length >= 2, null, { timeout: 30000 });
  await page.waitForFunction(expected => {
    const el = document.querySelector('[data-testid="landing-screen"]');
    return !!el && el.innerText.includes(`${expected}%`);
  }, targetPct, { timeout: 15000 });
  await page.waitForTimeout(600);
  await snapshot(id, {
    label,
    preset: 'solar-playtest + player patch (fixed clock)',
    route: '/game/stage?preset=solar-playtest&patch=…',
    patch: { landingStartedAt: startedAt, shipCustomizerParts: { lander: 'lander-module-t1' } },
    progressPct: targetPct,
    progressPctStable: true,
    clockFixedAt: fixedNow,
    note,
  });
};
await captureTouchdown(
  'touchdown',
  'Touchdown — entry over SolarOrbitGlobe',
  31,
  'Real LandingScreen / LandingScene on the solar-playtest fixture (target Mercury, mission zone east), lander fitted. Built with NEXT_PUBLIC_TAKEON_SOLAR_PREVIEW=1: the world behind the SVG lander is SolarOrbitGlobe from the Landnám Go solar runtime; progress is controlled by the fixture patch + fixed clock so the frame is not the fade-to-black at 100%. TakeOn bodyId for Mercury is mars (takeonBodyForTarget fallback); solar DEM identity is mercury/east/seed 38109070.'
);
// Fresh page load for the final-approach frame over SolarSurface.
await captureTouchdown(
  'touchdown-surface',
  'Touchdown — final approach over SolarSurface',
  67,
  'Same real LandingScreen / LandingScene later in the descent: SolarSurface replaces the orbit globe and fills the field while the SVG lander approaches the landing ring.'
);

// 6. Outpost — real PlayerOutpostField reached from the real SolarMiningPreview in stage guest mode.
await page.setViewportSize({ width: 1440, height: 1000 });
logs = []; pageErrors = [];
await page.goto(`${BASE}/game/stage?preset=solar-site-mining`, { waitUntil: 'domcontentloaded', timeout: 60000 });
await waitStage();
await page.waitForSelector('[data-testid="solar-mining-preview"]', { timeout: 30000 });
await page.waitForFunction(() => [...document.querySelectorAll('canvas')].some(c => c.clientWidth > 1000), null, { timeout: 30000 });
await page.waitForTimeout(5500);
await page.getByRole('button', { name: 'ESTABLISH OUTPOST' }).click();
await page.waitForSelector('[data-testid="player-outpost-field"]', { timeout: 30000 });
await page.waitForFunction(() => {
  const c = [...document.querySelectorAll('canvas')].find(c => c.clientWidth > 600);
  return !!c && c.clientWidth > 1000;
}, null, { timeout: 30000 });
await page.waitForTimeout(4500);
await snapshot('outpost', {
  label: 'Outpost field',
  preset: 'solar-site-mining (guest) + click ESTABLISH OUTPOST',
  route: '/game/stage?preset=solar-site-mining → ESTABLISH OUTPOST',
  observeSavedField: true,
  note: 'Real SolarMiningPreview → PlayerOutpostField on the saved SolarFieldSync site. Stage guest mode uses Landnám’s GuestSolarFieldSync (localStorage) instead of PocketBase; no account is signed in. Observed saved field: site solar:mercury:east, TakeOn bodyId mars (Mercury falls back to Mars in takeonBodyForTarget), seed 4212; solar DEM identity mercury/east/seed 38109070.',
});

const payload = {
  generatedAt: date,
  app: 'Landnám (Signal-K/planet-hunters-experiment-1)',
  landnam: {
    branch: git(LANDNAM, 'branch --show-current'),
    commit: git(LANDNAM, 'rev-parse HEAD'),
    pinnedTakeonRevision: fs.readFileSync(`${LANDNAM}/web/takeon-revision.txt`, 'utf8').trim(),
    workingTreeDirty: (git(LANDNAM, 'status --short') ?? '') !== '',
  },
  build: {
    command: 'cd web && npm ci && npm run build',
    env: {
      NEXT_PUBLIC_TAKEON_SOLAR_PREVIEW: '1',
      NEXT_PUBLIC_LANDNAM_ENV: 'staging',
      NEXT_PUBLIC_LANDNAM_STAGE_GUEST_ENABLED: 'true',
    },
    takeonGoWasm: {
      source: 'audit/.sources/wt-solar @ 29e2eac3083773678af5239660914ce0aec41824',
      preparedBy: 'web/scripts/ensure-takeon-go-wasm.sh (public/takeon-go, gitignored)',
      wasmSha256: {
        takeon: execSync(`sha256sum ${LANDNAM}/web/public/takeon-go/takeon.wasm`).toString().split(/\s+/)[0],
        solar: execSync(`sha256sum ${LANDNAM}/web/public/takeon-go/solar.wasm`).toString().split(/\s+/)[0],
      },
    },
    node: process.version,
  },
  server: {
    command: 'NEXT_PUBLIC_TAKEON_SOLAR_PREVIEW=1 NEXT_PUBLIC_LANDNAM_ENV=staging NEXT_PUBLIC_LANDNAM_STAGE_GUEST_ENABLED=true npm run start',
    url: 'http://127.0.0.1:3001 (Next.js start; bound 0.0.0.0)',
    browserUrlHost: BASE,
  },
  browser: {
    engine: 'Playwright headless Chromium (local VM)',
    launchArgs: LAUNCH_ARGS,
    guestInitScript: "localStorage.setItem('landnam-stage-guest-mode-v1', 'active')",
    viewportDefault: { width: 1440, height: 1000 },
  },
  captures: results,
};
fs.writeFileSync(`${OUT}/captures.json`, JSON.stringify(payload, null, 2));
await browser.close();
console.log('wrote', `${OUT}/captures.json`, 'captures', results.length);
