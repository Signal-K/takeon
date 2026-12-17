from PIL import Image, ImageDraw, ImageFont, ImageChops
import os, json, textwrap

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = f'{ROOT}/audit/evidence/raw'
FONT_DIR = f'{ROOT}/audit/.sources/sysroot/lib/usr/share/fonts/truetype/dejavu'
PAPER = (244, 241, 234)
INK = (27, 33, 43)
MUTED = (86, 94, 106)
ACCENT = (157, 66, 36)
RULE = (205, 199, 187)
TILE = (255, 255, 255)
TILE_BORDER = (214, 209, 199)

def font(size, bold=False):
    return ImageFont.truetype(f'{FONT_DIR}/DejaVuSans-{"Bold" if bold else ""}.ttf'.replace('Sans-.ttf', 'Sans.ttf'), size)

F = {k: font(*v) for k, v in {
    'h1': (44, True), 'sub': (19, False), 'h2': (27, True), 'h3': (20, True),
    'body': (17, False), 'small': (14, False), 'tiny': (12, False), 'mono': (15, False),
}.items()}

def text_w(d, s, f):
    return d.textlength(s, font=f)

def wrap(d, s, f, width):
    words = s.split()
    lines, cur = [], ''
    for w in words:
        test = (cur + ' ' + w).strip()
        if text_w(d, test, f) <= width or not cur:
            cur = test
        else:
            lines.append(cur); cur = w
    if cur: lines.append(cur)
    return lines

def draw_wrapped(d, x, y, s, f, width, fill=INK, line_h=None):
    line_h = line_h or int(f.size * 1.32)
    for line in wrap(d, s, f, width):
        d.text((x, y), line, font=f, fill=fill)
        y += line_h
    return y

def trim_white(im, pad=10, thresh=9):
    """Trim a white-backed render to its content bounds. Full-bleed scenes are kept."""
    if im.mode != 'RGB':
        bg = Image.new('RGBA', im.size, (255, 255, 255, 255))
        im = Image.alpha_composite(bg, im.convert('RGBA')).convert('RGB')
    bg = Image.new('RGB', im.size, (255, 255, 255))
    diff = ImageChops.difference(im, bg).convert('L').point(lambda p: 255 if p > thresh else 0)
    bbox = diff.getbbox()
    if not bbox:
        return im
    x0, y0, x1, y1 = bbox
    # only trim if there is meaningful white margin
    if (x1 - x0) * (y1 - y0) > 0.94 * im.size[0] * im.size[1]:
        return im
    x0 = max(0, x0 - pad); y0 = max(0, y0 - pad); x1 = min(im.size[0], x1 + pad); y1 = min(im.size[1], y1 + pad)
    return im.crop((x0, y0, x1, y1))

def fit_img(path, w, h, trim=True):
    im = Image.open(path)
    if trim:
        im = trim_white(im)
    elif im.mode != 'RGB':
        bg = Image.new('RGBA', im.size, (255, 255, 255, 255))
        im = Image.alpha_composite(bg, im.convert('RGBA')).convert('RGB')
    im.thumbnail((w, h), Image.LANCZOS)
    return im

