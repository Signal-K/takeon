// TakeOn render harness — loads the built engine bundles and paints real
// renderer output into canvases. Every PNG saved by the capture script is a
// canvas.toDataURL() from these calls; labels are added afterwards.
const statusEl = document.getElementById('status');
const rootEl = document.getElementById('root');
const H = (window.H = {});
const sources = (window.H.sources = { stock: null, main: null, e29: null, base: null });

const log = (...a) => { console.log('[harness]', ...a); };
function fail(e) { statusEl.textContent = 'ERROR: ' + (e && e.stack || e); console.error(e); throw e; }
window.addEventListener('error', (e) => { statusEl.textContent = 'ERROR: ' + e.message; });
window.addEventListener('unhandledrejection', (e) => { statusEl.textContent = 'ERROR: ' + (e.reason && e.reason.message || e.reason); });

function mkCanvas(w, h, bg = '#0b0d14') {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h); }
  rootEl.appendChild(c);
  return { c, ctx };
}

async function loadStock() {
  // The exact engine Landnam mounts: vendored @takeon/engine 0.3.0-solar.1
  // (built from freebuff 40b8d87 + solar patch). Comment in report.
  if (!sources.stock) {
    const base = '/audit/.sources/unpacked/takeon-engine-0.3.0-solar.1/package/dist';
    const E = await import(base + '/index.js');
    await E.preloadCore({ wasmUrl: base + '/go/takeon.wasm' });
    sources.stock = E;
    sources.stockEntities = await import(base + '/render/entities.js');
    sources.stockRig = await import(base + '/render/rover-rig.js');
  }
  return sources.stock;
}
async function loadMain() {
  if (!sources.main) {
    const M = await import('/audit/.sources/wt-main/packages/engine/dist/index.js');
    // main embeds the Go core in dist/go/artifacts.js and boots it on first call.
    sources.main = M;
  }
  return sources.main;
}
async function loadE29() {
  if (!sources.e29) sources.e29 = await import('/audit/.sources/unpacked/takeon-engine-0.2.9/package/dist/index.js');
  return sources.e29;
}
async function loadBase() {
  if (!sources.base) sources.base = await import('/audit/.sources/unpacked/takeon-base-scene-0.1.19/package/src/index.js');
  return sources.base;
}

function img(url) {
  return new Promise((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i); i.onerror = () => reject(new Error('image failed ' + url));
    i.src = url;
  });
}

