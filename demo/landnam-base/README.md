# Landnám base-site demo

A small runnable proof that Landnám can use TakeOn as its persistent scene
engine: one Earth base site (seed 12612), played **Workshop → Launchpad →
Workshop**. It starts from the audit in
[`audit/landnam-takeon-asset-audit.md`](../../audit/landnam-takeon-asset-audit.md)
(commit `f26a859`).

## Run

```bash
npm run demo:landnam
```

Open <http://127.0.0.1:4173/demo/landnam-base/>. No install or build is needed.
Set `PORT` or `HOST=0.0.0.0` if you need another port or external access.

## Play

- **Workshop**: an interior bay with a window onto the launchpad of the same
  site. Use **Fit booster** / **Remove booster** (bottom right), or click the
  rocket or the parts rack. The booster moves between the rack and the rocket.
- **Roll out →** (top right): the launchpad view of the same site. The same
  rocket id (`prospector`), orientation (`east`) and fitted parts appear,
  seated in the gantry socket with Landnám's pad constants
  (`PAD_SOCKET = 360/672, 476/592`, `ROCKET_TO_PAD = 0.73`).
- **← Back** (top left, enabled on the pad) or **Back to workshop** (bottom
  right) returns. The build is preserved.
- The overlay keeps Back and the primary button in fixed corners for each
  orientation (landscape/portrait). Only labels change. The world is a canvas;
  the overlay is plain DOM that React could own.

## What is shared

`demo.js` creates one site with `createBaseSite`. Every object carries its own
placement:

- `room.workshop` and `pad.launchpad`: anchors from `BASE_WORLD_COORDINATES`.
- `rocket.prospector`: its persistent pad seat in world units
  (`worldX`, `worldZ`, `elevation`, computed once from `PAD_SOCKET`,
  `BASE_SCENE_PARTS.launchpad` and `ROCKET_TO_PAD`) and its room-local
  position (`roomPlacement.x = 0.77`).
- `part.engine`, `part.fuel-tank`, `part.lander`: fitted at start, each with
  `attachTo: 'rocket.prospector'` and its `attachSlot`.
- `part.booster`: starts unfitted on the rack; it has `roomPlacement.x = 0.31`
  for the rack and the same `attachTo`/`attachSlot` once fitted.

Views read the site and never write it. The workshop maps room-local x into
its interior (the portrait room frame is narrower) and draws the rocket, its
fitted parts and the rack from those objects. The workshop window reads the
pad object from the site and calls `drawBaseScene` with the same seed and world
coordinates as the launchpad, using a different `view` crop. The launchpad
passes the rocket object with its stored world seat to `drawBaseScene`.
Fitting or removing the booster calls `site.update('part.booster', …)` and
bumps `site.revision`. Switching views leaves `site.snapshot()` and
`siteCreates` untouched.

Terrain is TakeOn's procedural base-scene terrain; there is no second renderer.
The two sprites are byte-identical copies of Landnám cycle/12 production art
`web/public/game/assets/base/v7/structures/{launchpad,hangar}.png` (SHA-256
matches the source files). Room interior, rocket and parts are painted in
`demo.js`; the rocket has separate part painters, so Landnám can swap in its
`ROCKET_ASSETS` art later.

Camera crops used here:

- Workshop window: `{ focusX: pad.worldX, focusZ: pad.worldZ, zoom: 3, anchorX: 0.36, anchorY: 0.67 }`
- Launchpad: `{ focusX: rocket.worldX, focusZ: rocket.worldZ, zoom: clamp(min(3, W/(baseScale·spanX), H/(baseScale·spanY)), 1.3, 3), anchorX: portrait ? 0.57 : 0.5, anchorY: portrait ? 0.6 : 0.62 }`
  with `spanX = portrait ? 38 : 60`, `spanY = portrait ? 48 : 34`.

## TakeOn change: `@takeon/base-scene` 0.1.19 → 0.1.20