class Sheet:
    def __init__(self, W, title, subtitle, provenance):
        self.W = W; self.PAD = 64; self.CW = W - 2 * self.PAD
        self.img = Image.new('RGB', (W, 200), PAPER)
        self.d = ImageDraw.Draw(self.img)
        self.y = 0
        self.d.rectangle([0, 0, W, 152], fill=(24, 31, 43))
        self.d.text((self.PAD, 28), title, font=F['h1'], fill=(250, 247, 240))
        self.d.text((self.PAD, 86), subtitle, font=F['sub'], fill=(203, 211, 223))
        self.d.text((self.PAD, 116), provenance, font=F['tiny'], fill=(155, 170, 190))
        self.y = 152 + 30

    def section(self, num, title, note=None):
        self.ensure_h(110)
        d = self.d
        d.rectangle([self.PAD, self.y + 4, self.PAD + 8, self.y + 34], fill=ACCENT)
        d.text((self.PAD + 22, self.y), f'{num}  {title}', font=F['h2'], fill=INK)
        self.y += 42
        if note:
            self.y = draw_wrapped(d, self.PAD, self.y, note, F['body'], self.CW, MUTED, 23) + 8
        else:
            self.y += 6

    def ensure_h(self, extra):
        if self.y + extra + 60 > self.img.size[1]:
            new_h = max(self.img.size[1] + 800, self.y + extra + 200)
            new = Image.new('RGB', (self.W, new_h), PAPER)
            new.paste(self.img, (0, 0))
            self.img = new; self.d = ImageDraw.Draw(self.img)

    def grid(self, items, cols, tile_w, img_h, title_pt=17, sub_pt=13, gap=18, pad_inner=10, white_bg=True, row_gap=20):
        """items: list of dicts {path,title,sub,trim,img_h,img_w}."""
        d = self.d
        left = self.PAD
        rows = [items[i:i + cols] for i in range(0, len(items), cols)]
        for row in rows:
            # measure label heights
            label_lines = []
            max_title = 0; max_sub = 0
            for it in row:
                tf = font(title_pt, True); sf = font(sub_pt)
                tl = wrap(d, it.get('title', ''), tf, tile_w - 2 * pad_inner - 4)
                sl = wrap(d, it.get('sub', ''), sf, tile_w - 2 * pad_inner - 4) if it.get('sub') else []
                label_lines.append((tl, sl)); max_title = max(max_title, len(tl)); max_sub = max(max_sub, len(sl))
            this_img_h = max(it.get('img_h', img_h) for it in row)
            title_h = max_title * int(title_pt * 1.28) + 4
            sub_h = max_sub * int(sub_pt * 1.28) if max_sub else 0
            row_h = pad_inner + this_img_h + 10 + title_h + sub_h + pad_inner
            self.ensure_h(row_h + row_gap)
            for i, it in enumerate(row):
                x = left + i * (tile_w + gap)
                d.rounded_rectangle([x, self.y, x + tile_w, self.y + row_h], radius=8, fill=TILE if white_bg else (236, 232, 223), outline=TILE_BORDER, width=1)
                avail_w = tile_w - 2 * pad_inner; avail_h = this_img_h
                im = fit_img(it['path'], avail_w, avail_h, trim=it.get('trim', True))
                ix = x + pad_inner + (avail_w - im.size[0]) // 2
                iy = self.y + pad_inner + (avail_h - im.size[1]) // 2
                self.img.paste(im, (ix, iy))
                ty = self.y + pad_inner + this_img_h + 10
                tl, sl = label_lines[i]
                tf = font(title_pt, True); sf = font(sub_pt)
                for line in tl:
                    d.text((x + pad_inner + 2, ty), line, font=tf, fill=INK); ty += int(title_pt * 1.28)
                ty += 3
                for line in sl:
                    d.text((x + pad_inner + 2, ty), line, font=sf, fill=MUTED); ty += int(sub_pt * 1.28)
            self.y += row_h + row_gap

    def box(self, title, lines, fill=(232, 238, 232), border=(160, 180, 160)):
        d = self.d
        pad = 18
        fh = font(18, True); fb = font(16)
        # calc height
        wrapped = []
        for ln in lines:
            wrapped.append(wrap(d, ln, fb, self.CW - 2 * pad - 12))
        h = pad + 28 + sum(len(w) * 22 + 5 for w in wrapped) + pad
        self.ensure_h(h + 16)
        d.rounded_rectangle([self.PAD, self.y, self.PAD + self.CW, self.y + h], radius=8, fill=fill, outline=border, width=1)
        d.text((self.PAD + pad, self.y + pad - 4), title, font=fh, fill=INK)
        ty = self.y + pad + 28
        for w in wrapped:
            for line in w:
                d.text((self.PAD + pad, ty), line, font=fb, fill=INK); ty += 22
            ty += 5
        self.y += h + 18

    def finish(self, path, footer_lines):
        d = self.d
        self.ensure_h(140)
        self.y += 12
        d.line([self.PAD, self.y, self.W - self.PAD, self.y], fill=RULE, width=1); self.y += 16
        for ln in footer_lines:
            self.y = draw_wrapped(d, self.PAD, self.y, ln, F['small'], self.CW, MUTED, 20) + 2
        self.y += 26
        out = self.img.crop((0, 0, self.W, self.y))
        out.save(path, optimize=True)
        print(path, out.size)

def item(name, title, sub, **kw):
    return dict(path=f'{RAW}/items/{name}', title=title, sub=sub, **kw)

