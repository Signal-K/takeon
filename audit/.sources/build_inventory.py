#!/usr/bin/env python3
"""Build the Landnam x TakeOn asset/scene inventory (CSV + JSON)."""
import json, csv, os

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = f'{ROOT}/audit'
RAW = f'{OUT}/evidence/raw'
cat = json.load(open(f'{RAW}/catalog.json'))

READY, UP, PROT, MISS = 'ready in Landnám', 'upstream only', 'prototype or placeholder', 'missing'
BUILTIN, GEN, HOST = 'built-in', 'engine-generated', 'host-supplied'
COLS = ['id', 'group', 'name', 'origin', 'source_path', 'export_or_asset_id', 'views',
        'required_inputs', 'runtime_dependencies', 'status', 'evidence_basis', 'ref', 'evidence_and_landnam_notes']
rows = []

def add(id, group, name, origin, path, export, views, inputs, deps, status, ref, notes):
    assert status in (READY, UP, PROT, MISS), status
    assert origin in (BUILTIN, GEN, HOST), origin
    rows.append(dict(zip(COLS, [id, group, name, origin, path, export, views, inputs, deps, status, '', ref, notes])))

# Provenance constants
REF_ACTIVE = 'freebuff/732cca0d3d686b5055b2e09c @ 40b8d87833ee4b4abec5a0a734fb43e9d5e8214c + solar patch → Landnám vendor takeon-engine-0.3.0-solar.1.tgz'
REF_DEFAULT = 'default claude/rover-game-module-eq347o @ 3f6b7a1473d132a34f725fc06b976db123c44cbd (@takeon/engine 0.3.0)'
REF_MAIN = 'main @ 5feacbc3d8caeec077ce6b0483dca82f2659932d'
REF_EARTH = 'codex/kes-562-earth-base-assets @ 0a6c3684b7f0be3ba59058fc8bf95a5e2a3b32c1'
REF_EXPLORE = 'codex/kes-552-exploration-rover @ 13d874bdcf649a26a020c4bb07d0c3e10f16e063'
REF_LANDNAM = 'cycle/12 @ 2e171a7f13b62ce97af157205e81ec34dfdbc011'
REF_FLIGHT = 'Landnám vendor takeon-engine-0.2.5.tgz (sha256 b3d08821…c7172); packaged from TakeOn; Landnám imports it as @takeon/flight-engine'
REF_SOLAR = 'Landnám vendor takeon-solar-preview-0.1.0.tgz; shares main Go solar field (go/solar.go, go/solar_landing.go)'
REF_BASE = 'Landnám vendor takeon-base-scene-0.1.19.tgz; source package on codex/kes-562-earth-base-assets @ 0a6c368'

# ── Renderers, cameras, engines, scenes ────────────────────────────────────
G = 'renderer'
add('iso-renderer', G, 'IsoRenderer — oblique 2.5D diorama renderer', BUILTIN,
    'packages/engine/src/render/renderer.ts', 'IsoRenderer; createRoverGame (core/game.ts)',
    'iso (oblique 2.5D Canvas2D; 0.3.0 adds continuous orbit→atmosphere→surface zoom)',
    'canvas, BodyDef, seed, RoverSpec (optional showRover:false), view size, Camera',
    'Canvas2D, sprite/terrain layers, Go WASM Simulation core', READY, REF_ACTIVE,
    'Verified: fieldPair iso→flat on Moon seed 1969; landing surfaces Moon/Mars/Terra. Landnám mounts via @takeon/pixi in TakeOnMount; PlayerOutpostField and LandingScene pass startView="iso".')
add('flat-renderer', G, 'FlatRenderer — 2D top-down readable map renderer', BUILTIN,
    'packages/engine/src/render/flat.ts', 'FlatRenderer; FLAT_TILE',
    'flat (2D top-down tiles + entity glyphs; not a rotated 3D camera)',
    'canvas, view size, Camera, Scene; world window',
    'Canvas2D, rasterizeFlatTerrain, flat painters, Go WASM core', READY, REF_ACTIVE,
    'Verified by fieldPair setView("flat"): state survives; first flat draw always auto-fits whole world (zoom 0.522), then manual zoom 4.2/focusTile(48,52) used for comparison. Bundled in 0.3.0-solar.1; Landnám screens pass startView="iso", so flat is not exposed in current Landnám UI.')
add('iso-terrain-layer', G, 'IsoTerrainLayer — chunked isometric terrain painter', BUILTIN,
    'packages/engine/src/render/iso-terrain-layer.ts', 'IsoTerrainLayer; ISO_TERRAIN_CHUNK_SIZE',
    'iso', 'world frame, tile columns/heights, terrain colours, chunk size',
    'Canvas2D, Go WASM terrain samples', READY, REF_ACTIVE,
    'Bundled in active engine; used internally by IsoRenderer. Renders all voxel terrain in landing/field captures.')
add('flat-terrain-raster', G, 'rasterizeFlatTerrain — flat minimap/terrain pixels', BUILTIN,
    'packages/engine/src/render/flat-terrain.ts', 'rasterizeFlatTerrain; FlatTerrainPixels',
    'flat (pixel buffer for minimap/2D map)', 'world window, heights, materials, colour lookup',
    'Go WASM world data; pure TS rasterizer', READY, REF_ACTIVE,
    'Bundled active engine; feeds FlatRenderer/minimap.')
add('projection-math', G, 'Generic projections — orbit, top-down, oblique, side-scroll, perspective', BUILTIN,
    'packages/engine/src/render/projections.ts', 'makeProjection, orbitProjection, topDownProjection, obliqueProjection, sideScrollProjection, perspectiveProjection, projectObjects, toPixels',
    'generic 2D projection of 3D points (host-rendered)', 'points, projection options, viewport',
    'pure TS math', READY, REF_ACTIVE,
    'Bundled active engine API; no Landnám call site found. Not a complete scene renderer by itself.')
add('camera', G, 'Camera — pan, zoom, follow, focus', BUILTIN,
    'packages/engine/src/render/camera.ts', 'Camera',
    'iso and flat camera control', 'viewport, zoom, centre tile/follow target, world height',
    'renderer, Controls', READY, REF_ACTIVE,
    'Verified camera.follow=false, zoom, centerOnTile/gestureTile. Landnám uses default follow; harness uses camera to frame site. Zoom-to-grip/orbit changes on freebuff 40b8d87 are in active 0.3.0-solar.1.')
add('controls', G, 'Controls — pointer/keyboard input mapped to engine camera/game', BUILTIN,
    'packages/engine/src/input/controls.ts', 'Controls; ControlCallbacks',
    'iso and flat interaction', 'host canvas/view, Camera, callbacks',
    'DOM pointer/wheel/keyboard events', READY, REF_ACTIVE,
    'TakeOnMount passes the PIXI canvas as `view` when not readOnly; readOnly landing fields pass undefined.')
add('cross-section', G, 'Cross-section renderer — terrain slice image', BUILTIN,
    'packages/engine/src/render/cross-section.ts', 'crossSectionImage, renderCrossSection, type CrossSectionImage',
    '2D vertical cross-section', 'world column/line, height/material sampling, image options',
    'Go WASM world heights/materials; Canvas/ImageData', READY, REF_ACTIVE,
    'Bundled active engine API. TakeOn editor has CrossSectionView; no Landnám call site found.')
add('scene-build-snapshot', G, 'Scene build + snapshot contract', BUILTIN,
    'packages/engine/src/scene/build.ts; packages/engine/src/scene/snapshot.ts', 'buildScene, createSceneSnapshot, snapshotScene, entitiesOfKind, SceneEntityKind',
    'view-agnostic entity list (iso and flat)', 'simulation entities/world; view kind',
    'Simulation; pure TS mapping', READY, REF_ACTIVE,
    'Bundled active engine API. Harness game.sceneSnapshot() returned {structure:9, rover:1} before and after view switch; State survives via engine save/resume and Landnám LandnamSync.')
add('pixi-mount-rover-game', G, 'mountRoverGame — PIXI adapter for rover field', BUILTIN,
    'packages/pixi-adapter/src/index.ts; Landnám vendor takeon-pixi-0.3.0.tgz', 'mountRoverGame, MountedRoverGame, MountSurveySceneOptions',
    'iso and flat (canvas uploaded as PIXI texture)', 'pixi namespace, stage, ticker, optional host view canvas, width, height, body, spec, seed, startView',
    '@takeon/engine createRoverGame; PIXI.Application; CanvasTexture', READY, REF_ACTIVE,
    'This is the actual path Landnám uses in TakeOnMount.tsx (PIXI.Application + mountRoverGame). It renders the engine Canvas2D output into a PIXI sprite; no extra 3D scene exists in this wrapper.')
add('pixi-mount-survey-scene', G, 'mountSurveyScene — PIXI adapter for survey scene', BUILTIN,
    'packages/pixi-adapter/src/index.ts; Landnám vendor takeon-pixi-0.3.0.tgz', 'mountSurveyScene, MountedSurveyScene',
    'iso', 'pixi namespace, stage, ticker, host view, width/height, seed (body/spec fixed to survey)',
    '@takeon/engine createSurveyScene; PIXI', READY, REF_ACTIVE,
    'Bundled in active @takeon/pixi 0.3.0; no Landnám call site found (Landnám survey preview uses its own screen).')
add('survey-scene', G, 'createSurveyScene — embeddable rover survey field', BUILTIN,
    'packages/engine/src/survey/scene.ts', 'createSurveyScene, surveySpec, defaultSurveyBody, surveySnapshot, applySurveyFraming, SURVEY_ZOOM, SURVEY_CHROME',
    'iso (closer 60° diorama; fixed survey framing)', 'canvas/RoverGame options; body defaults to europa; surveySpec() hauler with scoop, navcam, short scanner, long fuel',
    'IsoRenderer, Controls, Go WASM core', READY, REF_ACTIVE,
    'Bundled active engine (draw/fixture verified on TakeOn web /survey from default branch 3f6b7a1, where it rendered a full-screen cyan Europa rover scene). No Landnám call site found; Landnám does not import @takeon/ui.')
add('ui-takeon-survey', G, '@takeon/ui TakeOnSurvey / TakeOnMission React shells', BUILTIN,
    'packages/ui/src/TakeOnSurvey.tsx; packages/ui/src/TakeOnMission.tsx', 'TakeOnSurvey, TakeOnMission, SurveyScreen, MissionScreen',
    'HTML/CSS UI around iso/flat game canvas', 'RoverGame props, registry, callbacks, host theme',
    '@takeon/engine, React, @takeon/ui styles', UP, REF_DEFAULT,
    'Package @takeon/ui 0.3.0 exists in TakeOn repo but is NOT a dependency of Landnám; upstream demo/embed surface only.')
add('editor-takeon', G, 'TakeOnEditor — full editor workbench', BUILTIN,
    'packages/editor/src/TakeOnEditor.tsx (+ panels/, state.ts, useEditorSim.ts)', 'TakeOnEditor, EDITOR_SLOT_KEYS, Toolbar, EditorCard, BodyBrowser, Inspector, Viewport, MapsPanel, AnalysisPanel, RoverPanel, ConsolePanel, useEditorSim',
    'editor viewport (iso diorama/maps) + inspector panels', 'React host, editor state; engine + world data',
    '@takeon/engine, React, @takeon/editor', UP, REF_DEFAULT,
    'Not bundled by Landnám. Verified live on TakeOn production build at GET /editor (Moon 3D diorama, inspector, body browser, maps, rover panel, console; zero console errors).')