`packages/base-scene` is ported from `origin/codex/kes-562-earth-base-assets`
(byte-identical to Landnám's `takeon-base-scene-0.1.19.tgz`) with additive APIs:

- `createBaseSite({ id, seed, objects })`: plain-data persistent objects with
  stable ids, `revision` and `snapshot()`.
- `drawBaseScene(..., { objects })` and `layoutBaseObjects()`: individually
  placed objects depth-sorted with facilities.
- `drawBaseScene(..., { view })` and `createBaseCamera()`: a camera crop onto
  the same world coordinates.

No `@takeon/engine` change was needed. With no `view` or `objects`, default
output matches 0.1.19: `createBaseCamera` and a recorded `drawBaseScene` call
trace were compared against the 0.1.19 source at 1280×800 and 390×844 with
default, debug-coordinates, no-environment and rocket-on-pad options. All were
identical.

Committed checks for the reusable API:

```bash
npm test -w @takeon/base-scene
```

This uses Node's test runner and needs no install. It covers site clone and
revision behaviour, the view crop leaving world coordinates fixed, and placed
object projection, elevation, depth sort and draw callback order.

## Version comparison (Landnám cycle/12)

| Landnám vendor | Current TakeOn (`f26a859`) | This demo |
|---|---|---|
| `@takeon/base-scene` 0.1.19 | 0.1.20 on this branch (additive) | Uses 0.1.20 directly |
| `@takeon/engine` 0.3.0-solar.1 | 0.3.0; does not include the `0.3.0-solar.1` bundle | Not used |
| `@takeon/pixi` 0.3.0 | 0.3.0 | Not used |
| `@takeon/flight-engine` 0.2.5 | Not in this repo | Not used |
| `@takeon/solar-preview` 0.1.0 | Not in this repo | Not used |

Landnám's `0.3.0-solar.1` engine is built from commit `40b8d87` (branch
`freebuff/732cca0d3d686b5055b2e09c`) plus `solar-dem-0.3.0.patch`. That branch
history includes renderer/camera/rig work and `render/deploy` (for example
`startRoverDeploy`); current HEAD has no `packages/engine/src/render/deploy.ts`.
Do not replace Landnám's vendored engine with a HEAD build.

## Browser verification

With the demo server running in one terminal:

```bash
node demo/landnam-base/verify.mjs
```

It needs Playwright and Chromium. On a normal machine install them into the
ignored `_hosts/pw` folder (or set `PLAYWRIGHT_ROOT` to an existing install):

```bash
mkdir -p _hosts/pw && (cd _hosts/pw && npm init -y && npm i playwright && npx playwright install chromium)
```

On this VM, system Chromium libraries and fonts are missing, so an ignored
`_hosts/sysroot` was extracted from Ubuntu packages; `verify.mjs` picks it up
when present.

The script plays 1280×800, 390×844, 360×640 and 844×390, then checks a 320×568
narrow case. It checks: site created once (`siteCreates === 1`), seed 12612,
rocket `prospector` / `east`, fit booster with the primary button (`revision`
0 → 1), roll out (site snapshot, rocket and terrain samples identical; Back and
primary rectangles identical), return (build preserved, revision still 1,
rectangles back in workshop spots), canvas hotspots from the scene: rack click
removes and rocket click refits the booster (revision 2 → 3), a second round
trip with the primary button, every overlay control in bounds at 320×568, and
zero console errors. Output: `audit/evidence/landnam-base-demo/evidence.json`
and PNG captures (`workshop-before-fit`, `workshop-after-fit`,
`launchpad-after-fit`, `workshop-after-return` per viewport, plus
`narrow-320x568`).

## Verdict

**Already works in TakeOn:** the seed-12612 Earth terrain, the responsive base
camera, the production v7 gantry and hangar sprites in `base-scene`, and plain
canvas painting in both orientations.

**Needed a TakeOn change:** only the additive `@takeon/base-scene` 0.1.20
handoff: a persistent site/object model, placement data for those objects and
a view crop onto the same site. No new terrain renderer and no engine change.

**What Landnám needs next:**

1. Vendor `@takeon/base-scene` 0.1.20 (pack `packages/base-scene` or copy its
   source), replace `web/vendor/takeon/takeon-base-scene-0.1.19.tgz`, update
   `web/package.json` and `web/types/takeon-base-scene.d.ts` for the new
   exports and options.
2. Hold one site at app level with the player's rocket data: map `rocket.id`,
   fitted parts from `asLoadout(...)`/`rocketBuilder`, and orientation onto the
   `rocket.*` and `part.*` objects; store each placement (pad seat, room slot,
   rack slot) on those objects and call `site.update(...)` from `installSlot`
   so the workshop and pad read the same objects.
3. Replace the `AgencyWorkshopScreen` CSS/PNG backdrop with a canvas room and a
   `base-scene` window onto the site's pad (`view` crop); keep React for the
   overlay. Its existing part slots can drive the same fit/remove actions.
4. In `LaunchPadView`, remove the `facilities: []` call, the separate gantry
   draw and the DOM-positioned `padRocket`; pass the site's room/pad facilities
   and rocket object with the launchpad `view` crop. Keep the DOM rocket only
   if the launch thrust animation still needs it.
5. Keep the vendored `@takeon/engine` at `0.3.0-solar.1` until the branch work
   it includes is merged here. This demo does not need an engine bump.

## Not verified

- Landnám itself was not modified or run; wiring steps above are proposals
  based on the read-only cycle/12 clone.
- Screenshots come from headless Chromium only. Real phones, touch input,
  other browsers and reduced-motion behaviour were not tested.
- Orientation carry-over is proven for the demo's single rocket (`east`); the
  painter has a `west` branch, but no control switches orientation, so that
  branch was not played in the browser.
- The site lives in memory; reload persistence is not wired. `site.snapshot()`
  is plain JSON and ready to store.
- Launch and ascent are out of scope.
