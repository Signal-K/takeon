# Landnám × TakeOn — visual asset and scene audit

Date: 17 December 2026. Scope: audit report and evidence. No deploys, shared-data changes, or edits to TakeOn/Landnám source trees. All generated files are under `audit/`; the audit folder is committed and pushed to the TakeOn default branch as requested.

## What to look at first

- **Contact sheet 1 (primary):** [contact-sheet.png](evidence/contact-sheet.png) — real Landnám app screens (Hub, LaunchPad, Workshop, planner, touchdown, outpost) in section 7, plus Earth base, body views, landing surfaces, camera-switch survival, rovers, construction/manipulator, editor/survey routes.
- **Contact sheet 2 (full gallery):** [contact-sheet-appendix.png](evidence/contact-sheet-appendix.png) — all structures, anomalies, 31 lander frames, bundled flight views, solar patches, WebGL field, web routes.
- **Full inventory:** [landnam-takeon-inventory.csv](landnam-takeon-inventory.csv) and [landnam-takeon-inventory.json](landnam-takeon-inventory.json) — 197 rows, grouped variants, with source path, export ID, views, inputs, dependencies, status and notes.
- **Raw captures:** `audit/evidence/raw/` (PNGs + JSON metadata), including the real Landnám app captures in `audit/evidence/raw/landnam/` (`hub.png`, `launchpad.png`, `workshop.png`, `planner.png`, `touchdown.png`, `touchdown-surface.png`, `outpost.png`, `captures.json`); harness in `audit/evidence/harness/`.

**The three biggest surprises:**

1. **The Curiosity-style rover is real and rendered, but not in the engine Landnám mounts.** `explorationRoverPart` exists in TakeOn main, `codex/kes-552-exploration-rover`, and Landnám’s archived `takeon-engine-0.2.9.tgz`. The active `@takeon/engine 0.3.0-solar.1` does **not** export it (`typeof explorationRoverPart === "undefined"`). Landnám’s `highObliqueRover.ts` is a guarded no-op and is only referenced by its test. It is one assembled procedural part painter, not a fixed mesh or sprite.
2. **“Moon must have no atmosphere layer” is violated in Landnám’s flight path today.** The bundled flight engine bakes atmosphere into the body disc. `lib/flight/looks.ts` exempts only Mercury; Moon falls into rocky with `atmosphere: "#e8a070"` and `caps: 0.12`. The captured Moon flight view shows the orange halo. The voxel and solar preview paths do not add an atmosphere layer to Moon, but there is no independent layer to toggle anywhere.
3. **Earth base and launchpad share terrain; workshop does not — now confirmed in the real app.** HubScreen and LaunchPadView both call `drawBaseScene` from `@takeon/base-scene 0.1.19` with seed 12612; `AgencyWorkshopScreen` is CSS gradients plus two PNG plates. Real captures (section 3.6) show Hub and LaunchPad on base-scene terrain and Workshop on CSS plates. For landing sites, the saved plan zone does flow into touchdown (`MissionOperationRoutes → LandingScreen → LandingScene → TakeOnMount`): the real planner capture shows the zone selector (East · 90°) with the preview flag on, touchdown renders `SolarOrbitGlobe` + `SolarSurface` with an SVG lander, and the outpost opens the same site key (`solar:mercury:east`) with the stock `defaultSpec` rover. But solar terrain is gated by `NEXT_PUBLIC_TAKEON_SOLAR_PREVIEW`, touchdown and outpost use different mission IDs (`landing-<target>` vs `solar:<body>:<zone>`), the planner has no terrain preview, no route map exists, and the outpost field draws no lander.

Other notable findings:

- TakeOn’s active engine has **no 3D model or texture files** for rovers, landers, structures or rockets. They are Canvas2D procedural vector drawings and cached sprite frames. “3D” in the editor is the 2.5D isometric renderer.
- TakeOn `main` has a true WebGL2 field renderer (`mountFieldScene`) with mesh terrain, rover and ship, but Landnám does not bundle it. It is upstream only.
- Landnám’s active engine uses `CAMERA_ELEVATION_DEG = 60`, `TILE_W = 32`, `TILE_H = 28`, `TILE_Z = 8`. The old 0.2.7 archive note describes a Landnám-local 52° patch and 32×25×10 tiles. That patch is not in the active 0.3.0-solar.1 package.
- `startRoverDeploy` (unpack timeline) and `drawLander` are bundled in active 0.3.0-solar.1 but no Landnám screen calls them.

## 1. Provenance: branches, commits and what Landnám actually bundles

Working repository: `signal-k/takeon`, chat branch `freebuff/bac32c02aa735ab50828c314`. Upstream default (`git ls-remote --symref origin HEAD`):

```
ref: refs/heads/claude/rover-game-module-eq347o  HEAD
3f6b7a1473d132a34f725fc06b976db123c44cbd        HEAD
```

| Ref | Commit | Date | What matters here |
|---|---|---|---|
| **Default** `claude/rover-game-module-eq347o` | `3f6b7a1473d132a34f725fc06b976db123c44cbd` | 2026-12-12 | `@takeon/engine`/`pixi`/`ui`/`editor` 0.3.0. Has `IsoRenderer`, `FlatRenderer`, `drawRover`, `drawLander`, `createSurveyScene`, `drawLaunch`, pixi adapter, editor, web routes. Lacks `deploy.ts`, heading-aware rig changes, `explorationRoverPart`, `field/`, `minimal/`, solar studio. |
| **Freebuff** `freebuff/732cca0d3d686b5055b2e09c` | `40b8d87833ee4b4abec5a0a734fb43e9d5e8214c` | 2026-12-13 | Adds rover deploy timeline, heading-aware rig, camera grip/orbit-to-ground zoom, lander rig changes. This + solar patch is the base of Landnám’s active `takeon-engine-0.3.0-solar.1.tgz`. |
| **Freebuff mainline** `freebuff/732cca0d3d686b5055b2e09c-mainline` | `f0b4712d058388551bb306fdb1d2c80813c365e9` | — | Parallel Freebuff line; not bundled by Landnám. |
| **Main** `main` | `5feacbc3d8caeec077ce6b0483dca82f2659932d` | 2026-11-29 | Alternate line; dated earlier than default (2026-12-12), so it lacks the 40b8d87 changes. Adds WebGL2 `field/`, `minimal/`, `explorationRoverPart`, solar studio, solar/observed Go runtime, `GenerateLocation`, NASA maps. Not bundled in full by Landnám. |
| **Earth base** `codex/kes-562-earth-base-assets` | `0a6c3684b7f0be3ba59058fc8bf95a5e2a3b32c1` | 2026-12-07 | Only branch with `packages/base-scene` and `packages/solar-preview`. Landnám vendors `takeon-base-scene-0.1.19.tgz` and `takeon-solar-preview-0.1.0.tgz`. |
| **Exploration rover** `codex/kes-552-exploration-rover` | `13d874bdcf649a26a020c4bb07d0c3e10f16e063` | 2026-11-29 | `packages/engine/src/render/exploration-rover.ts` (`explorationRoverPart`), tests; not in 0.3.0-solar.1. |
| **Solar runtime** `106336206/kes-559-solar-runtime-kes551` | `29e2eac3083773678af5239660914ce0aec41824` | 2026-12-05 | Standalone Swift/solar runtime work; referenced by Landnám `takeon-revision.txt`. |
| **Solar WASM** `106336206/kes-559-build-a-solar-only-wasm-for-map` | `eeca24ca9aedbf336aadd9211363ba1e84b9aa4c` | 2026-12-05 | Compact solar-only WASM line. |
| **Solar review** `review/landnam-solar-modules` | `a3cb6039729589e3d60419fea22d3be250c49c91` | — | Optional planetary data modules. |
| **Procedural locations** `codex/kes-551-procedural-locations` | `d079e94350fc47e877008389355b0f585a9687b0` | 2026-11-26 | `GenerateLocation` foundation; no renderer. |
| **Show rover** `landnam/show-rover` | `7e048ca7658b1d3b60aa021ed4688ee5722308c6` | — | `showRover` option; ancestor of default. |
| **Simplified** `claude/landnam-simplified-version-gggep2` | `ab3d6ea52060c984ec1333267496899fd25ac12d` | 2026-11-22 | Field lighting/colour fixes; not bundled. |
| **Imagery** `kes-212/imagery-url` | `72a64176f605c6d0d8f062b145685abed8a11083` | 2026-12-11 | Locate imagery zip beside loaded core; not bundled. |
| **Landnám** `signal-k/planet-hunters-experiment-1` `cycle/12` | `2e171a7f13b62ce97af157205e81ec34dfdbc011` | 2026-12-16 | Auditor target. `origin/main` for comparison: `521b31ba775586a176caa7553fb7315511f63bce` (2026-12-09). Clone is clean. |