add('web-editor-route', G, 'TakeOn web route /editor', BUILTIN, 'web/app/editor/page.tsx', 'GET /editor',
    'browser page with 3D diorama + editor panels', 'web build/dev server', '@takeon/editor, Next.js app',
    UP, REF_DEFAULT, 'Captured at http://127.0.0.1:3400/editor from local `npm run build` + `npm run start` on default branch 3f6b7a1. Screenshot audit/evidence/raw/web/editor.png.')
add('web-survey-route', G, 'TakeOn web route /survey', BUILTIN, 'web/app/survey/page.tsx', 'GET /survey',
    'full-screen browser survey scene', 'web build/dev server', '@takeon/engine, @takeon/pixi, Next.js app',
    UP, REF_DEFAULT, 'Captured at http://127.0.0.1:3400/survey; rendered Europa survey field (cyan palette) with HUD controls; zero console errors.')
add('web-home-route', G, 'TakeOn web route /', BUILTIN, 'web/app/page.tsx', 'GET /',
    'browser home/launcher page', 'web build/dev server', 'Next.js app, route links',
    UP, REF_DEFAULT, 'Captured at http://127.0.0.1:3400/; links to /mission, /survey, /editor, /customize.')
add('web-customize-route', G, 'TakeOn web route /customize', BUILTIN, 'web/app/customize/page.tsx', 'GET /customize',
    'rover customization form + live preview', 'web build/dev server', '@takeon/engine PARTS/assembly, React/Next.js',
    UP, REF_DEFAULT, 'Captured at http://127.0.0.1:3400/customize; parts/stat preview. Landnám has its own colour picker and uses fixed defaultSpec.')
add('web-mission-launch-routes', G, 'TakeOn web routes /mission and /launch', BUILTIN,
    'web/app/mission/page.tsx; web/app/launch/page.tsx', 'GET /mission; GET /launch',
    'browser mission game and launch demo pages', 'web build/dev server', '@takeon/engine, @takeon/ui, Next.js app',
    UP, REF_DEFAULT, 'Present in default branch source; not captured in this audit. No Landnám call site (Landnám has its own game routes).')
add('flight-scene', G, 'Flight scene — createFlightScene / FlightSim / FlightView / BodyRaster', BUILTIN,
    'packages/engine/src/flight/scene.ts, sim.ts, view.ts, look.ts, craft.ts (captured from vendor 0.2.5 dist/flight)', 'createFlightScene, FlightSim, FlightView, flightSnapshot, FLIGHT_LOOKS, flightLookForBody, bodyTexture, BodyRaster, defaultCraftLook, drawCraft',
    '2D flight/approach view: textured body disc + limb + rocket craft + sky', 'canvas, FlightConfig (seed, duration, orbit sites), destination FlightBodyLook, craft FlightCraftLook, host progress',
    'Go WASM core flight bridge, Canvas2D, FlightView', READY, REF_FLIGHT,
    'Landnám imports this bundled tarball as @takeon/flight-engine and wires TakeOnFlight.tsx / TakeOnPocket.tsx. Captured with the exact tarball (flight025-*.png): Terra ocean/clouds/caps, Moon rocky with orange atmosphere halo #e8a070, Mars rocky. Single raster disc; clouds/caps/atmosphere baked, no separate layers.')
add('flight-look-default', G, 'FLIGHT_LOOKS presets — ocean, rocky, ice, gas, lava', BUILTIN,
    'packages/engine/src/flight/look.ts (vendor takeon-engine-0.2.5.tgz dist/flight/look.js)', 'FLIGHT_LOOKS; flightLookForBody; bodyTexture; BodyRaster',
    'flight body disc and limb (also usable as 2D impostor texture)', 'look kind, seed, colors, optional atmosphere/clouds/caps/rings/craters/lumpiness',
    'bodyTexture rasterizer; Canvas2D or ImageData', READY, REF_FLIGHT,
    'FLIGHT_LOOKS.rocky = {atmosphere:"#e8a070", caps:0.12}; ocean = clouds 0.5, caps 0.2; gas has atmosphere+rings; ice/lava variants. Moon capture proves airless body gets orange halo because Landnám passes destination look via lib/flight/looks.ts (only Mercury is exempted). No per-layer toggle exists.')
add('field-scene-webgl', G, 'mountFieldScene — WebGL2 mesh field (surface + orbit)', BUILTIN,
    'packages/engine/src/field/index.ts, scene.ts, render.ts, terrain.ts, meshes.ts, vehicle.ts, miner.ts, look.ts, dem.ts', 'mountFieldScene (also field styles regolith/rust/carbon/metal/ice, DEMs)',
    'orbit and surface (true WebGL2 mesh terrain, rover mesh, ship mesh, ore markers)', 'canvas/container, body, seed/style, mode orbit|surface',
    'WebGL2, embedded DEMs, meshes, PCG; builds only in main', UP, REF_MAIN,
    'Upstream main 5feacbc only; NOT in 0.3.0-solar.1 and not imported by Landnám. Verified via mountFieldScene: field3d-surface.png (kepler-rust, style rust, seed 4212, rover) and field3d-orbit.png (moon, regolith, seed 1969, ship).')
add('minimal-scenes', G, 'Minimal scenes — deposit, outpost, launch (read-only dioramas)', BUILTIN,
    'packages/engine/src/minimal/scene.ts', 'createMinimalScene? (kind "deposit"|"outpost"|"launch"); MINIMAL_ZOOM, MINIMAL_ELEVATION, MINIMAL_ROVER_SCALE',
    'iso read-only diorama, slow camera drift', 'body, seed, kind; props drawn but not simulated',
    'Go WASM core, createRoverGame, drawLaunch, setCameraElevation', UP, REF_MAIN,
    'Upstream main 5feacbc only (export absent from default 3f6b7a1 and active 0.3.0-solar.1). Not captured; source-only. Landnám Minimal is a separate host app not in this repo.')
add('audio-game', 'effects', 'GameAudio — procedural WebAudio SFX', BUILTIN,
    'packages/engine/src/audio/audio.ts', 'GameAudio; createRoverGame options.audio',
    'n/a (audio)', 'WebAudio context; game events', 'WebAudio API', READY, REF_ACTIVE,
    'Bundled active engine; TakeOnMount does not pass audio:false, so engine default applies. Not auditioned in this headless capture.')

# ── Rover modular parts, arm tools, rig layers, Curiosity-style part ───────
G = 'rover-part'
PART_NOTES = {
    'chassis': 'Frame drawn from chassis id; affects slots/armour/bin.',
    'wheels': 'Drivetrain sprite; rigid wheels, rocker-bogie arms or tracks.',
    'power': 'Solar wing S/XL or RTG silhouette; drives charge behaviour.',
    'battery': 'Battery tier; charge strip mirrors capacity/charge.',
    'tool': 'Mining tool; arm tier and tool head drawn by the rig.',
    'camera': 'Nav/pano/science camera; contributes mast and photo quality.',
    'scanner': 'Anomaly scanner range; scanner part drawn on rig.',
    'cargo': 'Cargo module; affects hold bin/visual cargo boxes.',
    'fuel': 'Aux/long fuel tank; extends flight/lander fuel range.',
}
for p in cat['parts']:
    add('part-' + p['id'], G, p['name'] + ' (' + p['category'] + ')', BUILTIN,
        'packages/engine/src/parts/catalog.ts', 'PARTS["' + p['id'] + '"] / getPart("' + p['id'] + '")',
        'iso (stock drawRover rig); flat small glyph uses topSheet hull/wheels/solar/mast subset',
        'RoverSpec.' + p['category'] + ' = "' + p['id'] + '" (validated by computeStats)',
        'render/rover.ts + render/rover-rig.ts; parts/assembly.ts; Go WASM core stats', READY, REF_ACTIVE,
        p['description'] + ' ' + PART_NOTES.get(p['category'], '') + ' Bundled in active 0.3.0-solar.1; captured in stock rig sheet. Landnám PlayerOutpostField mounts defaultSpec only (chassis-scout, wheels-rocker, power-solar-s, batt-cell, tool-scoop, cam-nav).')

G = 'arm-tool'
ARM_NOTES = {
    'tool-scoop': 'Part id doubles as catalog tool module; lower arm dip when mining.',
    'tool-drill': 'Part id doubles as catalog drill module; mining pose dips tool to ground.',
    'tool-gripper': 'Arm head only (not in PARTS catalog); captured in stock rig sheet.',
    'tool-cam': 'Arm head only (not in PARTS catalog); camera tool drawn on arm.',
}
for t in cat['armTools']:
    add('arm-' + t, G, 'Arm tool head ' + t, GEN,
        'packages/engine/src/render/rover-rig.ts', 'ARM_TOOLS; setArmTool("' + t + '")',
        'iso only (attached to drawRover tool-arm)', 'active RoverStats + arm tier 0..3 (upgrades.arm); setArmPose({swing,lift})',
        'rover-rig ARM_TOOLS; drawRover', READY, REF_ACTIVE,
        ARM_NOTES[t] + ' Animated by drawing pose only; no IK/grab physics. Captured in roverSheet arm tiers and tool variants.')

G = 'rover-rig-part'
RIG = [
    ('shadow', 0, 'Ground shadow ellipse under rover.'),
    ('tracks-far', 8, 'Far-side treaded track; drawn when wheels are tracks.'),
    ('wheels-far', 10, 'Far-side wheels / rocker arms; drawn for wheel drivetrains.'),
    ('chassis', 20, 'Main chassis body in rover colour; geometry varies by chassis id.'),
    ('charge-strip', 27, 'Battery charge indicators.'),
    ('cargo', 30, 'Cargo hold/bin; shows carried cargo boxes.'),
    ('solar', 40, 'Solar wing/array part; drawn when power is solar.'),
    ('solar-glint', 41, 'Time-driven glint highlight on solar wings.'),
    ('rtg', 42, 'RTG unit; drawn when power is power-rtg.'),
    ('dish', 46, 'Comms dish.'),
    ('camera-mast', 50, 'Camera mast; camera module/upgrade dependent.'),
    ('scanner', 52, 'Scanner head; scanner module dependent.'),
    ('tracks-near', 54, 'Near-side treaded track.'),
    ('wheels-near', 56, 'Near-side wheels / rocker-bogie arms.'),
    ('wheel-dust', 58, 'Dust puffs while moving.'),
    ('tool-arm', 60, 'Front manipulator arm; arm tier 0..3, tool head + swing/lift/mining pose.'),
    ('damage', 70, 'Smoke/sparks when durability is low.'),
    ('beacon', 78, 'Rover beacon lamp; time/power driven.'),
    ('headlights', 80, 'Night headlight cones when daylight is low.'),
    ('heading', 88, 'Heading indicator arrow rotated to facing (freebuff 40b8d87 added heading-aware rig).'),
]
for rid, order, desc in RIG:
    add('rig-' + rid, G, 'Rover rig layer ' + rid, GEN,
        'packages/engine/src/render/rover.ts (+ packages/engine/src/render/rover-rig.ts)', 'registerRoverPart id "' + rid + '" (order ' + str(order) + '); drawRover; listRoverParts',
        'iso (Canvas2D draw order); flat uses topSheet subset only',
        'RoverPaintContext: rover spec/stats/state, facing, time, daylight; p.rover and options',
        'SpriteSheet caches in rover-rig.ts; ROVER_SCALE; drawRover', READY, REF_ACTIVE,
        desc + ' All 20 built-in parts are exported as listRoverParts() in active 0.3.0-solar.1; registered part order controls draw order. WHEEL_FRAMES=12, TRACK_FRAMES=8, DISH_FRAMES=8, ARM_FRAMES=6, DAMAGE_FRAMES=4.')