# ───────────────────────── PRIMARY CONTACT SHEET ─────────────────────────
s = Sheet(
    2200,
    'Landnám × TakeOn — visual asset & scene evidence',
    'Labelled contact sheet 1/2: real Landnám app screens, Earth base terrain, body views, landing surfaces, camera switch, rovers, construction, editor.',
    'All panels are captures from TakeOn source built and run locally on 2026-12-17 (no AI art, no concept images). '
    'TakeOn default claude/rover-game-module-eq347o @ 3f6b7a1 · main @ 5feacbc · freebuff @ 40b8d87 · base @ 0a6c368 · '
    'Landnám cycle/12 @ 2e171a7. Full paths, seeds and commands: audit/landnam-takeon-asset-audit.md.',
)

s.section('1', 'Earth base terrain — @takeon/base-scene 0.1.19 + Landnám production v7 art',
          'Actual drawBaseScene() output from the Landnám-vendored package, seed 12612. Left: harness reference with environment:true and 4 facilities (same terrain/seed as LaunchPadView); '
          'actual HubScreen passes environment:false and places BaseWorldCanvas behind it. Right: LaunchPadView composition (facilities:[], default environment:true, then gantry PNG overlay). '
          'Both HubScreen and LaunchPadView call the same terrain painter, so Earth base and launchpad share terrain in code; the workshop window does not (CSS gradients + plates only).')
s.grid([
    dict(path=f'{RAW}/base-env.png', title='Base-scene terrain reference — drawBaseScene(environment:true, facilities:[launchpad, workshop, storage, control])',
         sub='Harness render, NOT the exact HubScreen composition (HubScreen uses environment:false + BaseWorldCanvas sky behind it). @takeon/base-scene 0.1.19, seed 12612, world x: launchpad −45, workshop −15, storage +15, control +45; terrain samples −1.577 / −0.708 / +0.518 / +1.117'),
    dict(path=f'{RAW}/base-launchpad.png', title='LaunchPadView — drawBaseScene(facilities:[]) + BASE_SCENE_ASSET_MANIFEST.gantry overlay',
         sub='Same seed 12612 and terrain; PAD_WIDTH 672 × PAD_HEIGHT 592, PAD_SOCKET (360,476). Hub’s animated sky/weather comes from Landnám BaseWorldCanvas, not base-scene. Workshop window does NOT use this terrain.'),
], cols=2, tile_w=1010, img_h=560, title_pt=17, sub_pt=13)

s.section('2', 'Earth / Moon / Mars body views and landing surfaces',
          'Top row: Go solar-studio mesh renderer (main 5feacbc; source for Landnám solar DEM + SolarOrbitGlobe/SolarSurface). Bottom row: stock @takeon/engine 0.3.0-solar.1 '
          'IsoRenderer landing site via createRoverGame({showRover:false, startView:"iso"}), zoom 2.1. Note “Terra” is TakeOn’s Earth-like body id; it is not Landnám’s authored Earth globe.')
s.grid([
    dict(path=f'{RAW}/solar/orbit-earth.png', title='Earth — solar-studio orbit mesh', sub='cmd/solar-studio, profile Earth, seed 42, NASA Blue Marble 2048×1024 image map; WebGL1 canvas capture', trim=False),
    dict(path=f'{RAW}/solar/orbit-moon.png', title='Moon — solar-studio orbit mesh', sub='seed 42, NASA LRO LOLA elevation (relief ×4) + LROC colour 2k; “Moon · Surface World”', trim=False),
    dict(path=f'{RAW}/solar/orbit-mars.png', title='Mars — solar-studio orbit mesh', sub='seed 42, NASA MOLA elevation (relief ×4) + NASA image map; “Mars · Surface World”', trim=False),
    dict(path=f'{RAW}/landing-terra.png', title='Terra — stock voxel landing surface (no rover)', sub='body terra, seed 2024, landing site (63,65); IsoRenderer 0.3.0, camera elevation 60°, zoom 2.1. White tile outline stays visible despite showRover:false.'),
    dict(path=f'{RAW}/landing-moon.png', title='Moon — stock voxel landing surface (no rover)', sub='body moon, seed 1969, DEM moon-imbrium, landing site (48,48); IsoRenderer 0.3.0, zoom 2.1; no atmosphere layer exists in this renderer.'),
    dict(path=f'{RAW}/landing-mars.png', title='Mars — stock voxel landing surface (no rover)', sub='body mars, seed 4212, DEM mars-jezero, landing site (55,57); IsoRenderer 0.3.0, zoom 2.1.'),
], cols=3, tile_w=670, img_h=420, title_pt=18, sub_pt=13, gap=18)