### What Landnám `cycle/12` has

From `web/package.json` and `web/package-lock.json`:

| Landnám dependency | Tarball | Active? | Contains |
|---|---|---|---|
| `@takeon/engine` | `takeon-engine-0.3.0-solar.1.tgz` (sha256 `aee0b51e…e7d90f`) | **Yes** | 0.3.0 + freebuff 40b8d87 changes + solar patch. Has `drawLander`, `startRoverDeploy`, `createSurveyScene`, `registerDem`, `IsoRenderer`, `FlatRenderer`. **No** `explorationRoverPart`, `mountFieldScene`, `createFlightScene`, `createMinimalScene`. WASM 3.86 MB. |
| `@takeon/pixi` | `takeon-pixi-0.3.0.tgz` | **Yes** | `mountRoverGame`, `mountSurveyScene`; wraps engine canvas as PIXI texture. |
| `@takeon/base-scene` | `takeon-base-scene-0.1.19.tgz` | **Yes** | `drawBaseScene`, world coordinates, terrain sampler, asset manifest. |
| `@takeon/solar-preview` | `takeon-solar-preview-0.1.0.tgz` | **Yes** | `loadSolarRuntime`; solar-only WASM (7.3 MB) loaded at runtime from `/takeon-go/solar.wasm` (generated into `public/takeon-go/` by `scripts/sync-takeon-go-wasm.sh`; gitignored build output). |
| `@takeon/flight-engine` | `takeon-engine-0.2.5.tgz` | **Yes (alias)** | Older engine package used only for flight: `FlightSim`, `FlightView`, `createFlightScene`, `FLIGHT_LOOKS`. Self-embeds WASM. |
| (archive) `takeon-engine-0.2.9.tgz` | sha256 `67f4ff58…ec7804` | No | Archived build containing `explorationRoverPart`. `highObliqueRover.ts` expects it; active 0.3.0-solar.1 lacks it. |

Documentation conflicts worth fixing later: `web/vendor/takeon/README-landnam.md` says 0.3.0 was built from `40b8d878…` (Freebuff), while `takeon-revision.txt` names `29e2eac…` (solar runtime branch). The README also explains the old 0.2.7 52° camera patch, which is not in active 0.3.0-solar.1 (60°).

Landnám maps mission targets onto TakeOn bodies in `web/lib/takeon/bodies.ts`: `bennu→bennu`, `itokawa/eros/psyche→ironrock`, `vesta/ceres→ceres`, `mars→mars`, `moon→moon`, `europa→europa`, `io→io`; fallback is `ironrock` for asteroids and `mars` otherwise. It then clones/authors a body through `buildLandnamBody` with Landnám biomes, colours and climate.

### Status and origin definitions used in the inventory

- **`ready in Landnám`** — shipped in a Landnám-bundled package/runtime or used directly by a Landnám screen. Notes say when it is bundled but not wired in Landnám UI.
- **`upstream only`** — exists in a TakeOn branch/package not active in Landnám (main `field/`/`minimal/`/editor, 0.2.9 exploration rover, NASA studio textures, etc.).
- **`prototype or placeholder`** — development preview, draft stand-in, or gated preview not production/navigable terrain.
- **`missing`** — requested capability/asset not present in the active Landnám path or any examined branch (gap row).

Origins: **built-in** (code/data/art in TakeOn or bundled package), **engine-generated** (runtime procedural painter, rig, sampled terrain/DEM/solar field; no external model/texture), **host-supplied** (Landnám adapter, scene screen, PNG art, CSS backdrop, custom solar preview component).

Inventory counts: 197 rows — 169 `ready in Landnám`, 11 `upstream only`, 7 `prototype or placeholder`, 10 `missing`; 95 built-in, 71 engine-generated, 31 host-supplied. The `evidence_basis` column marks each row `captured (PNG panel)` (63), `harness-verified` (84) or `source-verified only` (50), so source-only rows are not confused with captured assets. The real Landnám app captures moved `hub-screen`, `launchpad-view`, `agency-workshop-screen`, `mission-planner-screen`, `landing-scene` and `player-outpost-field` to `captured (PNG panel)`. Groups include body (11), material (15), biome (11), part (24), rig part (20), arm tool (4), structure (10), lander (3), anomaly (6), renderer (23), texture (17), terrain/DEM (10), solar field (5), Landnám scenes/adapters (10), gaps (10).

## 2. How the output was produced (real renderers, not drawings)

All panels are captures from TakeOn, Landnám-bundled packages, or the real Landnám Next.js app, built and run locally on 17 Dec 2026 with headless Chromium (Playwright) and Go 1.26.12. No AI art or concept images are used. The harness is `audit/evidence/harness/engine.html` + `harness.js`; it imports built engine dist modules and calls real renderers/painters, then saves `canvas.toDataURL()` and trims only white margins/labels with Pillow. The base and flight/rover captures have no post-processing on the rendering itself.

**What “local build” means here:**