G = 'rover-variant'
add('exploration-rover-part', G, 'Curiosity-style explorationRoverPart (single procedural painter)', GEN,
    'packages/engine/src/render/exploration-rover.ts', 'explorationRoverPart(options) → RoverPart id "exploration-rover", order 50, single face-sorted painter',
    'iso only; all 4 headings; 6 exposed wheels, open rocker-bogie arms, low deck, navcams, tool arm',
    'options.when?(paintCtx), optional options.bodyColors(paintCtx) => string[] agency gradient, optional projection ratios',
    'drawRover part registry; Canvas2D procedural vectors (no mesh/sprite file)', UP, REF_EXPLORE,
    'Captured from vendored takeon-engine-0.2.9.tgz (explorationSheet*.png): four headings, mining dip via sin(time*16), gradient option. Same source on main 5feacbc and codex/kes-552 13d874b. ABSENT from active 0.3.0-solar.1 (typeof explorationRoverPart === undefined). Not a fixed mesh/sprite; it is one assembled part painter replacing the stock rig when explicitly registered.')
add('high-oblique-rover-adapter', G, 'Landnám highObliqueRover adapter', HOST,
    'planet-hunters-experiment-1/web/lib/takeon/highObliqueRover.ts', 'installHighObliqueRover(engine, ...)',
    'iso (intended)', 'engine namespace exposing explorationRoverPart; document agencyGradient data attribute',
    'active @takeon/engine 0.3.0-solar.1 (lacks factory) → returns without effect', PROT, REF_LANDNAM,
    'Guarded no-op: `if (!engine.explorationRoverPart) return`. Only referenced by highObliqueRover.test.ts, never called by TakeOnMount or any screen. This is why the Curiosity-style rover is not visible in Landnám today.')
add('field-probe-glyph', G, 'Landnám field-probe glyph — footed camera probe', HOST,
    'planet-hunters-experiment-1/web/lib/takeon/fieldProbeGlyph.ts', 'installFieldProbeGlyph(engine) → rover part "field-probe-feet"',
    'iso (rover spec id "field-probe")', 'engine registry listRoverParts/registerRoverPart',
    'active @takeon/engine 0.3.0-solar.1', READY, REF_LANDNAM,
    'Installed only when rover.id === "field-probe" in TakeOnMount; suppresses tracks/wheels/wheel-dust for that spec and draws two line feet. Used by instrument-only probe flows, not the standard rover.')
add('rover-deploy', G, 'Rover unpack timeline — startRoverDeploy', GEN,
    'packages/engine/src/render/deploy.ts (freebuff 40b8d87; active 0.3.0-solar.1)', 'startRoverDeploy, updateRoverDeploy, roverDeployState, roverDeployPose, clearRoverDeploy, DEPLOY_LIFT',
    'iso (presentation pose fed to drawRover by host)', 'from tile (lander), to tile (rover), duration (default 4.2 s), dt',
    'render/rover.ts drawRover; pure presentation state (not saved)', READY, REF_ACTIVE,
    'Bundled in active engine; no Landnám call site found (PlayerOutpostField shows rover directly and renders no lander). Timeline stages: packed on deck (t<0.18), roll out folded (0.18–0.70), unfold (0.62–0.96).')

# ── Structures, props, landers, effects, lighting, weather ────────────────
G = 'structure'
STRUCT_NOTES = {
    'solar-array': 'Wired: PlayerOutpostField build button; flat glyph in STRUCTURE_GLYPHS. Draw verified in structureSheet.',
    'beacon': 'Bundled painter verified; no Landnám outpost build button (fields may still contain authored/saved beacons via LandnamSync).',
    'drill-rig': 'Bundled painter verified; no Landnám outpost build button.',
    'cache': 'Wired: PlayerOutpostField build button (costs stone) and Landnám stores cargo in it.',
    'refinery': 'Bundled painter verified; no Landnám outpost build button.',
    'habitat-frame': 'Wired: PlayerOutpostField build button; shown mid-build at progress 0.62 in structureSheet; constructionSheet shows 5→99% fill.',
    'habitat': 'Upgrade target (`buildable:false`); finished dome drawn by same painter; constructionSheet shows final habitat.',
    'launch-pad': 'Bundled painter verified; no Landnám outpost build button. Landnám LaunchPadView uses host PNG gantry from base-scene, not this painter.',
    'generator': 'Bundled painter verified; no Landnám outpost build button.',
    'pylon': 'Bundled painter verified; no Landnám outpost build button.',
}
for s in cat['structures']:
    if s['type'].startswith('lander-'):
        continue
    add('structure-' + s['type'], G, s['name'] + ' (' + s['category'] + ('' if s['buildable'] else ', not buildable') + ')', GEN,
        'packages/engine/src/render/entities.ts; registration sim/structures.ts', 'drawStructure(type="' + s['type'] + '"); STRUCTURES["' + s['type'] + '"]',
        'iso (procedural vector sprite at tile coords); flat (square glyph + Unicode mark in STRUCTURE_GLYPHS)',
        'Structure {type,pos,progress?,buffer?,facing?,cooldownUntil?}, camera zoom s, time, daylight, powered',
        'Canvas2D; getLanderKit switch for lander types; IsoRenderer/FlatRenderer', READY, REF_ACTIVE,
        STRUCT_NOTES.get(s['type'], '') + ' 0.3.0-solar.1 bundling; flat glyph table lives in render/flat-painters.ts. Landnám can paint custom `silo` via installLandnamStructureGlyphs in flat view.')

G = 'lander'
for k in cat['landerKits']:
    base_txt = ', '.join(k['base'])
    tiers = '; '.join(f"tier {i+1}: {t['name']} (+{', '.join(t['modules'])})" for i, t in enumerate(k['tiers']))
    add('kit-' + k['type'], G, k['name'] + ' kit — 4 build tiers', GEN,
        'packages/engine/src/world/lander-kits.ts; packages/engine/src/render/lander-rig.ts', 'getLanderKit("' + k['type'] + '"); listLanderKits(); drawLander; STRUCTURES["' + k['type'] + '"]',
        'iso (multi-sheet lander rig; composite sprite); flat (shaped lander glyph drawLanderGlyph)',
        'Structure.progress 0..1 (determines level + unfold), pos, time, daylight, powered',
        'Canvas2D sprite sheets; LANDER_SCALE=3.2; LANDER_LEVELS=4', READY, REF_ACTIVE,
        'Base modules: ' + base_txt + '. ' + tiers + '. Verified with active 0.3.0-solar.1: 31-frame landerSheet (tiers + deploy samples); full tiers captured in appendix. Bundled painter, but no Landnám screen calls drawLander/creates a lander structure (LandingScene uses its own SVG lander overlay; PlayerOutpostField renders no lander).')

add('lander-modules', G, 'Lander module sheets + animation clips (13 modules)', GEN,
    'packages/engine/src/render/lander-rig.ts; packages/engine/src/world/lander-kits.ts', 'landerModules; moduleLevel; landerDeploy; landerProgressFor; LANDER_LEVELS; drawLander',
    'iso only (2D sprite-sheet layers stamped in fixed z-order; dish/time sweep only)',
    'progress (0..1) → landerLevel + landerDeploy; fitted module set per kit/tier; time for dish/beacon',
    'SpriteSheet caches keyed by kit; Canvas2D', READY, REF_ACTIVE,
    'Module IDs: stage, legs, nozzles, bus, airbags, petals, ramp, mast, solar, dish, boom, rtg, beacon. Procedural frame counts: legs 6, petals 6, airbags 4, ramp 6, mast 6, solar 4, dish 8, boom 6; stage/nozzles/bus/rtg/beacon static or blink. No 3D pivots, no per-module world transforms, no clip files; modules appear/disappear by tier band and only the current tier interpolates. Dish sweep (time*0.35) and beacon blink (time mod 1.6) are cosmetic.')

G = 'anomaly-prop'
ANOM = ['wreckage', 'crystal-formation', 'magnetic-anomaly', 'fossil-traces', 'ice-vent', 'monolith']
ANOM_NAMES = {'wreckage': 'Wreckage', 'crystal-formation': 'Crystal formation', 'magnetic-anomaly': 'Magnetic anomaly',
              'fossil-traces': 'Fossil traces', 'ice-vent': 'Ice vent', 'monolith': 'Monolith'}
for a in ANOM:
    add('anomaly-' + a, G, ANOM_NAMES[a], GEN,
        'packages/engine/src/render/entities.ts (drawAnomaly); packages/engine/src/world/anomalies.ts', 'drawAnomaly(type="' + a + '"); generateAnomalies()',
        'iso (procedural vector prop); flat (circle glyph + ring in flat-painters.ts)',
        'Anomaly {id,type,pos,scanned,documented}, zoom s, time',
        'Canvas2D; simulation anomalies; Go WASM generation', READY, REF_ACTIVE,
        'Captured in structureSheet (appendix). Engine-generated scatter types for stock worlds; scanning/documented state changes outline/glow. Landnám fields generate standard anomalies; no custom Landnám anomaly art found.')

G = 'effects'
add('cargo-launch-overlay', G, 'drawLaunch — rocket + flame + smoke ascent overlay', GEN,
    'packages/engine/src/render/entities.ts', 'drawLaunch(ctx, x, y, s, age)',
    'iso only (2D overlay in screen coords, no camera perspective)', 'screen x/y, zoom s, elapsed age seconds (rise 92*s over 2.2 s; alpha fades 2.4–3.0 s)',
    'Canvas2D', READY, REF_ACTIVE,
    'Captured at ages 0.25/0.75/1.30/1.85/2.35 s in constructionSheet. Not a 3D rocket or physics sim: single vector rocket, fins, window band, gradient flame, 6 smoke ellipses. Bundled active engine; no Landnám call site found (PlayerOutpostField has no launch action; LaunchPadView uses PNG art).')
add('daylight-entity-lighting', G, 'Daylight shading + powered/night lights on entities', GEN,
    'packages/engine/src/render/renderer.ts; entities.ts; rover.ts; flat-terrain.ts', 'daylight argument to drawStructure/drawRover/drawLander/anomaly; powered flag; p.daylight in flat painters',
    'iso and flat (2D tint/glow approximations)', 'simulation time-of-day / daylight 0..1; powered; structure.storage/lamp state',
    'Canvas2D, Simulation clock', READY, REF_ACTIVE,
    'Verified indirectly in captures with daylight 1; code paints powered aura, night work-light ellipse, headlights, beacon, window glow for daylight < 0.4. No real-time 3D lighting rig or shadows; flat overview uses daylight to dim/shade glyphs.')