s.section('3', 'Same rover field — oblique vs straight overhead (camera-switch survival)',
          'One live TakeOn engine 0.3.0-solar.1 game (Go WASM core) on Moon seed 1969. Nine real structures were built through the core along x=48–49: cache, beacon, solar-array, '
          'drill-rig, generator, pylon, launch-pad, habitat-frame, refinery. The rover drove to (48,56). The view was then switched from iso to flat on the same game instance.')
s.grid([
    dict(path=f'{RAW}/field-iso.png', title='Oblique / isometric — startView:"iso", zoom 2.0, focus tile (48,52)', sub='Canvas2D IsoRenderer: 2.5D tiles + pixel-art sprites. Rover, 9 structures, built pads and power links visible.', trim=False),
    dict(path=f'{RAW}/field-flat.png', title='Straight overhead — setView("flat"), zoom 4.2, focusTile(48,52)', sub='Canvas2D FlatRenderer: 2D square tiles + glyphs (not a rotated 3D camera). First flat draw auto-fits the whole world (zoom 0.522), so zoom was set manually for comparison.', trim=False),
], cols=2, tile_w=1010, img_h=600, title_pt=17, sub_pt=13)
s.box('State diff across the camera switch (fieldPair.json) — survives: true',
      ['bodyId, seed, frame, home, rover tile (48,56), all 9 structures with coordinates and build state, and anomalies/weather are byte-identical before and after. Only `view` changes (iso → flat) plus zoom.',
       'The engine sceneSnapshot reports entity kinds {structure: 9, rover: 1} on both sides. Building used Simulation/buildStructure APIs, not editor paint. Landnám calls this through @takeon/pixi mountRoverGame, which renders createRoverGame into a canvas texture.'])

s.section('4', 'Curiosity-style rover — an assembled drawing, not a mesh or sprite',
          'Top row: explorationRoverPart from the Landnám-vendored takeon-engine 0.2.9 tarball (same painter in TakeOn main 5feacbc and codex/kes-552 13d874b). It is absent from the 0.3.0-solar.1 engine Landnám mounts today; '
          'Landnám’s highObliqueRover.ts is a guarded no-op and is only referenced by its test. Bottom row: stock 0.3.0 modular rig (drawRover + registered parts, chassis/wheels/power/battery/modules/arm upgrades).')
s.grid([
    item('explorationSheet__exploration-heading-0.png', 'Exploration rover · heading 0', '6 exposed wheels, rocker-bogie arms, low deck, navcams, tool arm'),
    item('explorationSheet__exploration-heading-1.png', 'Exploration rover · heading 1', 'Same procedural painter rotated for facing 1'),
    item('explorationSheet__exploration-heading-2.png', 'Exploration rover · heading 2', 'Facing 2'),
    item('explorationSheet__exploration-heading-3.png', 'Exploration rover · heading 3', 'Facing 3'),
    item('explorationSheet__exploration-mining.png', 'Exploration rover · mining pose', 'Arm dips via sin(time × 16); presentation only, no state change'),
    item('explorationSheet__exploration-gradient.png', 'Exploration rover · bodyColors gradient', 'Optional agency gradient option (Landnám selector disabled in active bundle)'),
], cols=6, tile_w=328, img_h=225, title_pt=15, sub_pt=12, gap=17, row_gap=10)
s.grid([
    item('roverSheet__Scout.png', 'Stock rig · Scout', 'chassis-scout · wheels-rigid · power-solar-s · batt-cell'),
    item('roverSheet__Field_Lab.png', 'Stock rig · Field Lab', 'chassis-lab · wheels-rocker · power-rtg · arm T3 · tool-gripper'),
    item('roverSheet__Hauler.png', 'Stock rig · Hauler', 'chassis-hauler · wheels-tracks · power-solar-xl · arm T2 · tool-drill'),
    item('roverSheet__Field_Lab_mining.png', 'Stock rig · Field Lab mining', 'Arm T3, tool-scoop at ground, mining pose'),
    item('roverSheet__arm-tier-3.png', 'Stock rig · arm tier 3', 'One of 4 arm tiers (0–3) from the same modular rig'),
], cols=5, tile_w=400, img_h=235, title_pt=16, sub_pt=13, gap=15, row_gap=18)