// ── 1. Same rover field: oblique iso diorama vs straight-overhead flat map ──
H.fieldPair = async function () {
  const E = await loadStock();
  const body = E.getBody('moon');
  const seed = 1969;
  const W = 920, Hh = 640;
  const { c, ctx } = mkCanvas(W, Hh);
  const game = E.createRoverGame({ canvas: c, body, seed, spec: E.defaultSpec(), controls: false, audio: false, startView: 'iso' });
  game.resize(W, Hh, 1);
  const sim = game.sim;
  // Fund the real core build() call, then place what the terrain allows by
  // rotating and stepping. Any failures are reported, not hidden.
  const wallet = { silica: 99, iron: 99, copper: 99, titanium: 99, alloy: 99, 'iron-plate': 99, glass: 99, regolith: 99, stone: 99 };
  sim.rover.cargo = { ...wallet }; sim.rover.cargoUsed = 0;
  const wanted = ['cache', 'beacon', 'solar-array', 'drill-rig', 'generator', 'pylon', 'launch-pad', 'habitat-frame', 'refinery'];
  const built = [], failed = [], moves = [];
  const topUp = () => { sim.rover.cargo = { ...wallet }; sim.rover.cargoUsed = 0; sim.rover.battery = sim.rover.stats.batteryCapacity; };
  for (const type of wanted) {
    topUp();
    let st = sim.build(type);
    if (st) { built.push({ id: st.id, type: st.type, pos: { ...st.pos } }); continue; }
    let ok = false;
    for (const dir of [1, 2, 3, 0]) {
      topUp();
      const moved = sim.move(dir);
      if (moved) {
        for (let i = 0; i < 24; i++) sim.tick();
        moves.push({ dir, pos: { ...sim.rover.pos } });
      }
      topUp();
      st = sim.build(type);
      if (st) { built.push({ id: st.id, type: st.type, pos: { ...st.pos } }); ok = true; break; }
    }
    if (!ok) failed.push(type);
  }
  // Frame the whole site from the default iso renderer. The rover ends at
  // (48,56); the nine built structures run from (49,48)/(48,50..56).
  topUp();
  game.camera.follow = false;
  game.camera.zoom = 2.0;
  game.camera.centerOnTile(48, 52, sim.world.height(48, 52));
  game.renderer.draw();
  const isoPng = c.toDataURL('image/png');
  const before = game.sceneSnapshot();
  const isoCam = { zoom: game.camera.zoom, cx: game.camera.cx, cy: game.camera.cy, follow: game.camera.follow, view: game.view };

  // Switch using the real game API. The first flat draw fits the world
  // (renderer behaviour); then focus the same midpoint at a local overhead zoom.
  game.setView('flat');
  game.renderer.draw();
  const flatWholePng = c.toDataURL('image/png');
  const flatCamAfterFit = { zoom: game.camera.zoom, cx: game.camera.cx, cy: game.camera.cy, follow: game.camera.follow, view: game.view };
  game.camera.follow = false;
  game.camera.zoom = 4.2;
  game.renderer.focusTile({ x: 48, y: 52 });
  game.renderer.draw();
  const flatPng = c.toDataURL('image/png');
  const after = game.sceneSnapshot();

  const fields = (s) => ({
    bodyId: s.bodyId, seed: s.seed, frame: s.frame ?? null, home: s.home ?? null,
    rover: s.entities.filter((e) => e.kind === 'rover').map((e) => ({ pos: e.pos, facing: e.facing, variant: e.variant })),
    structures: s.entities.filter((e) => e.kind === 'structure').map((e) => ({ id: e.id, pos: e.pos, variant: e.variant, facing: e.facing, data: e.data })),
    anomalies: s.entities.filter((e) => e.kind === 'anomaly').map((e) => ({ id: e.id, pos: e.pos, variant: e.variant })),
    weather: s.weather ?? null,
  });
  const fb = fields(before), fa = fields(after);
  const survives = JSON.stringify(fb) === JSON.stringify(fa);
  const out = {
    source: 'Landnam active engine @takeon/engine 0.3.0-solar.1 (dist; built from freebuff 40b8d87 + solar patch); canvas 920x640',
    body: body.id, seed, built, failed, moves,
    isoPng, flatPng, flatWholePng,
    isoCam, flatCamAfterFit, flatCamComparable: { zoom: 4.2, cx: game.camera.cx, cy: game.camera.cy, follow: game.camera.follow, view: game.view },
    beforeView: before.view, afterView: after.view,
    fieldsBefore: fb, fieldsAfter: fa, survives,
    snapshotEntityKindsBefore: before.entities.reduce((a, e) => (a[e.kind] = (a[e.kind] || 0) + 1, a), {}),
    snapshotEntityKindsAfter: after.entities.reduce((a, e) => (a[e.kind] = (a[e.kind] || 0) + 1, a), {}),
    note: 'survives compares bodyId, seed, frame, home, rover, structures, anomalies, weather; view differs by design',
  };
  statusEl.textContent = 'fieldPair done';
  return out;
};

// Generic catalog helper for inventory cross-checking.
H.catalog = async function () {
  const E = await loadStock();
  return {
    bodies: E.listBodies().map((b) => ({ id: b.id, name: b.name, type: b.type, kind: b.kind ?? null, size: b.size, seed: b.seed, dem: b.dem ?? null, biomes: !!b.terrain.biomes, weather: b.weather ?? null })),
    parts: E.PARTS.map((p) => ({ id: p.id, name: p.name, category: p.category, description: p.description })),
    structures: Object.values(E.STRUCTURES).map((s) => ({ type: s.type, name: s.name, category: s.category ?? 'functional', buildable: s.buildable !== false })),
    landerKits: E.listLanderKits().map((k) => ({ type: k.type, name: k.name, base: k.base, tiers: k.tiers.map((t) => ({ name: t.name, modules: t.modules })) })),
    recipes: Object.values(E.RECIPES).map((r) => ({ id: r.id, name: r.name, input: r.input, output: r.output })),
    materials: Object.values(E.MATERIALS).map((m) => ({ id: m.id, name: m.name, yields: m.yields, colors: m.colors })),
    biomes: E.listBiomes().map((b) => ({ id: b.id, palette: b.palette ?? null, materials: b.materials ?? null, allow: b.allow ?? null })),
    weather: E.WEATHER_INFO,
    roverParts: E.listRoverParts().map((p) => ({ id: p.id, order: p.order ?? 50, sprung: !!p.sprung })),
    landerModules: ['stage', 'legs', 'nozzles', 'bus', 'airbags', 'petals', 'ramp', 'mast', 'solar', 'dish', 'boom', 'rtg', 'beacon'],
    armTools: E.ARM_TOOLS,
    capabilities: E.coreCapabilities ? E.coreCapabilities() : null,
    constants: { CAMERA_ELEVATION_DEG: E.CAMERA_ELEVATION_DEG, TILE_W: E.TILE_W, TILE_H: E.TILE_H, TILE_Z: E.TILE_Z, ROVER_SCALE: E.ROVER_SCALE, LANDER_SCALE: E.LANDER_SCALE, FLAT_TILE: E.FLAT_TILE, LANDER_LEVELS: E.LANDER_LEVELS },
  };
};