add('weather-events', G, 'Weather event presets — dust devil, dust storm, solar storm, meteor shower, cryo fog', GEN,
    'packages/engine/src/sim/weather.ts; Go core sim rules', 'WEATHER_INFO; BodyDef.weather rates; weather events in Simulation',
    'no dedicated sky/cloud layer; simulation modifiers + markers/HUD warnings (Landnám draws its own sky/backdrop)',
    'BodyDef.weather {eventType: rate}; sim tick; event timers (min/max durations in WEATHER_INFO)',
    'Go WASM simulation core; WEATHER_INFO display metadata', READY, REF_ACTIVE,
    'IDs: dust-devil (28–50 s), dust-storm (45–90 s), solar-storm (30–60 s), meteor-shower (18–34 s), cryo-fog (45–95 s). Effects are gameplay tuning (solar output, battery, cost, haze) and warning text/icons; they are not independent particle/atmosphere rendering layers. Moon default weather has solar-storm 0.9, meteor-shower 1.1; still no atmosphere layer.')
add('sprite-sheet-cache', 'texture', 'SpriteSheet cache + rover/lander sheets', GEN,
    'packages/engine/src/render/sheet.ts; rover-rig.ts; lander-rig.ts', 'SpriteSheet; createCanvas; hullSheet, wheelSheet, bogieSheet, solarSheet, rtgSheet, dishSheet, mastSheet; clearRoverSheets; clearLanderSheets',
    'iso (offscreen sprite frames pre-rasterised from vector painters)', 'sprite kind, bounds, density, cols, heading for new rig; cleared on palette/theme change',
    'Canvas2D offscreen canvases; cached keyed sheets', READY, REF_ACTIVE,
    'There are no JPEG/PNG model textures in the engine: parts and landers are procedural vector shapes rasterised into cached SpriteSheets. Freebuff 40b8d87 made heading part of cache key (`h${heading}/${key}`). Stock rover sheet frames are captured in roverSheet; lander frames in landerSheet.')

# ── Bodies, terrain, materials, biomes ────────────────────────────────────
G = 'body'
for b in cat['bodies']:
    add('body-' + b['id'], G, b['name'] + ' (' + b['id'] + ')', GEN,
        'packages/engine/src/world/bodies.ts; generated core data world/core-data.ts', 'BODIES["' + b['id'] + '"] / getBody("' + b['id'] + '"); registerBody',
        'iso voxel terrain + flat map; flight 2D disc (via FLIGHT_LOOKS); solar preview (via solar profiles)',
        'default seed ' + str(b['seed']) + ', size ' + str(b['size']) + '; optional override body (seed, climate, terrain, palette, weather, dem)',
        'Go WASM core terrain/DEM; biome & material tables; renderer', READY, REF_ACTIVE,
        f"type={b['type']}, kind={b['kind']}, dem={b['dem']}, biomesFlag={b['biomes']}, weather={json.dumps(b.get('weather') or {}, separators=(',', ':'))}. Bundled active 0.3.0-solar.1; captured landing surfaces for moon/mars/terra. Landnám maps mission targets onto a subset via takeonBodyForTarget and clones/authors bodies through buildLandnamBody (e.g. vesta/ceres→ceres, eros/itokawa/psyche→ironrock, unknowns→mars).")

G = 'dem'
add('dem-registry', G, 'DEM patch registry + sampler', GEN,
    'packages/engine/src/world/dem/index.ts', 'registerDem, getDem, sampleDem, type DemPatch',
    'iso/flat heightfield (and terrain analysis)', 'unique id, size, heights array (0..1 normalized), optional surfaceMaterials grid',
    'Go WASM world generation consumes registered DEM via body.dem', READY, REF_ACTIVE,
    'Used by Landnám TakeOnMount to register a solar landing DEM (`solar-v1-...`) and surface materials before mounting; verified indirectly via solarFieldEngine tests and wiring. Same hook also accepts host DEMs.')
for did, label in [('moon-imbrium', 'Moon — Imbrium DEM preset'), ('mars-jezero', 'Mars — Jezero DEM preset')]:
    add('dem-' + did, G, label, GEN, 'packages/engine/src/world/dem/generated.ts; Go core data go/data (DEM patch)', 'body.dem = "' + did + '"; sampleDem("' + did + '", x, y)',
        'iso/flat heightfield', 'fixed built-in patch data; body using the dem id', 'Go WASM core', READY, REF_ACTIVE,
        'Built-in observed-style DEM preset; rendered in landing-moon.png (seed 1969) and landing-mars.png (seed 4212). Not a generic Earth DEM.')

G = 'terrain'
add('terrain-generator', G, 'Procedural world generator — generateTerrain / findLandingSite / skinBiome', GEN,
    'packages/engine/src/world/terrain.ts; Go WASM core terrain.go/terrain_extensions.go', 'generateTerrain, findLandingSite, skinBiome',
    'iso and flat voxel world; landing site placement', 'BodyDef (seed, size, climate, biomes, dem, layers, weather), frame/window, world edits/save',
    'Go WASM core; noise utils; biome/material registries', READY, REF_ACTIVE,
    'Verified by landingSurfaces and fieldPair (Moon seed 1969, 9 structure builds placed on generated terrain). Same seed+body reproduces same site; Landnám launch preview uses zone longitude for solar DEM. Moon/Mars DEM presets replace/augment procedural height.')
add('world-layers', G, 'World-generation layer hook', BUILTIN, 'packages/engine/src/world/layers.ts', 'registerWorldLayer, unregisterWorldLayer, listWorldLayerIds, LayerGenerator',
    'iso/flat terrain content (layer-defined)', 'layer id, generator callback, body/world context', 'Go/TS world pipeline', READY, REF_ACTIVE,
    'Bundled extension point for extra terrain passes; no Landnám call site found (Landnám registers sandbox materials/biomes and DEMs instead).')
add('terrain-analysis', G, 'Terrain analysis — height/slope/reachability/cross-section', BUILTIN,
    'packages/engine/src/world/analysis.ts', 'heightField, slopeField, reachableMask, crossSection, analyzeTerrain',
    'analysis data (not visual); feeds editor panels/maps', 'world window, rover maxClimb/mobility', 'Go WASM world sampling; pure TS analysis', READY, REF_ACTIVE,
    'Bundled active engine; editor uses it. No Landnám call site found.')
add('surface-view', G, 'World ↔ surface-view projection helpers', BUILTIN, 'packages/engine/src/world/surface-view.ts', 'worldToSurfaceView, surfaceViewToWorld, surfaceHeightAtView, smoothedSurfaceCorners',
    'terrain smoothing/rotation helper for surface renderers', 'world frame, tile coords, rotation', 'pure TS', READY, REF_ACTIVE,
    'Bundled active engine; supports 0.3.0 continuous perspective. No direct Landnám call site found.')
add('body-kinds', G, 'Body kind presets — rocky-planet, earth-like, gaseous, moons, asteroids', BUILTIN,
    'packages/engine/src/world/kinds.ts', 'registerBodyKind, getBodyKind, listBodyKinds, bodyKindChain, resolveBodyKind, allowedBiomesForKind',
    'terrain/biome selection preset', 'kind id + defaults (size, climate, allowed biomes, material rules)', 'Go WASM rules + TS registry', READY, REF_ACTIVE,
    'Built-in kinds: rocky-planet, earth-like, gaseous, rocky-moon, ice-moon, c-type-asteroid, m-type-asteroid, s-type-asteroid. Landnám sandbox registers custom body kinds per target + life stage.')
add('body-authoring', G, 'Body authoring API — draft/clone/fork/validate/import', BUILTIN, 'packages/engine/src/world/authoring.ts', 'createBodyDraft, cloneBody, forkBody, instantiateBody, validateBody, parseBodyJson, bodyToJson, bodyToTypeScript, getBodyField, setBodyField',
    'authoring data; used by editor body browser', 'body JSON/draft, field edits', 'pure TS + registries', READY, REF_ACTIVE,
    'Bundled active engine; used by TakeOnEditor. Landnám uses cloneBody + buildLandnamBody (not the full draft UI).')
add('procedural-locations', G, 'GenerateLocation — deterministic procedural locations (v1)', GEN,
    'go/location.go (main 5feacbc; also codex/kes-551-procedural-locations @ d079e94)', 'GenerateLocation(LocationSpec); WASM bridge op "location"; mobile GenerateLocationJSON',
    'no renderer itself; yields stable bodyId + terrainSeed + normalized map coords', 'LocationSpec {version:1,id,parentId,bodyId,seed}; built-in non-gas template',
    'Go core location.go; host supplies scene via existing bodyId/terrainSeed API', UP, REF_MAIN,
    'Upstream main 5feacbc only; docs/procedural-locations.md notes no TypeScript wrapper/map UI/scene adapters yet and host must save inputs + core version. Not in active 0.3.0-solar.1 and not captured.')

G = 'material'
for m in cat['materials']:
    add('material-' + str(m['id']), G, f"Material {m['id']} — {m['name']}", BUILTIN,
        'packages/engine/src/world/materials.ts; go/data/materials.json', f"MATERIALS[{m['id']}]; registerMaterial".replace('[', '['),
        'iso terrain top/side voxel colours; flat tile fill', f"assigned per tile via biome/DEM surface materials; surface material id {m['id']} with colours {m['colors']}",
        'Go WASM terrain rules; materials table', READY, REF_ACTIVE,
        ('Air is empty/transparent; ' if m['id'] == 0 else '') + 'Bundled active 0.3.0-solar.1. Landnám registers additional custom materials for its biome palette and overrides Moon resource biomes with ids 128/129. No texture files: colour ramps only.')

G = 'biome'
BIOME_NOTE = {'crater-highlands': 'Landnám overrides material to 128 (iron-bearing custom material for Moon outpost costs).',
              'metallic-regolith': 'Landnám overrides material to 129 (titanium-bearing custom material for Moon outpost costs).',
              'cloud-platform': 'Gas/cloud biome platform; no atmospheric cloud volume layer.'}
for b in cat['biomes']:
    add('biome-' + b['id'], G, 'Biome preset — ' + b['id'], BUILTIN,
        'packages/engine/src/world/biomes.ts; Go core data go/data/biomes.json', 'registerBiome; getBiome("' + b['id'] + '"); body terrain.biomes/allow',
        'iso/flat terrain colour + surface material selection (chunked by body kind/temp/elevation)',
        'BodyDef.terrain.biomes on, allowed biome ids for body kind, chunk noise + climate; material mapping',
        'Go WASM terrain generator; MATERIALS table', READY, REF_ACTIVE,
        'Bundled active 0.3.0-solar.1. ' + BIOME_NOTE.get(b['id'], '') + ' Landnám may register host biome defs on top of these 11 plus 27 additional Landnám biomes.')

G = 'preset'
add('recipes', G, 'Crafting recipes — iron-plate, glass, water, alloy', BUILTIN, 'packages/engine/src/sim/recipes.ts; go/data/rules.json', 'RECIPES; getRecipe',
    'not visual; crafting UI/refinery and Landnám outpost recipe buttons', 'rover cargo inputs + energy; costs in rules.json', 'Go WASM simulation', READY, REF_ACTIVE,
    'Outputs: iron-plate (2 iron→1), glass, water, alloy (Ti-alloy). Landnám PlayerOutpostField crafts these from local cargo; included for completeness because material progression drives buildable visuals.')