- Stock/default build in the chat TakeOn worktree (`3f6b7a1`): `npm ci`, then `export PATH="$PWD/audit/.sources/tools/go/bin:$PATH" GOTOOLCHAIN=local; npm run build` (engine → pixi → ui → editor → web). Served with `npm run start -w takeon-web` (`next start -p 3400`, copies core WASM) at `http://127.0.0.1:3400`.
- Main build (`audit/.sources/wt-main`, `5feacbc`): `npm ci`; `npm run build -w @takeon/engine` (embeds a 46 MB Go WASM artifact, boots on first core call) and pixi/ui. Go tools built from `audit/.sources/wt-main/go` with `go build ./cmd/solar-studio`, `./cmd/solar-preview`, `./cmd/solar-style-grid`.
- Active Landnám engine capture: harness imports the unpacked Landnám vendor package `audit/.sources/unpacked/takeon-engine-0.3.0-solar.1/package/dist/index.js` and preloads its `dist/go/takeon.wasm` via `preloadCore()`. Structure/rover/lander/field/landing captures use this exact active dist. (Earlier stock captures from `3f6b7a1` were replaced by active 0.3.0-solar.1 captures.)
- Flight capture: harness imports the unpacked Landnám vendor `takeon-engine-0.2.5` dist and renders `FlightSim` + `FlightView` for Terra/Moon/Mars with `defaultCraftLook()`.
- Exploration capture: harness imports unpacked `takeon-engine-0.2.9` dist (`explorationRoverPart`, `drawRover`); 0.2.9 self-boots.
- Base-scene capture: harness imports unpacked `takeon-base-scene-0.1.19/package/src/index.js`, loads Landnám v7 PNG art from `web/public/game/assets/`, calls `drawBaseScene` at seed 12612.
- Solar studio: Go binary `audit/.sources/tools/solar-studio`, open at `http://127.0.0.1:4343` (logs `Solar studio: http://0.0.0.0:4343`). Captured seed 42, Earth/Moon/Mars orbit, and 0°/0° surface patches through UI clicks (`Generate`, `Orbit`, `Surface patch`). Screenshots are locator captures because WebGL canvas `toDataURL()` was blank.
- Static harness root: `http://127.0.0.1:4173` serving the chat workspace; browser launched with `--no-sandbox --disable-dev-shm-usage --enable-features=WebAssemblyUnlimitedSyncCompilation`. The shared preview browser blocks localhost, so Playwright ran locally in the VM.
- Web routes: `http://127.0.0.1:3400/editor`, `/survey`, `/`, `/customize` captured with headless Chromium at 1440×1000; `web/routes.json` records status, title, canvas sizes and zero console errors for all four.
- Real Landnám app (`audit/.sources/planet-hunters-experiment-1`, `cycle/12` @ `2e171a7`): Go 1.26.12 built `takeon.wasm` and `solar.wasm` from pinned TakeOn `29e2eac` (`audit/.sources/wt-solar`), synced into `web/public/takeon-go/` (gitignored); `npm ci`; `npm run build` with `NEXT_PUBLIC_TAKEON_SOLAR_PREVIEW=1 NEXT_PUBLIC_LANDNAM_ENV=staging NEXT_PUBLIC_LANDNAM_STAGE_GUEST_ENABLED=true`; served with `npm run start` on port 3001. Captured with `audit/.sources/browser/landnam-capture.mjs` through `/game/stage?preset=…` fixtures, Chromium `--host-resolver-rules=MAP staging.playlandnam.space 127.0.0.1`, localStorage guest mode. Raw PNGs + `captures.json` in `audit/evidence/raw/landnam/`.

**Exact servers, environment and reproduce commands:**

```bash
# From repo root /workspace/chats/bac32c02aa735ab50828c314 (separate shells or background)
python3 -m http.server 4173 --bind 127.0.0.1        # static harness root
npm run start -w takeon-web                          # Next.js 15 prod build at 0.0.0.0:3400 (runs copy:core)
./audit/.sources/tools/solar-studio                  # Go studio at 0.0.0.0:4343

# Environment used for every browser capture (Playwright scripts live in audit/.sources/browser/)
export ROOT=/workspace/chats/bac32c02aa735ab50828c314
export LD_LIBRARY_PATH="$ROOT/audit/.sources/sysroot/lib/usr/lib/x86_64-linux-gnu:$ROOT/audit/.sources/sysroot/lib/lib/x86_64-linux-gnu"
export FONTCONFIG_FILE="$ROOT/audit/.sources/sysroot/fonts.conf"
export PLAYWRIGHT_BROWSERS_PATH="$ROOT/audit/.sources/browser/browsers"
node audit/.sources/browser/rerun-all-stock.mjs      # active-engine sheets, catalog, fieldPair, landing
node audit/.sources/browser/rerun-sheets.mjs structureSheet constructionSheet   # only after harness edits
node audit/.sources/browser/flight025.mjs            # bundled flight tarball captures
node audit/.sources/browser/test-galleries.mjs       # exploration 0.2.9 + base-scene + sheets
node audit/.sources/browser/solar-capture.mjs        # seed 42 orbit/surface captures from :4343
node audit/.sources/browser/web-routes.mjs           # /editor /survey / /customize from :3400
node audit/.sources/browser/field-capture.mjs        # main WebGL2 mountFieldScene

# Real Landnám app (in audit/.sources/planet-hunters-experiment-1/web)
NEXT_PUBLIC_TAKEON_SOLAR_PREVIEW=1 NEXT_PUBLIC_LANDNAM_ENV=staging NEXT_PUBLIC_LANDNAM_STAGE_GUEST_ENABLED=true npm run build
NEXT_PUBLIC_TAKEON_SOLAR_PREVIEW=1 NEXT_PUBLIC_LANDNAM_ENV=staging NEXT_PUBLIC_LANDNAM_STAGE_GUEST_ENABLED=true npm run start   # port 3001
node audit/.sources/browser/landnam-capture.mjs      # real Hub/LaunchPad/Workshop/planner/touchdown/outpost
PYTHONPATH=audit/.sources/pylib python3 audit/.sources/build_sheets.py
PYTHONPATH=audit/.sources/pylib python3 audit/.sources/build_inventory.py
```

Every Playwright script launches Chromium headless with `--no-sandbox --disable-dev-shm-usage --enable-features=WebAssemblyUnlimitedSyncCompilation`. Solar studio captures use Playwright locator screenshots (WebGL canvas `toDataURL()` was blank); web route captures use a 1440×1000 viewport. The engine sheets are captured at 1400×1000 from `http://127.0.0.1:4173/audit/evidence/harness/engine.html`.

**What was not run or not verified:**

- Landnám was built and captured through account-free `/game/stage` fixtures with stage guest mode (`GuestSolarFieldSync` localStorage), not a PocketBase login or full authenticated `/game/<screen>` playthrough. No full mission loop was played end to end; captures are individual screens/states.
- Hub capture used `?time=day` because the local clock was 02:29 (night otherwise); LaunchPad and touchdown used small player-state patches (charted Mercury / fitted lander / descent clock); touchdown also froze `Date.now` with Playwright’s clock so the 8 s descent percentage stayed fixed for the screenshot; planner used UI clicks to open the planner and select East. These are recorded in `captures.json` and section 3.6.
- Hub capture logged one console resource error `Failed to load resource: net::ERR_UNSAFE_PORT`; all other captures logged zero console and page errors. The failing URL was not identified.
- Blender is not installed; the offline high-resolution Blender scripts in `tools/solar/` were not run.
- The solar surface previews are the upstream Go studio’s draft patch renderer, not Landnám’s React `SolarSurface`. They are labelled as such.
- `minimal/scene.ts` and `GenerateLocation` were checked from source only (upstream main), not captured.
- Audio was not auditioned.
- Landnám’s solar runtime files in `/takeon-go/` are gitignored build outputs; the clone contains the source scripts and tarballs. For these captures they were built locally into `public/takeon-go/` (gitignored) from pinned `29e2eac`; a fresh clone needs that pre-step or deployed copies.