s.section('5', 'Construction, cargo-launch and manipulator demo (stock 0.3.0-solar.1 renderer)',
          'Real drawStructure()/drawLaunch() output. The habitat is a progress fill inside one painted structure, not a jointed 3D build animation. Cargo launch is a 2D rocket + flame + smoke overlay driven by elapsed age in seconds. '
          'The manipulator arm is a 4-tier rig with 4 tool heads (scoop, drill, gripper, camera) using pose setters setArmTool/setArmPose; it has no inverse kinematics or per-object grab animation.')
s.grid([
    item('constructionSheet__habitat-frame-0.05.png', 'Habitat Frame · 5%', 'progress 0.05'),
    item('constructionSheet__habitat-frame-0.3.png', 'Habitat Frame · 30%', 'progress 0.30'),
    item('constructionSheet__habitat-frame-0.55.png', 'Habitat Frame · 55%', 'progress 0.55'),
    item('constructionSheet__habitat-frame-0.8.png', 'Habitat Frame · 80%', 'progress 0.80'),
    item('constructionSheet__habitat-frame-0.99.png', 'Habitat Frame · 99%', 'progress 0.99'),
    item('constructionSheet__habitat.png', 'Habitat · finished', 'upgrade target, not buildable directly'),
], cols=6, tile_w=328, img_h=190, title_pt=15, sub_pt=12, gap=17, row_gap=8)
s.grid([
    item('constructionSheet__launch-0.25.png', 'drawLaunch · age 0.25 s', 'rocket on pad, smoke'),
    item('constructionSheet__launch-0.75.png', 'drawLaunch · age 0.75 s', 'liftoff, flame'),
    item('constructionSheet__launch-1.3.png', 'drawLaunch · age 1.3 s', 'ascent'),
    item('constructionSheet__launch-1.85.png', 'drawLaunch · age 1.85 s', 'ascent, smoke trail'),
    item('constructionSheet__launch-2.35.png', 'drawLaunch · age 2.35 s', 'fading'),
], cols=5, tile_w=400, img_h=230, title_pt=16, sub_pt=12, gap=15, row_gap=8)
s.grid([
    item('roverSheet__arm-tier-0.png', 'Manipulator arm · tier 0 · gripper', 'drawRover with upgrades.arm=0; setArmPose lift 0.2'),
    item('roverSheet__arm-tier-1.png', 'Manipulator arm · tier 1 · gripper', 'upgrades.arm=1'),
    item('roverSheet__arm-tier-2.png', 'Manipulator arm · tier 2 · gripper', 'upgrades.arm=2'),
    item('roverSheet__arm-tier-3.png', 'Manipulator arm · tier 3 · gripper', 'upgrades.arm=3'),
], cols=4, tile_w=498, img_h=225, title_pt=16, sub_pt=13, gap=16, row_gap=12)

s.section('6', 'Actual TakeOn web routes from the local production build (default branch @ 3f6b7a1)',
          'Built with npm run build in web/ and served at http://127.0.0.1:3400. Zero console errors on capture. /editor mounts the editor with the live 3D diorama, body browser, maps and rover inspector; '
          '/survey mounts the full-screen cyan survey/exploration scene. These confirm the editor/demo surface actually renders, not just compiles.')
s.grid([
    dict(path=f'{RAW}/web/editor.png', title='GET /editor — TakeOn editor', sub='3D diorama viewport (Moon), inspector, body list, maps, rover panel, console.', trim=False),
    dict(path=f'{RAW}/web/survey.png', title='GET /survey — TakeOn survey scene', sub='Full-screen rover survey scene on Europa (defaultSurveyBody), cyan ice palette.', trim=False),
], cols=2, tile_w=1010, img_h=650, title_pt=17, sub_pt=13)

s.section('7', 'Real Landnám app screens — built with NEXT_PUBLIC_TAKEON_SOLAR_PREVIEW=1 (cycle/12 @ 2e171a7)',
          'Captured from the locally built Landnám Next.js app (npm ci && npm run build with NEXT_PUBLIC_TAKEON_SOLAR_PREVIEW=1, NEXT_PUBLIC_LANDNAM_ENV=staging, '
          'NEXT_PUBLIC_LANDNAM_STAGE_GUEST_ENABLED=true; served on :3001; headless Chromium 1440×1000, planner/touchdown 1440×1100). '
          'These are the real React screens, opened through the app’s account-free /game/stage fixtures; no PocketBase login. '
          'Hub uses ?time=day (local clock was 02:27). LaunchPad and touchdown use a small player patch (charted Mercury / fitted lander / descent clock); touchdown also freezes Date.now so 31% and 67% hold for the screenshot. '
          'Outpost uses stage guest mode (GuestSolarFieldSync localStorage). Raw PNGs + captures.json: audit/evidence/raw/landnam/.')