add('landnam-biomes-materials', G, 'Landnám 38-biome palette + custom materials + body kinds', HOST,
    'planet-hunters-experiment-1/web/lib/takeon/sandbox.ts; lib/takeon/terrainColour.ts; lib/data/biomes.ts', 'registerLandnamSandbox, materialDefForBiome, biomeDefForBiome, buildLandnamBody, landnamBodyKindId; CUSTOM_MATERIAL_BASE',
    'iso/flat terrain colours + biome selection on Landnám targets', 'engine registry (registerMaterial/registerBiome/registerBodyKind); target climate + life stage + biome profile',
    'active @takeon/engine 0.3.0-solar.1; buildLandnamBody called in TakeOnMount', READY, REF_LANDNAM,
    'All 38 Landnám biome IDs: dust-basin, redrock-desert, crater-highlands, frozen-tundra, grassland-plains, temperate-forest, icefield, cryovolcanic, carbonaceous-rubble, metallic-regolith, cloud-platform, salt-flats, silica-regolith, obsidian-shelf, lava-fields, ash-plains, sulfur-flats, basalt-columns, mesa-badlands, iron-dunes, glacier-shelf, geyser-basin, crystal-caverns, methane-lakes, storm-bands, aquifer-caverns, lichen-steppe, tidal-flats, fungal-hollows, thermal-springs, glow-caverns, moss-meadow, coral-shallows, spore-forest, lumen-marsh, savanna, jungle-canopy, crimson-bloom. First 11 shadow/align with TakeOn built-ins; extras are registered at runtime with material ids from CUSTOM_MATERIAL_BASE; Moon resource overrides use explicit 128 (crater-highlands) and 129 (metallic-regolith).')

# ── Solar field, Earth base-scene, host-supplied art, flight looks ───────
G = 'solar-field'
add('solar-profiles', G, 'Solar profile catalog — 36 worlds (32 landable, 4 gas-only)', GEN,
    'go/solar.go; go/solar_style.go; go/solar_landing.go (main 5feacbc; shared with Landnám solar-preview runtime)', 'SolarProfiles(); SolarProfileByID; SampleSolarBody; SampleSolarPatch; SolarStyleVersion = 1',
    'orbit spherical samples and lat/lon surface patches (host renderer draws mesh)',
    'profile id, 32-bit seed, latitude, longitude; optional styleVersion; patches reject poles/dateline crossing',
    'Go solar runtime (WASM); Landnám vendor takeon-solar-preview-0.1.0.tgz', PROT, REF_SOLAR,
    '36 ids: mercury, venus, earth, mars, jupiter, saturn, uranus, neptune, moon, phobos, deimos, io, europa, ganymede, callisto, titan, enceladus, mimas, tethys, dione, rhea, iapetus, miranda, ariel, umbriel, titania, oberon, triton, eros, vesta, itokawa, ryugu, psyche, bennu, ceres, lutetia. Gas giants (jupiter, saturn, uranus, neptune) are not landable; captured profiles API marks 32 landable. Docs call it an initial seeded, stylized game model, not observational science or a mission scene. Landnám bundles the compact solar runtime and uses it behind NEXT_PUBLIC_TAKEON_SOLAR_PREVIEW or solarMining on /game/stage.')
add('solar-landing-preview', G, 'PrepareSolarLanding — landing patch preview + DEM source', GEN,
    'go/solar_landing.go; go/bridge (op solarLanding; Landnám lib/takeon/solarLandingPreview.ts)', 'PrepareSolarLanding(id, seed, lat, lon, step, w, h); loadLandingPreview/requestLandingPreview; landingDem; landingTerrain',
    'orbital sample + 81×81 surface patch (Landnám preview consumers: SolarSurface, SolarOrbitGlobe, TakeOnMount DEM)',
    'id, seed (stableSeed(targetId) in Landnám), styleVersion 1, latitude 0, longitude zoneLongitude(zone), step 0.08, 81×81',
    'vendor takeon-solar-preview 0.1.0 runtime (/takeon-go/solar.wasm, wasm_exec.js); Landnám MissionZone helpers', READY, REF_SOLAR,
    'Verified data wiring by source + Landnám tests; preview capture from solar-studio surface patch is a separate upstream preview (surface-*.png). Landnám validates centre sample equals orbital centre, maps biome→material and normalized radius→DEM, registers DEM before mount. Gated by solarPreviewEnabled / requireSolarTerrain; savedSolar identity restores DEM on resume. Preview-only identity, not a save contract for old missions.')
add('solar-studio-orbit', G, 'Solar studio — orbit mesh preview (36 profiles)', GEN,
    'go/cmd/solar-studio/main.go; go/cmd/solar-studio/index.html', 'GET / (studio), /api/mesh?id=&seed=; makeMesh',
    'orbit 3D-looking lit mesh on WebGL1 canvas (software-friendly 128–256 grid)', 'profile id, seed, view=orbit; drag/scroll',
    'Go 1.26.12 binary built from main 5feacbc; embedded NASA assets for selected bodies', PROT, REF_MAIN,
    'Development preview only. Captured on http://127.0.0.1:4343 with seed 42 for Earth/Moon/Mars (orbit-earth/moon/mars.png). Footer states “The playable map and surface scenes are not connected yet.” Landnám does not ship this studio.')
add('solar-studio-surface', G, 'Solar studio — surface patch preview', GEN, 'go/cmd/solar-studio/main.go (makeLandingMesh)', 'GET /api/landing-mesh?id=&seed=',
    'angled 81×81 patch mesh (lat 0, lon 0, step 0.08) on WebGL1 canvas', 'profile id, seed, view=surface; relief ×3',
    'Go main 5feacbc studio', PROT, REF_MAIN,
    'Captured surface-moon/mars/earth.png: nearly flat, low detail; status text says “Surface patch at 0° latitude, 0° longitude · vertical relief exaggerated · same seed and terrain field as orbit”. Code comment says not navigable or persisted. Not the TakeOn voxel world and not Landnám’s SolarSurface component.')
add('solar-observed-patch', G, 'Observed solar surface patch (NASA blend)', GEN, 'go/observed_patch.go; go/planetary_data.go; Landnám lib/takeon/solarObserved.ts', 'SampleObservedSurface; wasm op observedSolarPatch; observedCoverage; loadObservedPatch',
    'optional realism blend in Landnám SolarOrbitGlobe/SolarSurface; solar studio orbit colours',
    'profile id, step/width/height, zone; sampled R/G/B + elevationMeters for Mars/Moon',
    'Go observed/planetary assets in solar runtime; Landnám takeonObservedRuntime.ts', PROT, REF_MAIN,
    'Coverage in Landnám source: mars/moon = imagery-and-elevation; earth/mercury/venus/jupiter/saturn/neptune = imagery; others none. Used only when realism > 0 in preview components. Not integrated with Landnám voxel terrain or mission scenes.')

G = 'texture'
TEXTURES = [
    ('earth.jpg', 'Earth Blue Marble image map', 'go/data/planetary/earth.jpg', '2048×1024 NASA SVS Blue Marble mosaic; baked topographic shading, not a height map; solar studio Earth colour'),
    ('moon-lroc.jpg', 'Moon LROC colour mosaic', 'go/data/lunar/lroc_color_2k.jpg', 'LROC colour 2k equirectangular map; blended as geographic colour cue in solar studio Moon'),
    ('moon-lola.png', 'Moon LRO LOLA elevation map', 'go/data/lunar/ldem_4_uint.png', 'LOLA global elevation; studio uses 4× relief / status text says 7× for studio profile; shared with solar Moon height'),
    ('mars.jpg', 'Mars Viking image map', 'go/data/planetary/mars.jpg', 'NASA/JPL 1440×720 Mars image map; solar studio Mars colour'),
    ('mars-mola.png', 'Mars MOLA elevation map', 'go/data/planetary/mars_mola.png', 'Mars MGS MOLA 16 px/deg topography, 5760×2880, stored unsigned 16-bit PNG with +32768; relief exaggerated'),
    ('mercury.jpg', 'Mercury MESSENGER mosaic', 'go/data/planetary/mercury.jpg', 'NASA SVS MESSENGER global monochrome mosaic, 6132×3066; studio texture + generated relief'),
    ('venus.jpg', 'Venus image map', 'go/data/planetary/venus.jpg', 'NASA/JPL 1440×720 colour map; generated relief, not measured elevation'),
    ('jupiter.jpg', 'Jupiter cloud-top map', 'go/data/planetary/jupiter.jpg', 'NASA/JPL 720×360 atmospheric cloud-top composite; gas body (not landable)'),
    ('saturn.jpg', 'Saturn cloud-top map', 'go/data/planetary/saturn.jpg', 'NASA/JPL 720×360 atmospheric cloud-top composite; gas body (not landable)'),
    ('neptune.jpg', 'Neptune cloud-top map', 'go/data/planetary/neptune.jpg', 'NASA/JPL 720×360 atmospheric cloud-top composite; gas body (not landable)'),
]
for fid, name, path, desc in TEXTURES:
    add('tex-' + fid.replace('.', '-'), G, name, BUILTIN, path, 'embedded Go asset: ' + os.path.basename(path),
        'observed patch colours (observedSolarPatch) in Landnám preview components when realism > 0; solar studio orbit view', 'body profile using it; Go observed/planetary runtime',
        'Go embed in TakeOn planetary data; full runtime built by Landnám scripts/sync-takeon-go-wasm.sh', READY, REF_MAIN + ' / ' + REF_SOLAR,
        desc + '. Documented in docs/solar-biomes.md. Embedded in the full Go runtime Landnám builds via scripts/sync-takeon-go-wasm.sh; Landnám lib/takeon/solarObserved.ts consumes it through observedSolarPatch when realism > 0 (SolarOrbitGlobe/SolarSurface). Not a standalone PNG in public/, not in active @takeon/engine, and not toggled as a separate cloud/atmosphere layer. Orbit captures come from the upstream solar studio.')

G = 'host-renderer'
add('solar-orbit-globe-landnam', G, 'Landnám SolarOrbitGlobe — custom Canvas2D software globe', HOST,
    'planet-hunters-experiment-1/web/components/game/screens/SolarOrbitGlobe.tsx; lib/takeon/solarOrbit.ts', 'SolarOrbitGlobe; loadOrbitPreview; orbitMesh',
    'octant software-rasterised hemisphere on 2D canvas (menu/map/diorama overlay); optional observed blend',
    'targetId, zone, colours, scale, opacity, realism, landable, mapIcon, onReady/onError',
    'landing preview + orbit sample runtime; Landnám solarObserved runtime; no WebGL', PROT, REF_LANDNAM,
    'Gated behind solar preview / landing preview in LandingScene and map views. Uses spherical outline for Moon (targetId === "moon"); no atmosphere shell or independent cloud layer, no phase animation beyond sampled shading. Not a TakeOn renderer.')
add('solar-surface-landnam', G, 'Landnám SolarSurface — custom 81×81 Canvas2D relief preview', HOST,
    'planet-hunters-experiment-1/web/components/game/screens/SolarSurface.tsx; lib/takeon/solarSurfaceObjects.ts', 'SolarSurface; solarSurfaceObjects',
    'angled 2D isometric-ish 1200×800 canvas mesh with blur, shading and sparse surface objects',
    'targetId, zone, ground ramp, realism, onReady',
    'loadLandingPreview runtime; optional observed runtime; no TakeOn voxel engine', PROT, REF_LANDNAM,
    'Gated preview in LandingScene when solar preview flag is on. Same 81×81 DEM samples as landing field bridge; visual is a draft mesh with near-flat relief, not the voxel playable terrain and not a 3D model. Good candidate to replace with stock engine IsoRenderer or future real surface renderer.')