## 3. What the renders show

### 3.1 Earth base terrain (contact sheet 1, section 1)

- `base-env.png`: **harness reference render**, not the exact HubScreen composition. It calls `drawBaseScene` from `@takeon/base-scene 0.1.19` + production v7 PNGs, seed 12612, 4 facilities, `environment: true`, so it shows base-scene’s procedural sky, blue ridge lines, green low-poly terrain, launchpad, workshop/hangar, storage dome, control/agency building with dish and rocket on pad. **Actual `HubScreen.tsx` calls `drawBaseScene` with `environment: false`** and places Landnám’s `BaseWorldCanvas` animated sky behind the result.
- `base-launchpad.png`: `drawBaseScene(..., {facilities: [], seed: 12612})` with default environment, then the gantry PNG (`BASE_SCENE_ASSET_MANIFEST.gantry`, `base/v7/structures/launchpad.png`) fitted with `PAD_WIDTH 672 × PAD_HEIGHT 592`, socket `(360, 476)`.
- Base-scene world anchors: launchpad `(-45, 0)` terrain −1.577, workshop `(-15, 0)` −0.708, storage `(15, 0)` +0.518, control `(45, 0)` +1.117. Landscape and portrait (460×800) change projection only; world coordinates stay fixed.
- Without `assets`, `drawBaseScene` paints only sky/hills/terrain. There is **no built-in facility art**.
- `HubScreen` places `BaseWorldCanvas` (Landnám animated sky/weather/star backdrop and sprites) behind the base-scene canvas with `environment: false`, so Hub’s base terrain is the same procedural ground but the sky comes from Landnám art. `LaunchPadView` uses base-scene’s built-in sky/hills.

### 3.2 Earth / Moon / Mars body views and landing surfaces (section 2)

- Top row: Go solar-studio orbit meshes at seed 42. Earth uses NASA Blue Marble image map + generated relief; Moon uses NASA LRO/LOLA elevation (relief exaggerated) + LROC colour; Mars uses NASA MOLA + image map. These are 3D-looking triangulated meshes in WebGL1, but the studio itself is a development preview and says the playable map/surface scenes are not connected.
- Bottom row: stock active-engine `IsoRenderer` landing sites, `showRover: false`, zoom 2.1:
  - Terra: body `terra`, seed 2024, landing site (63, 65), green coast/water palette. **This is TakeOn’s fictional Earth-like body, not Earth.** Landnám’s Hub Earth globe is a separate custom `MapPlanet3D` component.
  - Moon: body `moon`, seed 1969, DEM `moon-imbrium`, landing site (48, 48). No atmosphere layer.
  - Mars: body `mars`, seed 4212, DEM `mars-jezero`, landing site (55, 57).
- The white diamond tile outline is still drawn around the landing site even with `showRover: false`.
- Stock bodies with DEM presets: only `moon-imbrium` and `mars-jezero`. The other 9 stock bodies use procedural terrain.

### 3.3 Same rover field — oblique vs straight overhead (section 3)

- One active-engine `createRoverGame` on Moon seed 1969, 9 real structures built through the Go core (`cache`, `beacon`, `solar-array`, `drill-rig`, `generator`, `pylon`, `launch-pad`, `habitat-frame`, `refinery`) at x=48–49, rover ending at (48, 56).
- `field-iso.png`: `IsoRenderer`, zoom 2.0, focus tile (48, 52). `field-flat.png`: after `game.setView("flat")` and manual `zoom 4.2`, `focusTile({x:48,y:52})`.
- **State survival: `survives: true`.** `fieldPair.json` compares bodyId, seed, frame, home, rover (position/facing/variant), all 9 structures with position/facing/data, anomalies and weather before and after. They are identical. Only `view` changes (iso → flat) and zoom/framing. `sceneSnapshot` reports `{structure: 9, rover: 1}` on both sides.
- Caveat: a **flat view is a readable 2D top-down glyph map, not a rotated 3D camera**. Its first draw after switching always auto-fits the whole world (zoom 0.522; `field-flatWhole.png` in appendix). Manual zoom was needed to compare the site. This is a renderer quirk, not state loss.
- Landnám mounts `createRoverGame` via `mountRoverGame` (PIXI), which draws the same engine canvas into a texture. Landnám screens pass `startView="iso"`; flat view is bundled but not exposed in current Landnám UI.

### 3.4 Rovers, construction and manipulator (sections 4–5)

- Top rover row: `explorationRoverPart` from archived 0.2.9 — 4 headings, mining pose, agency gradient option. It has six exposed wheels, open rocker-bogie arms, a low instrument deck, camera mast and tool arm. It is a single face-sorted procedural painter, not separate stock parts, not a mesh, not a sprite.
- Bottom rover row: stock 0.3.0 rig from modular catalog parts. `drawRover` layers 20 registered parts (`shadow`, `tracks-far/near`, `wheels-far/near`, `chassis`, `charge-strip`, `cargo`, `solar`, `solar-glint`, `rtg`, `dish`, `camera-mast`, `scanner`, `wheel-dust`, `tool-arm`, `damage`, `beacon`, `headlights`, `heading`) around 24 catalog parts and 4 arm tool heads (`tool-scoop`, `tool-drill`, `tool-gripper`, `tool-cam`).
- Landnám `defaultSpec()`: `chassis-scout`, `wheels-rocker`, `power-solar-s`, `batt-cell`, `modules: [tool-scoop, cam-nav]`, colour `#c8d6e5`. No Curiosity-specific name or mesh exists in Landnám.
- Construction: Habitat Frame is a clipped dome progress fill and stroke inside one vector structure (`5% → 30% → 55% → 80% → 99%`), then swaps to finished habitat. No scaffolding parts, joints, cranes, or clips.
- `drawLaunch`: 2D overlay rocket + fins + window + gradient flame + six smoke ellipses driven by elapsed age (rise `92 × zoom × (age/2.2)^0.85`, fade 2.4–3.0 s). Captured at 0.25/0.75/1.30/1.85/2.35 s.
- Manipulator: arm tier 0–3 plus four tool heads; pose via `setArmPose({swing, lift})`; mining dips the tool with `sin(time*16)`; no inverse kinematics or per-object grab animation.

### 3.5 TakeOn web editor/survey routes (section 6)

- Local prod build of default `3f6b7a1`: `/editor` shows Moon 3D diorama viewport, identity/kind inspector, body list, map thumbnails, rover configuration and console; `/survey` shows the Europa survey rover field full-screen; `/` is the mission control launcher; `/customize` is a rover builder with stats. Zero console errors.
- These are upstream only. Landnám does not depend on `@takeon/editor` or `@takeon/ui`.