// ── 2. Structures + anomalies (actual drawStructure / drawAnomaly) ──────────
H.structureSheet = async function () {
  const E = await loadStock();
  const X = sources.stockEntities;
  const items = [];
  const structs = [
    ['solar-array', 'Solar Array'], ['beacon', 'Nav Beacon'], ['drill-rig', 'Auto-Drill Rig'],
    ['cache', 'Supply Cache'], ['refinery', 'Refinery'], ['habitat-frame', 'Habitat Frame'],
    ['habitat', 'Habitat (finished)'], ['launch-pad', 'Launch Pad'], ['generator', 'Generator'], ['pylon', 'Power Pylon'],
  ];
  for (const [type, label] of structs) {
    const { c, ctx } = mkCanvas(300, 260, null);
    ctx.save(); ctx.translate(150, 225);
    const st = { id: 'demo-' + type, type, pos: { x: 0, y: 0 }, buffer: { iron: 4, water: 1 }, facing: 0 };
    if (type === 'habitat-frame') st.progress = 0.62;
    if (type === 'launch-pad') st.cooldownUntil = 0;
    X.drawStructure(ctx, 0, 0, 4.8, st, 2.4, 1, true);
    ctx.restore();
    items.push({ group: 'structure', id: type, label, png: c.toDataURL('image/png') });
  }
  const anomalies = [
    ['wreckage', 'Wreckage'], ['crystal-formation', 'Crystal formation'], ['magnetic-anomaly', 'Magnetic anomaly'],
    ['fossil-traces', 'Fossil traces'], ['ice-vent', 'Ice vent'], ['monolith', 'Monolith'],
  ];
  for (const [type, label] of anomalies) {
    const { c, ctx } = mkCanvas(220, 220, null);
    ctx.save(); ctx.translate(110, 178);
    X.drawAnomaly(ctx, 0, 0, 4.0, { id: 'a-' + type, type, name: label, pos: { x: 0, y: 0 }, scanned: true, documented: false }, 1.7);
    ctx.restore();
    items.push({ group: 'anomaly', id: type, label, png: c.toDataURL('image/png') });
  }
  return items;
};

// ── 3. Lander kits: tiers + deploy frames (actual drawStructure → drawLander) ─
H.landerSheet = async function () {
  const E = await loadStock();
  const X = sources.stockEntities;
  const items = [];
  const draw = (type, progress, label, group) => {
    const { c, ctx } = mkCanvas(340, 380, null);
    ctx.save(); ctx.translate(170, 292);
    const st = { id: 'lander', type, pos: { x: 0, y: 0 }, buffer: {}, facing: 0, progress };
    X.drawStructure(ctx, 0, 0, 1.95, st, 1.3, 1, true);
    ctx.restore();
    items.push({ group, id: `${type}-${progress.toFixed(3)}`, label, progress, kit: type, png: c.toDataURL('image/png') });
  };
  for (const kit of E.listLanderKits()) {
    for (let level = 0; level < 4; level++) {
      const progress = level / 4 + 0.245;
      const mods = E.landerModules(kit, level);
      draw(kit.type, progress, `${kit.name} · tier ${level} (${kit.base.includes('airbags') ? (level === 0 ? 'airbags, petals' : 'ramp, ') : 'stage, legs, '}${mods.filter(m => !kit.base.includes(m)).join(', ') || 'base only'})`, 'lander-tier');
    }
  }
  const seq = {
    'lander-viking': [0.01, 0.27, 0.32, 0.37, 0.42, 0.48, 0.52, 0.60, 0.70, 0.77, 0.86, 0.99],
    'lander-pathfinder': [0.01, 0.26, 0.32, 0.38, 0.44, 0.49, 0.52, 0.68, 0.74, 0.82, 0.99],
  };
  for (const [type, ps] of Object.entries(seq)) {
    for (const p of ps) {
      const kit = E.getLanderKit(type);
      const level = E.landerLevel({ progress: p });
      const deploy = E.landerDeploy({ progress: p });
      draw(type, p, `${kit.name} · level ${level} · deploy ${(deploy * 100).toFixed(0)}%`, 'lander-deploy');
    }
  }
  return items;
};