add('map-planet-3d-landnam', G, 'Landnám MapPlanet3D — WebGL procedural/sample globe (Hub Earth)', HOST,
    'planet-hunters-experiment-1/web/components/game/screens/MapPlanet3D.tsx', 'default MapPlanet3D; proceduralGlobe',
    'small WebGL globe in HubScreen (Earth target) + scan/map views', 'targetId, colours ramp, onReady, large',
    'loadOrbitPreview/loadLandingPreview runtime; procedural fallback noise sphere; WebGL', READY, REF_LANDNAM,
    'Used in HubScreen for Earth globe; procedural 112×56 sphere fallback uses body palette/lighting and 18 craters. No separate atmosphere rim or cloud layer (shading only). Not a TakeOn asset.')
add('flight-destination-look-landnam', G, 'Landnám flightDestinationLook / flightBodySpec mapping', HOST,
    'planet-hunters-experiment-1/web/lib/flight/looks.ts; lib/flight-body.ts', 'flightDestinationLook; flightBodySpec; flightBodyKind; PAD_ROCKET_PROFILE; ORBIT_ROCKET_PROFILE',
    'feeds FlightBodyLook to bundled flight engine (2D disc/limb)', 'target, returning flag; paletteForTarget',
    'bundled @takeon/flight-engine 0.2.5; lib/data palettes', READY, REF_LANDNAM,
    'Special-cases only mercury as airless rocky (no halo/clouds/caps); Earth-like → ocean with atmosphere #7cc4ff, clouds 0.5, caps 0.2; gas → gas with atmosphere+rings; asteroid lumpy; default rocky adds atmosphere hex(skyHorizon) and caps 0.1. Moon falls into default rocky → gets orange/baked halo, violating “Moon must not get an atmosphere layer”.')
add('rocket-sprite-landnam', G, 'Landnám rocket sprite overlay for flight scene', HOST,
    'planet-hunters-experiment-1/web/lib/flight/rocketSprite.ts', 'installRocketSprite; setCraft',
    '2D sprite/vector rocket drawn over flight view (replaces/overlays defaultCraftLook)', 'craft look sections + livery {hull, trim}',
    'bundled flight scene handle; Canvas2D or sprite overlay', READY, REF_LANDNAM,
    'Wired in TakeOnFlight.tsx; uses ORBIT_ROCKET_PROFILE upper-stage sections (white hull, blue trim default). It is a 2D rocket drawing with plume colour per engine, not a 3D mesh or separable stage animation in TakeOn.')

G = 'base-scene'
add('base-scene-terrain', G, 'drawBaseScene — procedural Earth base sky, hills and terrain', GEN,
    'packages/base-scene/src/index.js (branch codex/kes-562-earth-base-assets; vendored 0.1.19)', 'drawBaseScene; BASE_WORLD_COORDINATES; BASE_WORLD_GRID; layoutBaseFacilities; sampleBaseTerrain; BASE_SCENE_PARTS',
    'world-space procedural landscape (landscape, portrait, debug 10-unit grid); fixed camera projection changes with width/height',
    'ctx, width, height, {seed, facilities, rocketOnPad, environment, assets, debugCoordinates, dpr}',
    'Canvas2D only; no TakeOn engine/WASM; needs host images for facility props', READY, REF_ACTIVE + ' / vendor 0.1.19',
    'Active in Landnám HubScreen (environment:false, 4 facilities, BaseWorldCanvas animated sky placed behind it) and LaunchPadView (facilities:[], default environment:true, gantry PNG overlay) with seed 12612. The captured base-env.png is a harness reference render using environment:true with 4 facilities (same terrain/seed as LaunchPadView); it is NOT the exact HubScreen composition. World coords launchpad(-45,0), workshop(-15,0), storage(15,0), control(45,0); terrain samples -1.577/-0.708/+0.518/+1.117. Without host assets it paints sky/hills/terrain only — no facility art fallback. Same terrain function + seed for hub/launchpad, but different framing, sky source and prop sets.')
for aid, name, rel in [
    ('workshop-png', 'Hub workshop/hangar PNG', 'base/v7/structures/hangar.png'),
    ('control-png', 'Hub control/agency PNG', 'base/v7/structures/agency.png'),
    ('storage-png', 'Hub storage silo PNG', 'base/surface_silo_flat.png'),
    ('gantry-png', 'Hub/launchpad gantry PNG', 'base/v7/structures/launchpad.png'),
    ('rocket-png', 'Hub pad rocket PNG', 'base/kit/pad-rocket.png'),
]:
    role = {'workshop-png': 'BASE_SCENE_ASSET_MANIFEST.workshop', 'control-png': 'BASE_SCENE_ASSET_MANIFEST.control', 'storage-png': 'BASE_SCENE_ASSET_MANIFEST.storage', 'gantry-png': 'BASE_SCENE_ASSET_MANIFEST.gantry', 'rocket-png': 'BASE_SCENE_ASSET_MANIFEST.rocket'}[aid]
    add(aid, 'texture', name, HOST, 'planet-hunters-experiment-1/web/public/game/assets/' + rel, role,
        'sprite composited by drawBaseScene onto projected facility slot; gantry reused by LaunchPadView overlay',
        'base-scene assets map + seed 12612 + facility layout; image loaded by host',
        'Landnám host static files; Canvas2D drawImage', READY, REF_LANDNAM,
        'Production v7 bitmap art supplied to @takeon/base-scene 0.1.19. Gantry is also drawn directly in LaunchPadView (PAD_WIDTH 672, PAD_HEIGHT 592, PAD_SOCKET 360,476). Hub calls drawBaseScene with environment:false and places BaseWorldCanvas behind it; LaunchPadView hides facilities and overlays the gantry at the same terrain seed.')
add('workshop-plate-art', 'texture', 'Workshop window backdrop plates (mountains + gantry)', HOST,
    'planet-hunters-experiment-1/web/public/art/scenes/launchpad/launchpad-plate-landscape-left.png; launchpad-plate-landscape-right.png', 'AgencyWorkshopScreen CSS module background layers',
    'static 2D window backdrop (CSS composition only)', 'window aspect; launcher plate images',
    'Landnám host static files; CSS', READY, REF_LANDNAM,
    'Used by AgencyWorkshopScreen with CSS gradients. It does NOT call base-scene or TakeOn, so the workshop window shares no terrain, coordinates or renderer with Hub/LaunchPad. This is the concrete Earth-base/workshop terrain gap.')
add('base-world-canvas-landnam', G, 'Landnám BaseWorldCanvas — animated Earth base backdrop behind HubScreen', HOST,
    'planet-hunters-experiment-1/web/components/game/hub/BaseWorldCanvas.tsx; lib/world/world-sim.ts; lib/world/sky-calendar.ts', 'BaseWorldCanvas; WORLD_SCENE; createWorld; advance; applySky',
    '2D animated backdrop: sky gradient, stars, aurora/weather, sprites from WORLD_SCENE',
    'px, camera, time grade, biome, groundLine, launchTags, extraSky',
    'Landnám host sprites under public/game assets; Canvas2D + calendar sim; not TakeOn', READY, REF_LANDNAM,
    'Sits behind HubScreen’s base-scene canvas; adds weather/time-of-day sky the base-scene does not own. LaunchPadView does not mount BaseWorldCanvas. Its weather “clouds” are sky grading, not TakeOn atmosphere layers.')

G = 'flight-host'
add('flight-view-025-assets', G, 'Flight scene bundled renderer assets — sky, stars, body disc, craft section', BUILTIN,
    'vendor takeon-engine-0.2.5.tgz dist/flight/{look,view,craft,scene}.js', 'createFlightScene; FlightSim; FlightView; BodyRaster; FLIGHT_LOOKS',
    '2D flight view (approach and orbit), sky with stars, disc body + limb + rocket craft', 'FlightConfig, destination look, craft look, canvas',
    'Go WASM flight bridge; Canvas2D', READY, REF_FLIGHT,
    'Captured flight025-terra/moon/mars.png. The flight sky/star field and body disc are rendered by FlightView; there is no 3D body mesh or separate cloud layer. craft look is superseded visually by Landnám rocketSprite overlay in TakeOnFlight.')

# ── Landnám host scenes/adapters and missing-capability rows ──────────────
G = 'landnam-adapter'
add('takeon-mount-adapter', G, 'TakeOnMount — Landnám PIXI mount host', HOST,
    'planet-hunters-experiment-1/web/components/takeon/TakeOnMount.tsx', 'TakeOnMount; TakeOnMountHandle (move, build, craft, mine, snapshot, save, etc.)',
    'iso or flat (startView prop; Landnám screens pass iso; default flat only in component docs)',
    'missionId, adapter, bodyId, target?, rover?, startView, requireSolarTerrain, allowSolarFieldCreation, solarMining, readOnly, seedCargo/seedCache, onEvent',
    'dynamic import @takeon/engine 0.3.0-solar.1 + @takeon/pixi 0.3.0 + pixi.js; preloadCore("/takeon-engine/takeon-0.3.0-solar.1.wasm"); registerLandnamSandbox; installLandnamStructureGlyphs; optional installFieldProbeGlyph', READY, REF_LANDNAM,
    'Does not call installHighObliqueRover. Builds Landnám body via buildLandnamBody, applies terrain look, loads/resumes LandnamSync mission. When solar preview enabled/requireSolarTerrain, loads landing preview using the target and optional zone, registers `solar-v1-...` DEM + materials via registerDem, then mounts. LandingScene passes zone; PlayerOutpostField omits zone and depends on savedSolar identity. SavedSolar identity takes precedence on resume. Not a TakeOn repo file: this is the host adapter.')
add('landnam-sync', G, 'Landnám save/sync adapters — LandnamSync, SolarFieldSync, GuestSolarFieldSync', HOST,
    'planet-hunters-experiment-1/web/lib/takeon/LandnamSync.ts; SolarFieldSync.ts; GuestSolarFieldSync.ts; lib/takeon/snapshot.ts', 'LandnamSync; SolarFieldSync; GuestSolarFieldSync; read/save solar field identity',
    'persistence (not visual); restores same coreSnapshot/field identity across sessions',
    'missionId, coreSnapshot, solarFieldIdentity {bodyId, seed, styleVersion, longitude, zone?, palette}',
    'active engine save/resume; Landnám storage adapter', READY, REF_LANDNAM,
    'Maps Landnám structures to TakeOn types (e.g. launch-pad↔launchpad). Solar field identity rejects a saved field from another landing site/zone or an incomplete palette. This supports same-site persistence, but it does not by itself make planner/touchdown/route-map share a site.')

G = 'landnam-scene'
add('hub-screen', G, 'HubScreen — Earth base at the agency hub', HOST, 'planet-hunters-experiment-1/web/components/game/screens/HubScreen.tsx', 'HubScreen; BaseWorldCanvas backdrop; base-scene drawBaseScene + v7 assets',
    'landscape/portrait 2D hub scene; world-space base terrain + facilities + animated sky backdrop + Earth globe',
    'facilities list, seed 12612, v7 PNGs, timeGrade, Earth MapPlanet3D',
    '@takeon/base-scene 0.1.19, Landnám BaseWorldCanvas, MapPlanet3D/solar runtime', READY, REF_LANDNAM,
    'Captured in the real built Landnám app (raw/landnam/hub.png, stage preset hub-pad-l3&time=day): real HubScreen with BaseWorldCanvas animated sky behind base-scene terrain (environment:false) and 3 facilities (launchpad, hangar, control-station; source default has 4 including surface-silo). Earth globe is Landnám MapPlanet3D (solar samples/procedural fallback), not TakeOn terra voxel body. No workshop link to this terrain.')