### 3.6 Real Landnám app screens (contact sheet 1, section 7)

Built from `cycle/12` @ `2e171a7` with `NEXT_PUBLIC_TAKEON_SOLAR_PREVIEW=1` (plus staging + stage guest flags), served on port 3001, captured with headless Chromium at 1440×1000 (planner/touchdown 1440×1100). Raw PNGs and metadata: `audit/evidence/raw/landnam/` (`captures.json`). The app was opened through its account-free `/game/stage?preset=…` fixtures; no PocketBase login. The real React screens rendered; the fixtures only supply player state and route the screen. Touchdown captures use a fixed Playwright clock to hold 31% and 67%.

| Capture | Real screen | Route / fixture | What it shows |
|---|---|---|---|
| `hub.png` | `HubScreen` | `preset=hub-pad-l3&time=day` | Real Hub with `BaseWorldCanvas` animated sky + `@takeon/base-scene` terrain (`environment:false`), Launchpad/Workshop/Agency hub facilities, `STEP 1 · CHART` card. One console resource error `net::ERR_UNSAFE_PORT`; no page errors. |
| `launchpad.png` | `LaunchPadView` inside `MissionLaunchControl` | `preset=ui-launch-review` + patch (charted Mercury, fitted lander, completed flyby/orbiter) | READY TO LAUNCH, Prospector on pad, `drawBaseScene(facilities:[], seed 12612)` + gantry PNG; 888×898 canvas; zero errors. |
| `workshop.png` | `AgencyWorkshopScreen` | `preset=ui-rocket-workshop` | Hangar/assembly bay with CSS gradients + launchpad plate PNGs; no canvas, no base-scene; zero errors. |
| `planner.png` | `MissionPlannerScreen` embedded in `MissionBoard` | `preset=ui-mission-planner` + clicks (`Plan another mission`, select East) | Landing site selector visible (`Standard site`, `Prime meridian · 0°`, `East · 90°`, `Far side · 180°`, `West · 90°`; East selected) because the build has the preview flag; inner-system map; no terrain preview; zero errors. |
| `touchdown.png`, `touchdown-surface.png` | `LandingScreen` / `LandingScene` | `preset=solar-playtest` + patch (`landingStartedAt` offset, fitted lander) + fixed clock | Target Mercury, zone east; fitted SVG lander; `SolarOrbitGlobe` (512×512) at entry 31% and `SolarSurface` (1200×800) at final approach 67%; `TakeOnMount` fallback not mounted while `solarReady`; zero errors. |
| `outpost.png` | `PlayerOutpostField` via `SolarMiningPreview` → `ESTABLISH OUTPOST` | `preset=solar-site-mining` + guest mode | Real TakeOn iso field with solar DEM, stock `defaultSpec` modular rig rover, saved site `solar:mercury:east` in `GuestSolarFieldSync` localStorage (`landnam-stage-guest-solar-v1:takeon.v1`); no lander object, no route map, no Curiosity rig; zero errors. Observed saved field: TakeOn `bodyId: mars`, `seed: 4212`, core body `mars--mercury`, DEM `solar-v1-mercury-38109070-90` (81×81), `landnamTerrain` `{bodyId: mercury, zone: east, seed: 38109070}`. |

- **Confirmed in the real app:** Hub and LaunchPad render base-scene terrain; Workshop renders CSS/PNG plates; the planner shows the zone selector when the preview flag is on but no terrain preview; touchdown renders `SolarOrbitGlobe` + `SolarSurface` and a fitted SVG lander; the outpost renders a real TakeOn iso field at `solar:mercury:east` with the stock `defaultSpec` rover and no lander.
- **Outpost body/seed caveat:** Mercury is not in `TAKEON_BODY_BY_LANDNAM_TARGET`; `takeonBodyForTarget` falls back to `mars`, so the saved TakeOn mission has `bodyId: mars`, `seed: 4212` and core body `mars--mercury`. The solar DEM identity is separate: `landnamTerrain` `{bodyId: mercury, zone: east, seed: 38109070}` and DEM `solar-v1-mercury-38109070-90` (81×81). So the site key and DEM are Mercury/east, but the underlying TakeOn body/seed is Mars.
- **Caveats:** stage fixtures/patches and guest mode (no PocketBase login); Hub `?time=day`; Hub console resource error; `SolarMiningPreview` itself has no dedicated panel (it was the live route to the outpost); the `TakeOnMount` fallback is not visible while `solarReady`; touchdown uses a fixed clock; no full mission loop or authenticated route was tested.

## 4. Answers to the Landnám questions

### 4.1 Where is the Curiosity-style rover?

**It exists as `explorationRoverPart`, but Landnám’s running engine cannot draw it today.**

- **Source:** `packages/engine/src/render/exploration-rover.ts` on TakeOn `main` (`5feacbc`) and `codex/kes-552-exploration-rover` (`13d874b`). The same painter is in Landnám’s archived `web/vendor/takeon/takeon-engine-0.2.9.tgz` (`package/dist/render/exploration-rover.js`). It is **not** in active `takeon-engine-0.3.0-solar.1.tgz`; harness check returned `stockSourceHasFactory = undefined`.
- **Export / part ID:** `explorationRoverPart(options?) → RoverPart { id: "exploration-rover", order: 50, when, draw }`. Register it with `registerRoverPart` and unregister the stock parts as the capture harness did. Options: `when(paintCtx)`, `bodyColors(paintCtx) => string[]`, optional projection ratios.
- **What it is:** one face-sorted procedural vector drawing assembled from six exposed wheels, open rocker-bogie arms, low instrument deck, camera mast and a tool arm. Four headings, optional agency body gradient, and a mining arm dip (`sin(time*16)`, drawing only). It is not a fixed mesh, not a PNG/sprite, and not built from the 20 stock rig layers. The 0.2.8 README also says Landnám “only selects the painter”; no full adapter/runtime upgrade shipped.
- **Where Landnám looked / what is wired:** `web/lib/takeon/highObliqueRover.ts` defines `installHighObliqueRover()`, but returns immediately if `engine.explorationRoverPart` is missing. Only `highObliqueRover.test.ts` references it; `TakeOnMount.tsx` never calls it. `PlayerOutpostField.tsx` mounts `defaultSpec()` and never selects the exploration part. Searched: engine index exports of 0.3.0-solar.1, `TakeOnMount.tsx`, `PlayerOutpostField.tsx`, `SolarMiningPreview.tsx`, `LandingScene.tsx`, `highObliqueRover.ts`.
- **Closest stock alternative in active engine:** `chassis-lab` + `wheels-rocker` + camera/drill modules drawn through the stock `drawRover` rig (Field Lab in section 4). That is a modular six-wheel-style rover, but it is not the Curiosity-style painter.
- **Captured proof:** `explorationSheet__exploration-heading-0..3.png`, `exploration-mining.png`, `exploration-gradient.png` from the 0.2.9 painter (contact sheet 1, section 4). The real outpost capture (section 3.6) shows the stock `defaultSpec` modular rig rover, not the exploration painter.