s.grid([
    dict(path=f'{RAW}/landnam/hub.png', title='Hub — real HubScreen (hub-pad-l3&time=day)', sub='BaseWorldCanvas animated sky + @takeon/base-scene terrain (environment:false), 3 facilities (launchpad, hangar, control-station); real next-step card.', trim=False),
    dict(path=f'{RAW}/landnam/launchpad.png', title='LaunchPad — real LaunchPadView in MissionLaunchControl', sub='READY TO LAUNCH (fixture patch marks Mercury charted + lander fitted); drawBaseScene(facilities:[]) + gantry PNG + Prospector rocket.', trim=False),
    dict(path=f'{RAW}/landnam/workshop.png', title='Workshop — real AgencyWorkshopScreen (hangar)', sub='CSS gradients + launchpad plate PNGs; no base-scene terrain. Confirms the workshop terrain gap.', trim=False),
    dict(path=f'{RAW}/landnam/planner.png', title='Planner — real MissionPlannerScreen embedded in MissionBoard', sub='Destination Mercury; Landing site selector visible (East · 90° selected) because the build has NEXT_PUBLIC_TAKEON_SOLAR_PREVIEW=1; no terrain preview inside planner.', trim=False),
    dict(path=f'{RAW}/landnam/touchdown.png', title='Touchdown — real LandingScreen at 31% (entry)', sub='Fitted SVG lander over SolarOrbitGlobe (512×512 canvas); SolarSurface also loaded; Mercury zone east; no engine lander kit.', trim=False),
    dict(path=f'{RAW}/landnam/touchdown-surface.png', title='Touchdown — real LandingScreen at 67% (final approach)', sub='SolarSurface (1200×800 canvas) fills the field; SVG lander approaches the landing ring; TakeOnMount fallback not mounted while solarReady.', trim=False),
    dict(path=f'{RAW}/landnam/outpost.png', title='Outpost — real PlayerOutpostField via SolarMiningPreview → ESTABLISH OUTPOST', sub='Real TakeOn iso field with solar DEM, defaultSpec stock rig rover, saved site solar:mercury:east (TakeOn body mars/seed 4212; solar DEM mercury/east/38109070; guest localStorage); no lander, no route map.', trim=False),
], cols=2, tile_w=1010, img_h=690, title_pt=17, sub_pt=13, gap=18)

s.finish(f'{ROOT}/audit/evidence/contact-sheet.png', [
    'Reproduce: local Go 1.26.12 builds of TakeOn engine/editor/web and solar-studio; local headless Chromium + Playwright harness under audit/evidence/harness importing built engine dist modules. '
    'Commands and routes are listed in audit/landnam-takeon-asset-audit.md §“How the output was produced”. Raw PNGs and JSON are in audit/evidence/raw/.',
    'Scope note: screenshots prove what each renderer can draw from the inputs supplied. Section 7 shows the real Landnám screens built with the solar preview flag; see the report for fixture patches, guest-mode caveats and per-screen wiring status.',
])

# ───────────────────────── APPENDIX SHEET ─────────────────────────
a = Sheet(
    2200,
    'Landnám × TakeOn — full asset gallery appendix',
    'Labelled contact sheet 2/2: all structures, anomalies, lander tiers/deploy frames, flight bodies, WebGL field, solar patches, web routes.',
    'Captures from local builds: Landnám-active @takeon/engine 0.3.0-solar.1 renderers, bundled @takeon/flight-engine 0.2.5, TakeOn main @ 5feacbc WebGL field, '
    'solar-studio (Go, main), and @takeon/base-scene 0.1.19. AI-generated or concept art is not used anywhere.',
)

a.section('A', 'All 10 stock structures + 6 anomaly props — drawStructure / drawAnomaly',
          'Drawn with the engine’s real painters at presentation scale on a white card for inspection. Habitat Frame shown at progress 0.62. Landers are detailed in section B.')