add('launchpad-view', G, 'LaunchPadView — launchpad closeup', HOST, 'planet-hunters-experiment-1/web/components/game/LaunchPadView.tsx', 'LaunchPadView; drawBaseScene(facilities:[], seed 12612) + gantry PNG',
    'launchpad closeup window (2D)', 'width/height/dpr, seed 12612, gantry asset, fixed PAD_SOCKET (360,476)',
    '@takeon/base-scene 0.1.19 + host PNG', READY, REF_LANDNAM,
    'Captured in the real built Landnám app (raw/landnam/launchpad.png, stage preset ui-launch-review with player patch): LaunchPadView inside MissionLaunchControl, READY TO LAUNCH, Prospector on pad. Same base-scene terrain function and seed as HubScreen, but draws no facilities and overlays gantry PNG. So Earth base and launchpad share terrain in code (different framing/props); BaseWorldCanvas sky and facility art not shared.')
add('agency-workshop-screen', G, 'AgencyWorkshopScreen — workshop window', HOST, 'planet-hunters-experiment-1/web/components/game/screens/AgencyWorkshopScreen.tsx; .module.css', 'AgencyWorkshopScreen; CSS gradients + launchpad-plate-landscape-left/right.png',
    'static 2D window backdrop', 'window aspect; launcher plate art; CSS module', 'Landnám CSS/art only; no TakeOn or base-scene import', READY, REF_LANDNAM,
    'Captured in the real built Landnám app (raw/landnam/workshop.png, stage preset ui-rocket-workshop): real AgencyWorkshopScreen with CSS/PNG backdrop and rocket assembly UI. It shares NO terrain, seed, world coordinates or renderer with HubScreen/LaunchPadView. This is the workshop terrain gap.')
add('landing-scene', G, 'LandingScene — touchdown scene', HOST, 'planet-hunters-experiment-1/web/components/game/screens/LandingScene.tsx', 'LandingScene; SVG lander overlay + TakeOnMount(missionId="landing-${target.id}", zone, startView="iso", readOnly, no rover) + gated SolarOrbitGlobe/SolarSurface',
    'full-screen 2D landing screen: SVG lander/legs/flame/dust + optional stock iso field or solar preview',
    'target, atmo, zone? (LandingScreen passes zone from MissionOperationRoutes game.mission.customPlan?.zone); TakeOnMount missionId landing-<target>, no explicit seed/siteId; previews gated by NEXT_PUBLIC_TAKEON_SOLAR_PREVIEW==="1"',
    'TakeOnMount + @takeon/engine 0.3.0-solar.1; Landnám SVG overlay; solar preview runtime when env flag enabled', READY, REF_LANDNAM,
    'Captured in the real built Landnám app with NEXT_PUBLIC_TAKEON_SOLAR_PREVIEW=1 (raw/landnam/touchdown.png at 31% and touchdown-surface.png at 67%, stage preset solar-playtest + player patch + fixed Playwright clock): real LandingScreen/LandingScene on target Mercury zone east with fitted SVG lander; SolarOrbitGlobe (512×512) and SolarSurface (1200×800) canvases both render, and the TakeOnMount fallback is not mounted while solarReady. TakeOn bodyId for Mercury is mars (takeonBodyForTarget fallback); solar DEM identity is mercury/east/seed 38109070. Lander is a fitted SVG overlay, NOT TakeOn drawLander kit. Zone DOES flow from saved plan (MissionOperationRoutes passes game.mission.customPlan?.zone → LandingScreen → LandingScene → TakeOnMount zone prop and SolarOrbitGlobe/SolarSurface). TakeOnMount uses zone to load landing preview/DEM only when solarPreviewEnabled (env flag; LandingScene has no solarMining so the /game/stage bypass does not apply). Without the flag, zone has no terrain effect and the stock iso field uses the body default seed. missionId landing-<target> has no explicit seed/siteId and differs from outpost solarFieldId(target.id, zone); no rover.')
add('mission-planner-screen', G, 'MissionPlannerScreen — site/zone picker + plan save', HOST, 'planet-hunters-experiment-1/web/components/game/screens/MissionPlannerScreen.tsx', 'MissionPlannerScreen; zone select (planner-zone); saves plan',
    'UI picker only (no terrain/body renderer inside)', 'target + MissionZone selection; solar preview flag for zone UI gating; plan save',
    'Landnám mission data; no TakeOn renderer mounted', READY, REF_LANDNAM,
    'Captured in the real built Landnám app with NEXT_PUBLIC_TAKEON_SOLAR_PREVIEW=1 (raw/landnam/planner.png, stage preset ui-mission-planner + clicks): embedded MissionPlannerScreen shows the Landing site selector (East · 90° selected) for destination Mercury and inner-system map. Picker and saved plan exist; saved plan zone reaches touchdown via MissionOperationRoutes (game.mission.customPlan?.zone → LandingScreen/LandingScene) and is used by TakeOnMount when solar preview flag is on. Gap confirmed: no terrain/globe preview or site coordinates/seed shown inside the planner; it does not mount TakeOn or base-scene.')
add('player-outpost-field', G, 'PlayerOutpostField — persistent landing site field', HOST, 'planet-hunters-experiment-1/web/components/game/screens/PlayerOutpostField.tsx', 'PlayerOutpostField; TakeOnMount(missionId=siteId, bodyId, target, rover=defaultSpec(), startView="iso", requireSolarTerrain, solarMining)',
    'iso persistent site field with rover; build buttons cache / habitat-frame / solar-array; view toggle; saved habitat/construction',
    'siteId/target/site; defaultSpec rover; zone not passed prop; solar preview/requireSolarTerrain',
    'TakeOnMount + active engine 0.3.0-solar.1; LandnamSync save/load; solarField DEM runtime', READY, REF_LANDNAM,
    'Captured in the real built Landnám app (raw/landnam/outpost.png, stage preset solar-site-mining → ESTABLISH OUTPOST, stage guest mode): real persistent TakeOn iso field with solar DEM, stock defaultSpec modular rig rover, and saved site key solar:mercury:east in GuestSolarFieldSync localStorage. Observed saved field: TakeOn bodyId mars (Mercury falls back to Mars in takeonBodyForTarget), seed 4212, core body mars--mercury, DEM solar-v1-mercury-38109070-90 (81×81), landnamTerrain {bodyId: mercury, zone: east, seed: 38109070}. SolarMiningPreview/DeliveryScreen pass siteId=solarFieldId(target.id, zone), and saved solar identity restores DEM/palette. PlayerOutpostField itself omits the zone prop on TakeOnMount and relies on savedSolar, so a fresh field without a saved/created solar site cannot start (requireSolarTerrain). Gap confirmed: no lander object rendered (vendor README says PlayerOutpostField does not render player lander); only defaultSpec rover, no Curiosity-style rig; no route map.')
add('solar-mining-preview', G, 'SolarMiningPreview — solar mining field preview', HOST, 'planet-hunters-experiment-1/web/components/game/screens/SolarMiningPreview.tsx', 'SolarMiningPreview; TakeOnMount(requireSolarTerrain, allowSolarFieldCreation, solarMining, startView="iso")',
    'iso field preview with solar DEM', 'target, zone, rover; solarMining + flags', 'TakeOnMount + solar preview runtime', READY, REF_LANDNAM,
    'Another host scene that consumes the same solar landing preview/DEM bridge; gated. Rendered live in the outpost capture flow (solar-site-mining → ESTABLISH OUTPOST) but no dedicated PNG panel; source-verified only for its own controls.')
add('takeon-flight-screen', G, 'TakeOnFlight / TakeOnPocket — Landnám flight scene hosts', HOST, 'planet-hunters-experiment-1/web/components/takeon/TakeOnFlight.tsx; TakeOnPocket.tsx; lib/flight/rocketSprite.ts', 'TakeOnFlight (forwardRef handle steer/boost/snapshot/state); TakeOnPocket',
    '2D flight view on a single canvas inside Landnám transit/flight screens', 'FlightConfig, destination FlightBodyLook, craft FlightCraftLook, livery, host progress, onEvent/onSnapshot',
    'dynamic import @takeon/flight-engine 0.2.5 tarball; createFlightScene; installRocketSprite; PIXI not used', READY, REF_LANDNAM,
    'Wired in Landnám screens (TransitScreen/AnomalyFlight import types; TakeOnFlight mounted where used). Engine scene was captured directly from the same 0.2.5 tarball (flight025-*.png); Moon halo bug comes from destination look mapping.')

G = 'gap'
add('gap-curiosity-active-engine', G, 'Curiosity-style rover in the active Landnám engine', BUILTIN, 'packages/engine/src/render/exploration-rover.ts (branch codex/kes-552 13d874b / main 5feacbc) vs active takeon-engine-0.3.0-solar.1.tgz', 'explorationRoverPart (absent in 0.3.0-solar.1)',
    'iso 4-heading exploration rover', 'would require upgrading @takeon/engine or porting exploration-rover.ts and calling installHighObliqueRover',
    'active @takeon/pixi 0.3.0 + @takeon/engine 0.3.0-solar.1 mismatch', MISS, REF_ACTIVE + ' / ' + REF_EXPLORE,
    'Active engine exposes no explorationRoverPart; highObliqueRover adapter returns early and is never called. The part is available in vendored 0.2.9 archive/upstream branches and captured here. Real outpost capture (raw/landnam/outpost.png) shows the stock defaultSpec modular rig rover, not the exploration rover. This is the direct answer to “where is the Curiosity-style rover?”: not in the running Landnám engine today.')
add('gap-atmosphere-cloud-layers', G, 'Independent atmosphere and cloud layers on bodies', BUILTIN, 'packages/engine/src/render/renderer.ts; render/flat.ts; flight/look.ts (0.2.5); Landnám SolarOrbitGlobe.tsx / SolarSurface.tsx', 'no layer API / toggle found',
    'n/a (none in iso, flat, flight or solar preview)', 'would require new layer renderer/asset data independent of body texture and terrain',
    'would extend IsoRenderer / flight BodyRaster / solar globe', MISS, REF_ACTIVE + ' / ' + REF_FLIGHT,
    'Stock voxel views have no sky/cloud/atmosphere layer to toggle. Flight BodyRaster bakes clouds/caps/atmosphere into one disc texture and has a single config value per look (not separately animatable). Solar globe components draw sampled biome colours/shading only. Landnám BaseWorldCanvas draws sky/weather gradients, not a TakeOn atmosphere layer.')
add('gap-moon-airless-flight', G, 'Moon airless look in flight scene', HOST, 'planet-hunters-experiment-1/web/lib/flight/looks.ts; lib/flight-body.ts', 'flightDestinationLook',
    'flight body disc/limb', 'target moon default falls into `case default` rocky; atmosphere set from palette skyHorizon',
    'bundled @takeon/flight-engine 0.2.5', MISS, REF_LANDNAM,
    'Only target.id === "mercury" is special-cased with no atmosphere. Moon uses rocky with non-empty atmosphere (capture flight025-moon.png shows orange #e8a070 halo, caps 0.12 baked in). The engine does not add a separate layer, but the destination look itself carries an atmosphere value; to keep Moon airless set atmosphere undefined and caps 0 for airless targets or read body airless flag.')