// ── 4. Construction strip: habitat progress + cargo launch overlay ──────────
H.constructionSheet = async function () {
  const E = await loadStock();
  const X = sources.stockEntities;
  const items = [];
  for (const p of [0.05, 0.3, 0.55, 0.8, 0.99]) {
    const { c, ctx } = mkCanvas(320, 280, null);
    ctx.save(); ctx.translate(160, 238);
    X.drawStructure(ctx, 0, 0, 6.0, { id: 'frame', type: 'habitat-frame', pos: { x: 0, y: 0 }, buffer: {}, facing: 0, progress: p }, 2.2, 1, true);
    ctx.restore();
    items.push({ group: 'habitat-progress', id: `habitat-frame-${p}`, label: `Habitat Frame · construction progress ${(p * 100).toFixed(0)}%`, png: c.toDataURL('image/png') });
  }
  {
    const { c, ctx } = mkCanvas(320, 280, null);
    ctx.save(); ctx.translate(160, 238);
    X.drawStructure(ctx, 0, 0, 6.0, { id: 'hab', type: 'habitat', pos: { x: 0, y: 0 }, buffer: {}, facing: 0, progress: 1 }, 2.2, 1, true);
    ctx.restore();
    items.push({ group: 'habitat-progress', id: 'habitat', label: 'Habitat · finished (upgraded from frame)', png: c.toDataURL('image/png') });
  }
  for (const age of [0.25, 0.75, 1.3, 1.85, 2.35]) {
    const { c, ctx } = mkCanvas(300, 500, null);
    ctx.save(); ctx.translate(150, 462);
    X.drawLaunch(ctx, 0, 0, 2.2, age);
    ctx.restore();
    items.push({ group: 'cargo-launch', id: `launch-${age}`, label: `drawLaunch · age ${age.toFixed(2)} s (rocket + flame + smoke overlay)`, png: c.toDataURL('image/png') });
  }
  return items;
};

function makeRoverState(E, o) {
  const spec = { id: 'demo-' + o.name, name: o.name, chassis: o.chassis, wheels: o.wheels, power: o.power, battery: o.battery, modules: o.modules ?? [], color: o.color ?? '#d9d5c8' };
  const stats = E.computeStats(spec);
  const cargo = o.cargo ?? {};
  return {
    spec, stats, pos: { x: 0, y: 0 }, renderPos: { x: 0, y: 0 }, facing: o.facing ?? 0,
    battery: stats.batteryCapacity * 0.82, fuel: stats.fuelCapacity, durability: stats.durabilityMax * 0.9,
    cargo, cargoUsed: Object.values(cargo).reduce((a, b) => a + b, 0), moveT: 0,
    moveFrom: o.moving ? { x: -1, y: 0 } : null,
    mining: o.mining ? { pos: { x: 1, y: 0 }, remaining: 12, total: 24 } : null,
    upgrades: { arm: o.arm ?? 0, mobility: o.mobility ?? 0 },
  };
}