### 4.2 Which bodies are real 3D, which are discs or impostors, and which have independent atmosphere/cloud layers?

| Path | What it is | Independent atmosphere / cloud layer? |
|---|---|---|
| **Stock voxel bodies** (11 worlds: moon, mars, europa, ceres, bennu, io, terra, kepler-rust, frostmoon, ironrock, skyhaven) | 2.5D heightfield rendered by Canvas2D `IsoRenderer` (oblique projection, 60° camera elevation) and 2D `FlatRenderer` glyph map. No 3D body object. | **No.** No sky, cloud, or atmospheric layer exists in either voxel view. `WEATHER_INFO` events are simulation modifiers plus HUD metadata/icons, not visual atmospheric layers. Moon has none. |
| **Bundled flight bodies** (`@takeon/flight-engine 0.2.5`, used by TakeOnFlight) | 2D raster **disc/impostor** (`BodyRaster`/`bodyTexture`) drawn in `FlightView`; sky, stars, body disc, limb, rocket craft. | **No separate layer.** `FLIGHT_LOOKS` bakes clouds, caps, craters and atmosphere rim into one pixel texture; `atmosphere` is a single colour value. Changing it rebuilds the disc, not a toggleable layer. Captured Moon gets orange `#e8a070` halo (bug in Landnám mapping; engine default rocky look also carries it). |
| **Solar studio orbit** (`go/cmd/solar-studio`, main only) | Displaced-lit triangle mesh rendered in WebGL1. Development preview. Earth/Moon/Mars use NASA maps. | Atmosphere/clouds are texture/colour, not layers. Gas giants show cloud-top image maps. Not in Landnám runtime. |
| **Landnám `MapPlanet3D`** (Hub Earth globe) | Real WebGL mesh sphere built from seeded/procedural or solar samples; custom Landnám component. | No independent atmosphere rim/cloud layer; shading only. |
| **Landnám `SolarOrbitGlobe`** | Software-rasterised hemisphere mesh into 2D canvas ImageData; gated solar preview. Uses spherical outline for Moon. Captured in the real touchdown screen (section 3.6). | No separate atmosphere/cloud layer. |
| **Landnám `SolarSurface`** | Angled 81×81 relief mesh drawn on 2D canvas with blur/shading and sparse surface objects; gated preview. Captured in the real touchdown screen (section 3.6). | None. Draft preview only. |
| **TakeOn main `mountFieldScene`** (upstream only) | True WebGL2 mesh terrain, rover mesh, ship mesh; modes orbit/surface; looks regolith/rust/carbon/metal/ice. | Not bundled in Landnám. No separate cloud/atmosphere layer controls verified; orbit view is a globe/ship scene. |
| **Earth base `drawBaseScene`** | 2D projected low-poly terrain with seeded sky/hills or host sky behind it. Captured in the real Hub and LaunchPad screens (section 3.6). | No atmosphere layer. Hub’s animated sky/weather comes from Landnám `BaseWorldCanvas`, not TakeOn. |

**Can anything be toggled or animated separately?** Body palette/colour, terrain material lookup, flight look parameters (per body rebuild), weather simulation modifiers, and Landnám host sky/time-of-day are separate. There is **no API in any examined branch to toggle or animate atmosphere and cloud layers independently of the body disc/voxel terrain**. Moon: voxel and solar preview paths add no atmosphere; the bundled flight path currently does.

### 4.3 Can Earth base, workshop and launchpad share terrain? Can planner, touchdown, persistent outpost and route map use one site?

**Earth base trio — partial.**

| Landnám scene | Terrain today | Shared with others? |
|---|---|---|
| `HubScreen` | `drawBaseScene` (`@takeon/base-scene 0.1.19`) with `environment:false`, seed 12612, 4 facilities in the source default (captured `hub-pad-l3` fixture shows 3: launchpad, hangar, control-station; no surface-silo), v7 PNG assets, plus `BaseWorldCanvas` behind it. Captured in `hub.png`. | Uses the same terrain function/seed and world anchors as LaunchPadView. |
| `LaunchPadView` | `drawBaseScene(facilities:[], seed 12612)` default environment, then overlays gantry PNG at fixed socket. Captured in `launchpad.png`. | **Yes, shares terrain function/seed** with Hub; different framing and prop set, no BaseWorldCanvas sky. |
| `AgencyWorkshopScreen` | CSS gradients + `launchpad-plate-landscape-left.png` / `right.png`. Captured in `workshop.png`. | **No.** No base-scene, TakeOn, seed or world coordinates. Needs an adapter/background reuse. |

**Landing / outpost set — zone flows to touchdown, but the site contract is gated and split.**

| Landnám scene | What exists now | Site/seed continuity |
|---|---|---|
| `MissionPlannerScreen` | Site/zone picker (`planner-zone`) gated by solar preview; saves plan. Captured in `planner.png` (East · 90° selected). | **No terrain renderer in the planner.** The saved plan zone does reach touchdown: `MissionOperationRoutes.tsx` passes `game.mission.customPlan?.zone` to `LandingScreen`, which passes it to `LandingScene`. Gap confirmed: no preview/seed/site coordinates shown while choosing. |
| `LandingScene` (touchdown) | SVG lander overlay (capsule, legs, flame, dust, ring); `TakeOnMount(missionId="landing-${target.id}", zone, startView="iso", readOnly, no rover)`; gated `SolarOrbitGlobe zone` + `SolarSurface zone`; stock iso fallback. Captured in `touchdown.png` / `touchdown-surface.png`. | **Zone is passed** to `TakeOnMount` and both preview components. `TakeOnMount` uses it to call `loadLandingPreview(target.id, zone)` and register the solar DEM only when `NEXT_PUBLIC_TAKEON_SOLAR_PREVIEW === "1"` (LandingScene has no `solarMining`, so the `/game/stage` bypass does not apply). Without the flag, zone has no terrain effect and the stock field uses the body default seed. Real capture confirms `SolarOrbitGlobe` + `SolarSurface` render with zone east and the `TakeOnMount` fallback is not mounted while `solarReady`. No explicit `seed`/`siteId`; mission ID differs from outpost; lander is not the engine kit. |
| `SolarMiningPreview` | `TakeOnMount(missionId=solarFieldId(target.id, zone), zone, requireSolarTerrain, allowSolarFieldCreation, solarMining, startView="iso")`. Rendered live in the outpost capture flow; no dedicated panel. | Creates/resumes the actual solar landing field; opens `PlayerOutpostField` with `siteId=solarFieldId(target.id, zone)`. Gated by preview flag or `solarMining` on `/game/stage`. |
| `PlayerOutpostField` (persistent site) | `TakeOnMount(missionId=siteId, bodyId, target, rover=defaultSpec(), startView="iso", requireSolarTerrain, solarMining)`; saves/loads field + habitat; builds cache/habitat-frame/solar-array. Captured in `outpost.png`. | **Persistent field + saved DEM work** via `SolarFieldSync` / `readSolarFieldIdentity`. `siteId` comes from `solarFieldId(target.id, zone)` in callers (SolarMiningPreview / DeliveryScreen). PlayerOutpostField itself omits `zone` on TakeOnMount and relies on savedSolar; `requireSolarTerrain` fails on a fresh unsaved site. Real capture confirms site `solar:mercury:east`, stock `defaultSpec` rover, no lander object. Observed saved field: TakeOn `bodyId: mars`, `seed: 4212`, core body `mars--mercury`, DEM `solar-v1-mercury-38109070-90` (81×81), `landnamTerrain` `{bodyId: mercury, zone: east, seed: 38109070}`. |
| Rover route map | `MissionBoard.tsx` has “Plan rover landing (existing outpost route)”; `lib/mission-planner.test.ts` describes a zoned rover mission staying on the landed TakeOn route after touchdown. | **No route-map component found.** Real planner and outpost captures show no route map; no map renders the route on the same site. |