add('gap-workshop-shared-terrain', G, 'Workshop window shares Earth base / launchpad terrain', HOST, 'planet-hunters-experiment-1/web/components/game/screens/AgencyWorkshopScreen.tsx (+ .module.css)', 'none — CSS gradients + plates',
    '2D window', 'would need to mount @takeon/base-scene drawBaseScene with same seed 12612/world coords or extract a shared background component',
    '@takeon/base-scene 0.1.19 is already bundled and used by Hub/LaunchPad', MISS, REF_LANDNAM,
    'Real captures confirm: Hub (hub.png) and LaunchPad (launchpad.png) use base-scene terrain, while Workshop (workshop.png) uses a separate CSS/PNG illustration. Lowest-effort fix: reuse drawBaseScene background + facilities or a shared base-site backdrop behind workshop panel.')
add('gap-landing-planner-terrain', G, 'Landing planner shows the chosen zone terrain', HOST, 'planet-hunters-experiment-1/web/components/game/screens/MissionPlannerScreen.tsx', 'zone picker only (planner-zone); no terrain render',
    'planner screen', 'needs SolarOrbitGlobe/SolarSurface preview or stock IsoRenderer seeded from previewLandingRequest(targetId, zone)',
    'solar preview runtime + existing LandingScene preview components', MISS, REF_LANDNAM,
    'Real planner capture (raw/landnam/planner.png) confirms the zone picker is visible with the preview flag on, but no terrain/globe preview renders inside the planner. Reuse landing preview identity so planner, touchdown and outpost agree.')
add('gap-touchdown-shared-site', G, 'One preview-independent site key across planner → touchdown → outpost → route', HOST, 'planet-hunters-experiment-1/web/components/game/MissionOperationRoutes.tsx; screens/LandingScene.tsx; screens/PlayerOutpostField.tsx; components/takeon/TakeOnMount.tsx', 'unique site descriptor/key (no shared contract found)',
    'touchdown, outpost field, planner preview, route map', 'unify site id (landing-<target> vs solarFieldId(target.id, zone)), pass zone explicitly to outpost TakeOnMount, show zone preview in planner; keep previewLandingRequest/landingTerrain/solarFieldIdentity',
    'TakeOnMount + solar preview runtime; NEXT_PUBLIC_TAKEON_SOLAR_PREVIEW gate', MISS, REF_LANDNAM,
    'Verified flow: MissionOperationRoutes passes game.mission.customPlan?.zone → LandingScreen → LandingScene; LandingScene passes zone to TakeOnMount, SolarOrbitGlobe and SolarSurface. TakeOnMount uses it to load landing preview/DEM only when NEXT_PUBLIC_TAKEON_SOLAR_PREVIEW==="1" (LandingScene has no solarMining bypass). SolarMiningPreview opens PlayerOutpostField with siteId=solarFieldId(target.id, zone); PlayerOutpostField omits zone and resumes savedSolar identity. Real captures confirm planner zone selector (East 90°) with no terrain preview, touchdown SolarOrbitGlobe+SolarSurface with SVG lander, and outpost at site solar:mercury:east with defaultSpec rover and no lander. Observed outpost saved field: TakeOn bodyId mars/seed 4212, core body mars--mercury, DEM solar-v1-mercury-38109070-90, landnamTerrain mercury/east/38109070. Remaining gaps: preview gating off → touchdown falls back to stock body default seed; landing missionId landing-<target> is not the outpost siteId and carries no explicit seed; planner has no terrain preview; route map and lander object are absent.')
add('gap-persistent-lander-object', G, 'Persistent lander object/viewport in the outpost field', HOST, 'planet-hunters-experiment-1/web/components/game/screens/PlayerOutpostField.tsx; vendor README-landnam.md', 'no lander placement or drawLander call',
    'iso outpost field', 'needs lander-viking/lander-pathfinder structure placed at touchdown site and drawLander wired in field renderer/outpost tools',
    'active engine already bundles drawLander, lander kits, 0.2.9 exploration rover', MISS, REF_LANDNAM,
    'Real outpost capture (raw/landnam/outpost.png) confirms no lander object: only the defaultSpec rover on the field, with build buttons cache/habitat-frame/solar-array. The lander kit painter exists in engine but no Landnám screen calls it; LandingScene uses a separate SVG overlay (touchdown.png). Model continuity gap between touchdown overlay and persistent field.')
add('gap-rover-route-map', G, 'Rover route map sharing the same site', HOST, 'planet-hunters-experiment-1/web/components/game/screens/MissionBoard.tsx; lib/mission-planner.test.ts', 'MissionBoard button “Plan rover landing (existing outpost route)”; no route map component found',
    'mission board / route planning', 'needs a renderer that reads the saved zoned mission/outpost site and draws path on the same body/zone frame',
    'saved mission + TakeOn world/DEM or solar preview; no dedicated map component exists', MISS, REF_LANDNAM,
    'Button and source-only test indicate zoned rover mission stays on landed TakeOn route after touchdown. Real planner and outpost captures show no route map; no rover route map component was found, and the route is not visualised on the same terrain/site in this repo.')
add('gap-3d-model-pivots-clips', G, '3D rocket/lander/rover models with pivots and animation clips', BUILTIN, 'active @takeon/engine 0.3.0-solar.1 (render/*.ts); main field/meshes.ts, vehicle.ts', 'no model files (.glb/.gltf/.fbx) found; procedural 2D rigs only',
    'iso 2.5D / flat 2D; main WebGL field is upstream only', 'would need 3D meshes, pivots, skeleton/clips or mesh-part transforms',
    'active engine + pixi; no 3D model pipeline', MISS, REF_ACTIVE,
    'Rover, lander, structures, rocket launch and flight body are procedural Canvas2D drawings/sheets. Parts have draw order and parametric poses but no 3D pivots, joints, or clip files. Main field (5feacbc) has WebGL rover/ship ore meshes, but not wired in Landnám and not rocket/lander asset packs.')
add('gap-construction-joint-animation', G, 'Part-by-part construction / deploy animation with joints', BUILTIN, 'packages/engine/src/render/entities.ts (habitat-frame); render/lander-rig.ts', 'progress fill; per-tier module unlock',
    'iso structure/lander', 'would need separable construction meshes/parts with pivots and timeline clips',
    'active engine', MISS, REF_ACTIVE,
    'Habitat construction is a clipped dome progress fill + finished dome swap; no scaffolding parts or cranes. Lander modules appear/disappear by progress bands; only active tier interpolates. Rocket launch is a 2D overlay. Draft-looking solar surface is also not production terrain.')

# CHUNK2B5




# ── Evidence basis: captured / harness-verified / source-verified ─────────
CAPTURED = {
    'iso-renderer', 'flat-renderer', 'iso-terrain-layer', 'terrain-generator',
    'dem-moon-imbrium', 'dem-mars-jezero', 'cargo-launch-overlay', 'sprite-sheet-cache',
    'exploration-rover-part', 'flight-scene', 'flight-look-default', 'flight-view-025-assets',
    'field-scene-webgl', 'solar-studio-orbit', 'solar-studio-surface',
    'base-scene-terrain',
    'web-editor-route', 'web-survey-route', 'web-home-route', 'web-customize-route',
    'editor-takeon',
    'hub-screen', 'launchpad-view', 'agency-workshop-screen', 'mission-planner-screen',
    'landing-scene', 'player-outpost-field'
}
CAPTURED |= {r['id'] for r in rows if r['id'].startswith('structure-') or r['id'].startswith('anomaly-') or r['id'].startswith('kit-') or r['id'].startswith('body-') and r['id'].split('-', 1)[1] in ('moon', 'mars', 'terra') or r['id'].startswith('tex-') or r['id'] in ('workshop-png', 'control-png', 'storage-png', 'gantry-png', 'rocket-png')}
HARNESS = {
    'flat-terrain-raster', 'camera', 'controls', 'scene-build-snapshot', 'pixi-mount-rover-game',
    'lander-modules', 'rover-deploy', 'daylight-entity-lighting',
    'solar-profiles', 'solar-landing-preview'
}
HARNESS |= {r['id'] for r in rows if r['id'].startswith('part-') or r['id'].startswith('rig-') or r['id'].startswith('arm-') or r['id'].startswith('material-') or r['id'].startswith('biome-')}
for r in rows:
    if r['id'] in CAPTURED:
        r['evidence_basis'] = 'captured (PNG panel)'
    elif r['id'] in HARNESS:
        r['evidence_basis'] = 'harness-verified (rendered/data via harness; no dedicated panel)'
    else:
        r['evidence_basis'] = 'source-verified only (not captured)'

# ── Validate + write CSV and JSON ─────────────────────────────────────────
ids = [r['id'] for r in rows]
dupes = sorted({i for i in ids if ids.count(i) > 1})
assert not dupes, f'duplicate ids: {dupes}'
for r in rows:
    assert r['status'] in (READY, UP, PROT, MISS)
    assert r['origin'] in (BUILTIN, GEN, HOST)
    assert all(r[c] for c in COLS), r['id']

csv_path = f'{OUT}/landnam-takeon-inventory.csv'
with open(csv_path, 'w', newline='', encoding='utf-8') as f:
    w = csv.DictWriter(f, fieldnames=COLS)
    w.writeheader()
    w.writerows(rows)

from collections import Counter
by_status = dict(Counter(r['status'] for r in rows))
by_origin = dict(Counter(r['origin'] for r in rows))
by_group = dict(Counter(r['group'] for r in rows))
payload = {
    'title': 'Landnám × TakeOn visual asset and scene inventory',
    'generated': '2026-12-17',
    'status_definitions': {
        READY: 'Shipped in a Landnám-bundled package/runtime or directly used by a Landnám screen; notes state when bundled but unwired in Landnám UI.',
        UP: 'Exists in a TakeOn branch/package not bundled or not active in Landnám (main 5feacbc extras, 0.2.9 exploration rover, editor/web app).',
        PROT: 'Development preview, draft procedural stand-in, or gated preview not production/navigable terrain.',
        MISS: 'Requested asset/capability not present in the active Landnám path or any examined branch; gap row.',
    },
    'origin_definitions': {
        BUILTIN: 'Code/data/art built into TakeOn or a bundled TakeOn package.',
        GEN: 'Generated at runtime from seeds, procedural painters, rigs, DEM/solar sampling. No external model/texture files.',
        HOST: 'Supplied, mounted or written by Landnám (or another host): adapters, scene screens, PNG art, CSS backdrop, custom solar previews.',
    },
    'counts': {'total': len(rows), 'by_status': by_status, 'by_origin': by_origin, 'by_group': by_group},
    'rows': rows,
}
with open(f'{OUT}/landnam-takeon-inventory.json', 'w', encoding='utf-8') as f:
    json.dump(payload, f, ensure_ascii=False, indent=2)
print('rows', len(rows))
print('by_status', by_status)
print('by_origin', by_origin)
print('by_group', by_group)
print('wrote', csv_path, f'{OUT}/landnam-takeon-inventory.json')