// ── 5. Stock 0.3.0 native rover rig (actual drawRover) ─────────────────────
H.roverSheet = async function () {
  const E = await loadStock();
  const R = sources.stockRig;
  const items = [];
  const drawOne = (o, label, group) => {
    R.setArmTool(o.tool ?? 'tool-scoop');
    R.setArmPose({ swing: o.swing ?? 0, lift: o.lift ?? 0.2 });
    const rover = makeRoverState(E, o);
    const { c, ctx } = mkCanvas(330, 250, null);
    ctx.save(); ctx.translate(165, 185);
    E.drawRover(ctx, 0, 0, 2.15, rover, 1, o.facing ?? 0, o.time ?? 1.15, 0);
    ctx.restore();
    items.push({ group, id: o.name, label, facing: o.facing ?? 0, arm: o.arm ?? 0, tool: o.tool ?? 'tool-scoop', mining: !!o.mining, moving: !!o.moving, stats: { valid: rover.stats.valid, problems: rover.stats.problems }, png: c.toDataURL('image/png') });
  };
  drawOne({ name: 'Scout', label: 'Scout frame · rigid wheels · solar wing · no modules', chassis: 'chassis-scout', wheels: 'wheels-rigid', power: 'power-solar-s', battery: 'batt-cell', modules: [], color: '#d9d5c8' }, 'Stock rig · Scout (solar, rigid wheels)', 'stock-rover');
  drawOne({ name: 'Field Lab', label: 'Field Lab · rocker-bogie · RTG · ChemCam + drill · arm T3 · tool-gripper', chassis: 'chassis-lab', wheels: 'wheels-rocker', power: 'power-rtg', battery: 'batt-stack', modules: ['tool-drill', 'cam-science', 'scan-deep', 'cargo-hold'], color: '#d7b47a', arm: 3, tool: 'tool-gripper', cargo: { iron: 3, silica: 2 } }, 'Stock rig · Field Lab, RTG, arm tier 3, gripper', 'stock-rover');
  drawOne({ name: 'Hauler', label: 'Hauler · treaded tracks · Solar Array XL · ablation laser · arm T2 · drill', chassis: 'chassis-hauler', wheels: 'wheels-tracks', power: 'power-solar-xl', battery: 'batt-vault', modules: ['tool-laser', 'cargo-crate', 'cam-pano', 'scan-short'], color: '#a9c4cb', arm: 2, tool: 'tool-drill', cargo: { stone: 4 } }, 'Stock rig · Hauler, tracks, arm tier 2, drill', 'stock-rover');
  drawOne({ name: 'Field Lab mining', label: 'Field Lab · arm tier 3 · mining pose (tool at ground)', chassis: 'chassis-lab', wheels: 'wheels-rocker', power: 'power-solar-s', battery: 'batt-stack', modules: ['tool-scoop', 'cam-nav', 'scan-short', 'cargo-crate'], color: '#c6d2df', arm: 3, tool: 'tool-scoop', mining: true, moving: false, time: 0.35 }, 'Stock rig · Field Lab, arm tier 3, mining', 'stock-rover');
  for (let f = 0; f < 4; f++) {
    drawOne({ name: `heading-${f}`, facing: f, label: `Scout · stock heading ${f}`, chassis: 'chassis-scout', wheels: 'wheels-rigid', power: 'power-solar-s', battery: 'batt-cell', modules: ['cam-nav'], color: '#d9d5c8' }, `Stock rig · heading ${f} (same rig mirrored/rotated)`, 'stock-heading');
  }
  // arm tiers 0..3 with the same tool (gripper) in a non-mining pose
  for (let arm = 0; arm < 4; arm++) {
    drawOne({ name: `arm-tier-${arm}`, arm, tool: 'tool-gripper', label: `Field Lab · arm tier ${arm} · gripper`, chassis: 'chassis-lab', wheels: 'wheels-rocker', power: 'power-solar-s', battery: 'batt-stack', modules: ['tool-scoop'], color: '#c6d2df' }, `Stock rig · arm tier ${arm}`, 'stock-arm');
  }
  return items;
};

// ── 6. Curiosity-style exploration rover from Landnám vendor 0.2.9 ──────────
H.explorationSheet = async function () {
  const E29 = await loadE29();
  for (const p of E29.listRoverParts()) E29.unregisterRoverPart(p.id);
  const register = (opts) => { E29.unregisterRoverPart('exploration-rover'); E29.registerRoverPart(E29.explorationRoverPart(opts)); };
  const items = [];
  const drawOne = (o, label, group, opts = {}) => {
    register(opts);
    const rover = makeRoverState(E29, { name: 'Exploration', chassis: 'chassis-lab', wheels: 'wheels-rocker', power: 'power-solar-s', battery: 'batt-stack', modules: ['tool-scoop', 'cam-nav', 'scan-short', 'cargo-crate'], color: o.color ?? '#d6cfbc', facing: o.facing ?? 0, mining: o.mining });
    const { c, ctx } = mkCanvas(340, 260, null);
    ctx.save(); ctx.translate(170, 190);
    E29.drawRover(ctx, 0, 0, 2.05, rover, 1, o.facing ?? 0, o.time ?? 0.6, 0);
    ctx.restore();
    items.push({ group, id: o.name, label, facing: o.facing ?? 0, mining: !!o.mining, gradient: !!opts.bodyColors, png: c.toDataURL('image/png') });
  };
  for (let f = 0; f < 4; f++) drawOne({ name: `exploration-heading-${f}`, facing: f }, `explorationRoverPart · heading ${f} (six exposed wheels, rocker-bogie, mast, tool arm)`, 'exploration-heading');
  drawOne({ name: 'exploration-mining', facing: 0, mining: true, time: 0.42 }, 'explorationRoverPart · mining pose (arm dips with sin(time*16))', 'exploration-pose');
  drawOne({ name: 'exploration-gradient', facing: 0, color: '#9fb8b3' }, 'explorationRoverPart · bodyColors agency gradient option', 'exploration-pose', { bodyColors: () => ['#a9c7bd', '#e6c59f'] });
  return {
    source: 'Landnám vendor @takeon/engine 0.2.9 tarball (dist/render/exploration-rover.js); same part exists in TakeOn main 5feacbc and codex/kes-552 13d874b',
    stockSourceHasFactory: typeof (await loadStock()).explorationRoverPart,
    items,
  };
};