**Available now and what is missing:**

- A reusable identity contract already exists in code: `previewLandingRequest(targetId, zone)` sets `seed = stableSeed(targetId)`, `styleVersion = 1`, `latitude = 0`, `longitude = zoneLongitude(zone)`, `step = 0.08`, 81×81. `landingTerrain()` maps it to normalized DEM + surface materials; `solarFieldId()`/`solarFieldIdentity()` produce and save the site key; `TakeOnMount` registers the DEM with `registerDem` and saves/restores `landnamTerrain` identity; orbit preview validates that its centre matches the landing centre.
- **Available now (confirmed in real captures):** persistent outpost field with saved DEM/site id (`solar:mercury:east`); planner picker whose saved zone reaches landing; touchdown screen that passes zone to TakeOnMount and preview components; solar preview components; Base scene terrain shared by Hub/LaunchPad; Landnám sync adapters. Real captures were run with the preview flag on; without it, source says the planner zone selector is hidden and touchdown falls back to the stock iso field. Mercury currently maps to TakeOn body `mars` (seed 4212) while the solar DEM identity is `mercury/east/seed 38109070`; the site key and DEM are Mercury/east, but the underlying TakeOn body/seed is Mars.
- **Needs a new adapter/fix:** make touchdown and outpost share one site key (`landing-<target>` vs `solar:<body>:<zone>`), pass `zone` explicitly in PlayerOutpostField instead of relying on savedSolar, and make it work consistently outside the preview flag; add an explicit Mercury body mapping if Mercury-specific body/seed/palette is wanted (currently Mercury falls back to Mars body/seed 4212); mount base-scene in workshop.
- **Needs a new renderer/UI:** planner terrain preview, rover route map, persistent lander object in the outpost field, and convergence of LandingScene’s SVG lander with engine lander art.
- **Upstream not to confuse:** `GenerateLocation` (`go/location.go`, main) gives a deterministic body/terrainSeed, but has no TypeScript wrapper or scene/map adapters and is not wired to Landnám.

### 4.4 Which rocket, lander, rover and construction parts are independently movable and animated?

| Machine | Independent pieces / animation today | Missing or misleading |
|---|---|---|
| **Rocket (launch)** | `drawLaunch` draws rocket body, nose, window, fins, gradient flame and six smoke ellipses as one 2D overlay driven by `age`. | No separable stages, no pad-arm motion, no 3D pivots/clips, no physics; a drawing, not a model. `drawLaunch` is exported from `render/entities.ts` (not engine index). No Landnám call site found; the real LaunchPadView capture shows a static PNG rocket on the pad. |
| **Rocket (flight)** | `FlightSim` drives flight state; `FlightView` draws sky/stars, body disc and craft. `defaultCraftLook()` has an array of `CraftSection` (length, r0, r1, colour), plume colour; Landnám `rocketSprite.ts` overlays a 2D rocket with livery and ORBIT upper-stage profile. | Single 2D drawn craft; no stage separation/pivot animation in flight view. `FlightBodyLook` bakes clouds/caps/atmosphere. Moon halo bug. |
| **Lander** | Two kits: `lander-viking` (stage, legs, nozzles, bus; + mast / dish+solar / boom+rtg+beacon) and `lander-pathfinder` (bus, airbags, petals; + ramp / mast+solar / dish+boom+beacon). `drawLander` composes sprite sheets by progress band; dish steps 8 frames over time, beacon blinks; legs 6, petals 6, airbags 4, ramp 6, mast 6, solar 4, boom 6 frames. | Composite 2D rig, not independent world-space modules; modules appear/disappear by tier and only current tier interpolates; no clip files/pivots. Exported `drawLander` bundled but **no Landnám screen calls it**. Real touchdown capture shows a separate SVG lander overlay; real outpost capture shows no lander. `startRoverDeploy` exists (packed→roll→unfold) but is unused and presentation-only. |
| **Rover (stock)** | 24 catalog parts, 4 arm tools, 20 draw layers. Arm tier 0–3, tool heads (scoop/drill/gripper/camera), `setArmPose` swing/lift, mining dip; wheel/track/dish/damage frame sets; heading-aware sheets; solar glint, dust, lights, beacon, damage smoke; freebuff 40b8d87 added heading-dependent cache and deploy. Real outpost capture shows the stock `defaultSpec` rig. | Assembly is drawn as layers; no suspension IK, wheel-ground physics visuals or per-part 3D pivots. Exploration rover is a **single part** that replaces the stock rig, not a set of independent modules. |
| **Construction** | Habitat Frame progress fill 0–1 inside one vector dome, then finished habitat; structure lights/pulses; lander deploy tiers. | No part-by-part build animation, scaffolding, cranes, jointed arms or clips. Draft solar surface is not a construction system. |

**Model continuity and viewport gaps to call out:** LandingScene lander SVG ≠ engine lander kit ≠ outpost field (no lander). Hub/LaunchPad base-scene bitmaps ≠ workshop CSS plates. Voxel rover never appears in the Curiosity painter; exploration painter exists only outside active engine. Active engine has no 3D model files; the main-only WebGL field is the only true 3D terrain/vehicle path. Real captures confirm the SVG lander at touchdown, no lander in the outpost, and the stock `defaultSpec` rover on the outpost field.

## 5. One-page priority list — reuse, update the import, build the gap

Ordered with the biggest surprises and blockers first. Each row names the Landnám scene and the TakeOn asset or API.