a.grid([
    item('structureSheet__solar-array.png', 'Solar Array', 'solar-array'), item('structureSheet__beacon.png', 'Nav Beacon', 'beacon'),
    item('structureSheet__drill-rig.png', 'Auto-Drill Rig', 'drill-rig'), item('structureSheet__cache.png', 'Supply Cache', 'cache'),
    item('structureSheet__refinery.png', 'Refinery', 'refinery'), item('structureSheet__habitat-frame.png', 'Habitat Frame', 'habitat-frame · progress 0.62'),
    item('structureSheet__habitat.png', 'Habitat (finished)', 'habitat · upgrade only'), item('structureSheet__launch-pad.png', 'Launch Pad', 'launch-pad'),
    item('structureSheet__generator.png', 'Generator', 'generator'), item('structureSheet__pylon.png', 'Power Pylon', 'pylon'),
], cols=5, tile_w=400, img_h=205, title_pt=16, sub_pt=12, gap=15, row_gap=12)
a.grid([
    item('structureSheet__wreckage.png', 'Wreckage', 'anomaly · wreckage'), item('structureSheet__crystal-formation.png', 'Crystal formation', 'anomaly · crystal-formation'),
    item('structureSheet__magnetic-anomaly.png', 'Magnetic anomaly', 'anomaly · magnetic-anomaly'), item('structureSheet__fossil-traces.png', 'Fossil traces', 'anomaly · fossil-traces'),
    item('structureSheet__ice-vent.png', 'Ice vent', 'anomaly · ice-vent'), item('structureSheet__monolith.png', 'Monolith', 'anomaly · monolith'),
], cols=6, tile_w=328, img_h=190, title_pt=16, sub_pt=12, gap=17, row_gap=18)

lander_items = []
ls = json.load(open(f'{RAW}/landerSheet.json'))
for i, it in enumerate(ls):
    if it['group'] == 'lander-tier':
        lander_items.append(item(f"landerSheet__{it['id']}.png", it['label'].replace('Lander · tier', 'tier'), f"{it['kit']} · progress {it['progress']:.3f} · drawStructure"))
for kit, ps in [('lander-viking', [0.01, 0.32, 0.48, 0.60, 0.86, 0.99]), ('lander-pathfinder', [0.01, 0.32, 0.44, 0.68, 0.82, 0.99])]:
    for p in ps:
        key = f'{kit}-{p:.3f}'
        match = next((x for x in ls if x['id'] == key), None)
        if match:
            lander_items.append(item(f"landerSheet__{key}.png", f"{'Viking' if kit.endswith('viking') else 'Pathfinder'} deploy p={p:.2f}", f"{match['label'].split(' · ',1)[1]}"))
a.section('B', 'Lander kits — 4 build tiers each, then deploy frame samples (all 8 tiers + 12 deploy samples)',
          'drawLander() derives everything from Structure.progress bands (0–0.25, 0.25–0.5, 0.5–0.75, 0.75–1). Modules appear/disappear by band; only the current tier’s modules interpolate. '
          'Dish sweeping and beacon blink are time-driven. This is one composite 2D rig, not separately placed 3D modules. Full 31-frame JSON/PNGs are in audit/evidence/raw/.')
a.grid(lander_items, cols=7, tile_w=282, img_h=185, title_pt=14, sub_pt=11, gap=13, row_gap=10)

a.section('C', 'Destination body views — exact Landnám-bundled @takeon/flight-engine 0.2.5 (takeon-engine-0.2.5.tgz)',
          'Rendered with the tarball’s FlightSim + FlightView (orbit state at 1.5 s, full-disc approach framing). Landnám’s TakeOnFlight.tsx calls createFlightScene() from this same tarball; FLIGHT_LOOKS.rocky has atmosphere #e8a070. '
          'Landnám’s lib/flight/looks.ts passes a non-empty destination atmosphere for every non-Mercury rocky body, including the Moon. Clouds/caps are baked into the single disc texture; there is no separate sky/cloud toggle.')