// ── 7. Earth base-scene from Landnám vendor 0.1.19 + production v7 art ──────
H.baseScene = async function () {
  const B = await loadBase();
  const root = '/audit/.sources/planet-hunters-experiment-1/web/public/game/assets/';
  const m = B.BASE_SCENE_ASSET_MANIFEST;
  const assets = {
    workshop: await img(root + m.workshop), control: await img(root + m.control),
    storage: await img(root + m.storage), gantry: await img(root + m.gantry), rocket: await img(root + m.rocket),
  };
  const facilities = [
    { id: 'launchpad', type: 'launchpad', level: 1, label: 'Launch Pad' },
    { id: 'workshop', type: 'workshop', level: 1, label: 'Workshop' },
    { id: 'storage', type: 'storage', level: 1, label: 'Storage' },
    { id: 'control', type: 'control', level: 1, label: 'Control' },
  ];
  const W = 1120, Hh = 640;
  const hubC = mkCanvas(W, Hh);
  const hubLayout = B.drawBaseScene(hubC.ctx, W, Hh, { seed: 12612, facilities, rocketOnPad: true, environment: false, assets });
  const envC = mkCanvas(W, Hh);
  const envLayout = B.drawBaseScene(envC.ctx, W, Hh, { seed: 12612, facilities, rocketOnPad: true, environment: true, assets });
  // LaunchPadView.tsx: base-scene terrain with no facilities, then pad sprite overlay.
  const lw = 920, lh = 640;
  const lpC = mkCanvas(lw, lh);
  const lpLayout = B.drawBaseScene(lpC.ctx, lw, lh, { seed: 12612, facilities: [] });
  {
    const PAD_WIDTH = 672, PAD_HEIGHT = 592, PAD_SOCKET = { x: 360, y: 476 };
    const scale = Math.min(lw * 0.9 / PAD_WIDTH, lh * 0.76 / PAD_HEIGHT);
    const x = lw * 0.52, y = lh * 0.88 - (PAD_HEIGHT - PAD_SOCKET.y) * scale;
    lpC.ctx.drawImage(assets.gantry, x - PAD_SOCKET.x * scale, y - PAD_SOCKET.y * scale, PAD_WIDTH * scale, PAD_HEIGHT * scale);
  }
  // Portrait hub camera: same world anchors, different projection.
  const pw = 460, ph = 800;
  const portC = mkCanvas(pw, ph);
  const portLayout = B.drawBaseScene(portC.ctx, pw, ph, { seed: 12612, facilities, rocketOnPad: true, environment: false, assets });
  const coords = Object.fromEntries(Object.entries(B.BASE_WORLD_COORDINATES).map(([k, v]) => [k, { ...v, terrain: B.sampleBaseTerrain(v.x, v.z, 12612) }]));
  return {
    source: 'Landnám vendor @takeon/base-scene 0.1.19 (src/index.js) + web/public/game/assets v7 art; drawBaseScene, seed 12612',
    worldCoordinates: coords,
    hubPng: hubC.c.toDataURL('image/png'), hubLayout,
    envPng: envC.c.toDataURL('image/png'), envLayout,
    launchpadPng: lpC.c.toDataURL('image/png'), launchpadLayout: lpLayout,
    portraitPng: portC.c.toDataURL('image/png'), portraitLayout: portLayout,
  };
};