| # | Action | Landnám scene | TakeOn asset / API and outcome |
|---|---|---|---|
| 1 | **UPDATE THE IMPORT** | `PlayerOutpostField`, `SolarMiningPreview`, any rover field via `TakeOnMount` | Port `explorationRoverPart` (`render/exploration-rover.ts`, `explorationRoverPart()` + `registerRoverPart`) into the active `0.3.0-solar.1` line, then replace the `highObliqueRover.ts` no-op with a real call. Do not downgrade: the active line has 40b8d87 deploy/heading/zoom changes that main lacks. Real outpost capture shows the stock `defaultSpec` rig. **Blocker: the Curiosity-style rover is in vendor/upstream code but cannot render in Landnám.** |
| 2 | **BUILD THE GAP (small fix)** | `TransitScreen` / `TakeOnFlight` | Bundled flight engine `FlightBodyLook`; in Landnám `lib/flight/looks.ts` set `atmosphere: undefined, caps: 0` for Moon/airless targets. Engine `FLIGHT_LOOKS.rocky` (`#e8a070`) is the baked cause; no layer exists. **Blocker: Moon currently shows an orange atmosphere halo.** |
| 3 | **FIX THE ADAPTER** | `MissionPlannerScreen` → `LandingScene` → `PlayerOutpostField` → route handoff | One site key from `previewLandingRequest` / `landingTerrain` / `solarFieldId` / `registerDem`. LandingScene already passes the saved plan zone to `TakeOnMount`, but terrain loads only with `NEXT_PUBLIC_TAKEON_SOLAR_PREVIEW=1`; outpost omits `zone` and uses a different mission ID. Unify the site key and add planner preview. Real captures confirm the zone selector, touchdown previews and outpost site `solar:mercury:east`, but the contract is still gated/split; Mercury also falls back to TakeOn body `mars`/seed 4212 while the solar DEM is `mercury/east/38109070`. **Blocker: same site is not guaranteed outside the preview flag.** |
| 4 | **REUSE + WIRE** | `LandingScene`, `PlayerOutpostField` | Place `lander-viking` / `lander-pathfinder` at the landing tile and draw with `drawLander` (`listLanderKits`, `landerModules`, 4 tiers); reuse one kit for the touchdown overlay; then use `startRoverDeploy` for arrival. **Blocker: lander art exists (31 captured frames) but no Landnám screen draws it; real captures show the touchdown SVG overlay and no lander in the outpost field.** |
| 5 | **REUSE** | `AgencyWorkshopScreen` | Mount `@takeon/base-scene 0.1.19` `drawBaseScene` (seed 12612, shared anchors/facilities) behind the workshop window instead of CSS plates; consider one base-site provider for `HubScreen` / `LaunchPadView`. **Workshop is the only Earth-base window that does not share terrain (confirmed in `workshop.png`).** |
| 6 | **REUSE / REPLACE PREVIEW** | `MissionPlannerScreen`, `LandingScene` | Show `SolarOrbitGlobe`/`SolarSurface` for the chosen zone; replace the draft `SolarSurface` mesh with stock `IsoRenderer` on the `landingTerrain` DEM (as `PlayerOutpostField` does) for production terrain. **Planner has a zone picker but no terrain preview (confirmed in `planner.png`).** |
| 7 | **BUILD THE GAP** | `MissionBoard` rover route planning | Build a host route map with `FlatRenderer` / `rasterizeFlatTerrain` or `buildScene` + snapshot over the same site/DEM, drawing the saved mission path. **No route-map component exists; only a button and a source-only route test. Real planner/outpost captures show no route map.** |
| 8 | **REUSE (small)** | `PlayerOutpostField`, `LandingScene` | Expose `game.setView('flat')` for an optional overhead plan view (state survives; guard the first-draw auto-fit); wire `drawLaunch` where a launch action exists. Prefer public exports (`drawLander`, `drawRover`); `drawStructure` / `drawAnomaly` / `drawLaunch` are deep imports from `dist/render/entities.js`. **Already bundled; flat is a 2D glyph map, not 3D.** |
| 9 | **BUILD THE GAP (only if needed)** | `TransitScreen`, orbit/planet views, 3D scenes | Independent atmosphere/cloud layers need a new layer model on `IsoRenderer` / `BodyRaster` / solar globes. For true 3D terrain/vehicles, evaluate porting upstream main `mountFieldScene` (WebGL2 terrain, rover, ship); it is not a drop-in and has no rocket/lander model packs. **No branch has independent layers or 3D rocket/lander models with pivots and clips.** |
| 10 | **UPDATE THE IMPORT / DOCS** | Build config, all TakeOn-mounted screens | Reconcile active `0.3.0-solar.1` vs archived `0.2.9` + dead `highObliqueRover`; README (`40b8d87`, old 52°/32×25×10 note) vs `takeon-revision.txt` (`29e2eac`); verify active 60°/32×28×8 constants after any upgrade. **Prevents another “exists in repo but not in runtime” surprise.** |

## 6. Scope notes and source-only items

- **Source-only (not captured):** upstream `minimal/scene.ts` (deposit/outpost/launch dioramas), `GenerateLocation`, TakeOn web `/mission` and `/launch`, and Landnám `SolarMiningPreview`’s own controls (rendered live in the outpost capture flow but no dedicated panel). Landnám screens are captured in section 3.6 via `/game/stage` fixtures; authenticated `/game/<screen>` routes were not tested. Statements about source-only items rely on source paths listed in the inventory.
- **Captured but not Landnám-mounted:** 0.2.9 `explorationRoverPart` (archived package), main `mountFieldScene` (WebGL2), main solar-studio meshes/surface patches, bundled 0.2.5 flight scene (engine captured directly; Landnám host wrapper source-verified).
- **Base-scene caveat:** the base-scene harness captures mirror `HubScreen`/`LaunchPadView` inputs; the real React screens are captured separately in section 3.6 (`hub.png`, `launchpad.png`). `base-env.png` uses `environment: true` (HubScreen actually passes `environment: false` with `BaseWorldCanvas` behind it); `base-launchpad.png` mirrors the LaunchPadView composition. Both are real `drawBaseScene` output + real production PNGs.
- **Solar-studio caveat:** captured surface patches are near-flat draft previews at 0°/0°, not Landnám’s playable DEM and not production terrain art.
- **No source trees were modified:** all git worktrees and clones under `audit/.sources/` are inspection-only; TakeOn root HEAD stays `3f6b7a1` and Landnám clone stays `2e171a7`. The only committed changes are under `audit/`; local toolchains, browser binaries, `node_modules` and source checkouts under `audit/.sources/` are gitignored, while the report, inventory, evidence and capture/build scripts are committed.
- **Landnám capture caveats:** real app captures use `/game/stage` fixtures, stage guest mode (`GuestSolarFieldSync` localStorage), `?time=day` for Hub, small player-state patches for LaunchPad/touchdown, and a fixed Playwright clock for touchdown; no PocketBase login or full mission loop was run. Hub logged one `net::ERR_UNSAFE_PORT` resource error; all other captures logged zero errors. The outpost saved field is `solar:mercury:east` with TakeOn `bodyId: mars`, `seed: 4212`, core body `mars--mercury`, DEM `solar-v1-mercury-38109070-90`, and `landnamTerrain` `{bodyId: mercury, zone: east, seed: 38109070}`.
- **Inventory completeness:** 197 rows cover renderers/scenes, 11 bodies, 2 DEM presets, terrain APIs, 15 materials, 11 built-in biomes, 38-biome Landnám palette, 24 catalog parts, 20 rig layers, 4 arm tools, 10 structures, 2 lander kits + 13 modules, 6 anomalies, effects/weather/lighting, flight looks, 10 NASA texture rows, base-scene and host PNGs, solar preview renderers, Landnám adapters/scenes, and 10 explicit gaps. JSON includes counts by status/origin/group and an `evidence_basis` per row (`captured` 63, `harness-verified` 84, `source-verified only` 50).