a.grid([
    dict(path=f'{RAW}/flight025-terra.png', title='Terra · bundled flight view', sub='look kind ocean · atmosphere #7cc4ff · clouds 0.5 · caps 0.2 · seed 2024'),
    dict(path=f'{RAW}/flight025-moon.png', title='Moon · bundled flight view — orange halo', sub='look kind rocky · atmosphere #e8a070 baked into disc/limb · caps 0.12 · seed 1969'),
    dict(path=f'{RAW}/flight025-mars.png', title='Mars · bundled flight view', sub='look kind rocky · atmosphere #e8a070 (Landnám adds palette skyHorizon) · seed 4212'),
], cols=3, tile_w=670, img_h=440, title_pt=18, sub_pt=13, gap=18)

a.section('D', 'Secondary render paths — solar surface patches, 3D field, base extras',
          'Left three: solar-studio surface patch from PrepareSolarLanding(id, seed, 0, 0, 0.08, 81, 81), relief ×3; the studio states this patch is not navigable or persisted and it renders nearly flat/dark at this framing. '
          'Right: TakeOn main 5feacbc WebGL2 mountFieldScene (not bundled by Landnám). Last row: base-hub without environment backdrop, base portrait, and flat view auto-fit whole world.')
a.grid([
    dict(path=f'{RAW}/solar/surface-moon.png', title='Moon · solar surface patch', sub='0°N 0°E · seed 42 · 81×81 samples · ×3 relief · not wired to TakeOn voxel world', trim=False),
    dict(path=f'{RAW}/solar/surface-mars.png', title='Mars · solar surface patch', sub='0°N 0°E · seed 42 · 81×81 samples · ×3 relief · low visible detail'),
    dict(path=f'{RAW}/solar/surface-earth.png', title='Earth · solar surface patch', sub='0°N 0°E · seed 42 · 81×81 samples · ×3 relief · low visible detail'),
], cols=3, tile_w=670, img_h=430, title_pt=18, sub_pt=13, gap=18)
a.grid([
    dict(path=f'{RAW}/field3d-surface.png', title='main 5feacbc · mountFieldScene surface', sub='WebGL2 mesh terrain + rover; surface mode style rust, seed 4212, no body passed · upstream only (not in 0.3.0-solar.1)'),
    dict(path=f'{RAW}/field3d-orbit.png', title='main 5feacbc · mountFieldScene orbit', sub='WebGL2 globe + ship “explorer”; body moon, style regolith, seed 1969 · upstream only'),
], cols=2, tile_w=1010, img_h=520, title_pt=17, sub_pt=13, gap=18)
a.grid([
    dict(path=f'{RAW}/base-hub.png', title='base-scene without environment backdrop', sub='environment:false — flat terrain only; HubScreen adds BaseWorldCanvas behind it for sky/mountains'),
    dict(path=f'{RAW}/base-portrait.png', title='base-scene portrait layout', sub='Same seed 12612 and world anchors, narrow 460×800 projection'),
    dict(path=f'{RAW}/field-flatWhole.png', title='Flat renderer auto-fit — whole Moon world', sub='First flat draw regardless of iso zoom: zoom 0.522; 96×96 world, 9 structures + rover at x=48–49'),
], cols=3, tile_w=490, img_h=430, title_pt=16, sub_pt=12, gap=18)

a.section('E', 'TakeOn production web routes — default branch @ 3f6b7a1, http://127.0.0.1:3400',
          'Captured from the locally built web app with headless Chromium, 1440×1000 viewport. Each route reported zero console errors. Other routes in the app: /mission, /launch, /customize.')
a.grid([
    dict(path=f'{RAW}/web/editor.png', title='GET /editor', sub='editor demo: Moon 3D diorama + inspector/maps/rover/console', trim=False),
    dict(path=f'{RAW}/web/survey.png', title='GET /survey', sub='survey showcase on Europa; full-screen cyan rover scene', trim=False),
    dict(path=f'{RAW}/web/home.png', title='GET /', sub='TakeOn home / landing page with route links', trim=False),
    dict(path=f'{RAW}/web/customize.png', title='GET /customize', sub='rover customization demo page', trim=False),
], cols=2, tile_w=1010, img_h=620, title_pt=17, sub_pt=13, gap=18)

a.finish(f'{ROOT}/audit/evidence/contact-sheet-appendix.png', [
    'Raw captures and metadata: audit/evidence/raw/ (items/, solar/, web/, fieldPair.json, landingSurfaces.json, flightSheet.json, baseScene.json, catalog.json). '
    'Full inventory: audit/landnam-takeon-inventory.csv and .json. Human-readable report: audit/landnam-takeon-asset-audit.md.',
])