// ── 8. Landing surfaces in the stock voxel renderer (no rover drawn) ────────
H.landingSurfaces = async function () {
  const E = await loadStock();
  const items = [];
  for (const id of ['moon', 'mars', 'terra']) {
    const body = E.getBody(id);
    const { c } = mkCanvas(760, 500);
    const game = E.createRoverGame({ canvas: c, body, seed: body.seed, controls: false, audio: false, showRover: false, startView: 'iso' });
    game.resize(760, 500, 1);
    game.camera.follow = false;
    game.camera.zoom = 2.1;
    const site = { ...game.sim.landingSite };
    const v = game.iso.toView(site.x, site.y);
    game.camera.centerOnTile(v.x, v.y, Math.max(0, game.sim.world.height(site.x, site.y)));
    game.iso.draw();
    items.push({ id, label: `${body.name} (${body.id}) · landing site (${site.x},${site.y}) · seed ${body.seed} · iso terrain, no rover`, png: c.toDataURL('image/png'), landingSite: site, seed: body.seed, dem: body.dem ?? null, view: 'iso', zoom: 2.1 });
    game.dispose();
  }
  return items;
};

// ── 9. Upstream flight view (main 5feacbc) destination bodies ───────────────
H.flightSheet = async function () {
  const M = await loadMain();
  const items = [];
  for (const id of ['terra', 'moon', 'mars']) {
    const body = M.getBody(id);
    const { c } = mkCanvas(760, 480);
    const sim = new M.FlightSim({ seed: body.seed, duration: 20, startPhase: 'orbit', orbitPeriod: 40, sites: [{ id: 'site-a', angle: 0.4, label: 'Site A' }] }, {});
    for (let i = 0; i < 30; i++) sim.step(0.05);
    const view = new M.FlightView(c, { destination: M.flightLookForBody(body) });
    view.resize(760, 480, 1);
    view.paint(sim.draw(760, 480, 0.016));
    const look = M.flightLookForBody(body);
    items.push({ id, label: `${body.name} (${body.id}) · flight view (orbit phase) · look kind ${look.kind}`, png: c.toDataURL('image/png'), hud: sim.hud(), state: { phase: sim.state.phase, angle: sim.state.angle, altitude: sim.state.altitude }, look });
    if (sim.dispose) sim.dispose();
  }
  return { source: 'TakeOn main 5feacbc built packages/engine/dist (FlightSim + FlightView); Landnam imports the same flight family from @takeon/flight-engine 0.2.5 tarball', items };
};


// ── 10. Flight view from the exact @takeon/flight-engine 0.2.5 tarball Landnam bundles ──
H.flightBundled = async function () {
  const base = '/audit/.sources/unpacked/takeon-engine-0.2.5/package/dist';
  if (!sources.flight025) {
    const F = await import(base + '/index.js');
    // 0.2.5 embeds its Go WASM and boots lazily on first core call; no preloadCore export.
    sources.flight025 = F;
  }
  const F = sources.flight025;
  const items = [];
  for (const id of ['terra', 'moon', 'mars']) {
    const body = F.getBody(id);
    const c = document.createElement('canvas'); c.width = 760; c.height = 480; rootEl.appendChild(c);
    const sim = new F.FlightSim({ seed: body.seed, duration: 20, startPhase: 'orbit', orbitPeriod: 40, sites: [{ id: 'site-a', angle: 0.4, label: 'Site A' }] }, {});
    for (let i = 0; i < 30; i++) sim.step(0.05);
    const view = new F.FlightView(c, { destination: F.flightLookForBody(body), craft: F.defaultCraftLook() });
    view.resize(760, 480, 1);
    for (let i = 0; i < 4; i++) view.draw(sim.state, 0.016);
    const look = F.flightLookForBody(body);
    items.push({ id, label: `${body.name} (${body.id}) · flight view (orbit phase) · look kind ${look.kind}`, png: c.toDataURL('image/png'), state: { phase: sim.state.phase, angle: sim.state.angle, altitude: sim.state.altitude }, look });
    if (sim.dispose) sim.dispose();
  }
  return { source: 'Landnam-bundled @takeon/flight-engine 0.2.5 tarball (takeon-engine-0.2.5.tgz) dist FlightSim + FlightView', items };
};

window.addEventListener('load', () => { statusEl.textContent = 'ready'; log('harness loaded'); });
