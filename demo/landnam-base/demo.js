import {
  BASE_SCENE_ASSET_MANIFEST,
  BASE_SCENE_PARTS,
  BASE_WORLD_COORDINATES,
  createBaseCamera,
  createBaseSite,
  drawBaseScene,
  sampleBaseTerrain,
} from '../../packages/base-scene/src/index.js';

// One site, two views. The site is created once; switching views only changes
// which projection reads it. This is the whole point of the demo.
const SEED = 12612;
const SITE_ID = 'earth-base';
const ROCKET_OBJECT_ID = 'rocket.prospector';
const TOGGLE_PART = 'booster';
const ROOM_OBJECT_ID = 'room.workshop';
const PAD_OBJECT_ID = 'pad.launchpad';
const PAD = BASE_WORLD_COORDINATES.launchpad;
const ROOM = BASE_WORLD_COORDINATES.workshop;

// Landnám LaunchPadView measures the rocket socket inside the 672×592 gantry.
const PAD_SOCKET = Object.freeze({ x: 360 / 672, y: 476 / 592 });
const ROCKET_TO_PAD = 0.73;
const PAD_PART = BASE_SCENE_PARTS.launchpad;
const PAD_HEIGHT_UNITS = PAD_PART.worldWidth / PAD_PART.w;
// The rocket's persistent site placement: the gantry socket in world units.
const PAD_SEAT = Object.freeze({
  worldX: PAD.x + PAD_PART.worldWidth * (PAD_SOCKET.x - 0.5),
  worldZ: PAD.z,
  elevation: PAD_HEIGHT_UNITS * (1 - PAD_SOCKET.y),
});
// Room-local x (0..1) maps into the interior; portrait narrows the room frame.
const ROOM_FRAME = Object.freeze({
  landscape: Object.freeze({ left: 0, width: 1 }),
  portrait: Object.freeze({ left: 0.12, width: 0.74 }),
});
const ASSET_ROOT = './assets/';
const VIEW = Object.freeze({ workshop: 'workshop', launchpad: 'launchpad' });

let siteCreates = 0;
function createSite() {
  siteCreates += 1;
  return createBaseSite({
    id: SITE_ID,
    seed: SEED,
    objects: [
      {
        id: ROOM_OBJECT_ID, kind: 'room', type: 'workshop', worldX: ROOM.x, worldZ: ROOM.z,
        label: 'Workshop bay',
      },
      {
        id: PAD_OBJECT_ID, kind: 'launchpad', worldX: PAD.x, worldZ: PAD.z,
        label: 'Launch pad',
      },
      {
        id: ROCKET_OBJECT_ID, kind: 'rocket', rocketId: 'prospector', orientation: 'east',
        ...PAD_SEAT,
        roomPlacement: { roomId: ROOM_OBJECT_ID, x: 0.77 },
        label: 'Prospector',
      },
      {
        id: 'part.engine', kind: 'rocket-part', partId: 'engine', rocketId: 'prospector', fitted: true,
        attachTo: ROCKET_OBJECT_ID, attachSlot: 'engine', label: 'Engine',
      },
      {
        id: 'part.fuel-tank', kind: 'rocket-part', partId: 'fuel-tank', rocketId: 'prospector', fitted: true,
        attachTo: ROCKET_OBJECT_ID, attachSlot: 'fuel-tank', label: 'Fuel tank',
      },
      {
        id: 'part.lander', kind: 'rocket-part', partId: 'lander', rocketId: 'prospector', fitted: true,
        attachTo: ROCKET_OBJECT_ID, attachSlot: 'lander', label: 'Lander module',
      },
      {
        id: 'part.booster', kind: 'rocket-part', partId: 'booster', rocketId: 'prospector', fitted: false,
        attachTo: ROCKET_OBJECT_ID, attachSlot: 'booster',
        roomPlacement: { roomId: ROOM_OBJECT_ID, x: 0.31 }, label: 'Solid booster set',
      },
    ],
  });
}

const site = createSite();
let activeView = VIEW.workshop;
let hotspots = [];
const renderCounts = { workshop: 0, launchpad: 0 };

function getState() {
  const rocket = site.get(ROCKET_OBJECT_ID);
  const parts = site.list().filter(object => object.kind === 'rocket-part' && object.rocketId === rocket.rocketId);
  const fittedIds = parts.filter(part => part.fitted).map(part => part.partId);
  const order = ['engine', 'fuel-tank', 'lander', 'booster'];
  const fitted = order.filter(id => fittedIds.includes(id));
  const byId = Object.fromEntries(parts.map(part => [part.partId, part]));
  return { rocket, parts, fitted, byId, has: id => fitted.includes(id) };
}

function setView(next) {
  if (next === activeView) return;
  activeView = next;
  render();
}

function toggleBooster() {
  const booster = site.get('part.booster');
  site.update('part.booster', { fitted: !booster.fitted });
  render();
}

function roomObjectX(placement, portrait, W) {
  const frame = portrait ? ROOM_FRAME.portrait : ROOM_FRAME.landscape;
  return (frame.left + placement.x * frame.width) * W;
}

// ── overlay wiring ──────────────────────────────────────────────────────────
const app = document.getElementById('app');
const canvas = document.getElementById('world');
const backButton = document.getElementById('back-button');
const rolloutButton = document.getElementById('rollout-button');
const primaryButton = document.getElementById('primary-button');
const viewChip = document.getElementById('view-chip');
const statusSite = document.getElementById('status-site');
const statusRocket = document.getElementById('status-rocket');
const statusParts = document.getElementById('status-parts');
const statusHint = document.getElementById('status-hint');

function updateOverlay(state) {
  const onPad = activeView === VIEW.launchpad;
  const booster = state.byId[TOGGLE_PART];
  app.dataset.view = activeView;
  viewChip.textContent = onPad ? 'LAUNCHPAD' : 'WORKSHOP';
  backButton.disabled = !onPad;
  backButton.textContent = '← Back';
  rolloutButton.hidden = onPad;
  primaryButton.textContent = onPad ? 'Back to workshop' : booster.fitted ? 'Remove booster' : 'Fit booster';
  primaryButton.dataset.action = onPad ? 'workshop' : booster.fitted ? 'remove-booster' : 'fit-booster';
  const compact = window.innerWidth <= 640;
  statusSite.textContent = compact
    ? `EARTH BASE · ${site.seed}`
    : `EARTH BASE · SEED ${site.seed} · SITE ${site.id}`;
  statusRocket.textContent = compact
    ? `${state.rocket.rocketId.toUpperCase()} · ${String(state.rocket.orientation).toUpperCase()}`
    : `ROCKET ${state.rocket.rocketId.toUpperCase()} · ORIENTATION ${String(state.rocket.orientation).toUpperCase()}`;
  statusParts.textContent = `FITTED: ${state.fitted.join(', ')}${booster.fitted ? '' : ' · BOOSTER ON RACK'}`;
  statusHint.textContent = onPad
    ? 'Same rocket object, seated on the pad at the same site.'
    : 'Click the rocket or parts rack to fit or remove the booster.';
}

backButton.addEventListener('click', () => {
  if (activeView === VIEW.launchpad) setView(VIEW.workshop);
});
rolloutButton.addEventListener('click', () => setView(VIEW.launchpad));
primaryButton.addEventListener('click', () => {
  if (activeView === VIEW.launchpad) setView(VIEW.workshop);
  else toggleBooster();
});

// ── assets ──────────────────────────────────────────────────────────────────
const assets = { workshop: null, gantry: null };

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`failed to load ${src}`));
    image.src = src;
  });
}

// ── drawing helpers ─────────────────────────────────────────────────────────
const ART = {
  outline: '#142635',
  blue: '#2f6fae',
  blueDark: '#1f4f82',
  teal: '#2bb3ae',
  steel: '#46586a',
  steelDark: '#2c3a48',
  amber: '#f0b449',
};

function roundedRect(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

// ── rocket painter: separate parts, one object ──────────────────────────────
function drawBoosterUnit(ctx, side, topY, bottomY, width) {
  const cx = side * 20;
  const half = width / 2;
  const bodyTop = topY + 12;
  ctx.fillStyle = ART.steelDark;
  ctx.strokeStyle = ART.outline;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - half * 0.55, bottomY - 7);
  ctx.lineTo(cx - half * 0.95, bottomY);
  ctx.lineTo(cx + half * 0.95, bottomY);
  ctx.lineTo(cx + half * 0.55, bottomY - 7);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  const grad = ctx.createLinearGradient(cx - half, 0, cx + half, 0);
  grad.addColorStop(0, '#b6cee0');
  grad.addColorStop(0.35, '#f4f9fc');
  grad.addColorStop(0.75, '#dcebf5');
  grad.addColorStop(1, '#a3bfd4');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(cx - half, bottomY - 6);
  ctx.lineTo(cx - half, bodyTop + 6);
  ctx.quadraticCurveTo(cx - half, bodyTop, cx - half * 0.55, bodyTop - 4);
  ctx.quadraticCurveTo(cx, bodyTop - 14, cx + half * 0.55, bodyTop - 4);
  ctx.quadraticCurveTo(cx + half, bodyTop, cx + half, bodyTop + 6);
  ctx.lineTo(cx + half, bottomY - 6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = ART.blue;
  ctx.fillRect(cx - half + 1, bodyTop + 15, width - 2, 6);
  ctx.fillStyle = ART.teal;
  ctx.fillRect(cx - half + 1, bottomY - 22, width - 2, 3);
  ctx.strokeStyle = 'rgba(20,38,53,.35)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - half + 1, bodyTop + 36);
  ctx.lineTo(cx + half - 1, bodyTop + 36);
  ctx.stroke();
}

function drawRocket(ctx, { x, y, height, fitted, orientation }) {
  const scale = height / 100;
  const has = id => fitted.includes(id);
  const hatchSide = orientation === 'west' ? -1 : 1;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  ctx.fillStyle = 'rgba(8,14,22,.32)';
  ctx.beginPath();
  ctx.ellipse(0, 2, 25, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  if (has('booster')) {
    drawBoosterUnit(ctx, -1, -72, 0, 10);
    drawBoosterUnit(ctx, 1, -72, 0, 10);
    ctx.strokeStyle = ART.outline;
    ctx.lineWidth = 3;
    for (const yy of [-58, -30]) {
      ctx.beginPath();
      ctx.moveTo(-13, yy);
      ctx.lineTo(-15, yy);
      ctx.moveTo(13, yy);
      ctx.lineTo(15, yy);
      ctx.stroke();
    }
  }

  if (has('engine')) {
    ctx.fillStyle = '#3c4d5f';
    ctx.strokeStyle = ART.outline;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-5, -13);
    ctx.lineTo(-9, 0);
    ctx.lineTo(9, 0);
    ctx.lineTo(5, -13);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(240,180,90,.38)';
    ctx.beginPath();
    ctx.ellipse(0, -0.6, 6.2, 1.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(210,230,245,.35)';
    ctx.lineWidth = 1.1;
    for (const dx of [-4, 0, 4]) {
      ctx.beginPath();
      ctx.moveTo(dx * 0.7, -11);
      ctx.lineTo(dx, -1.5);
      ctx.stroke();
    }
  }

  const hullGrad = ctx.createLinearGradient(-12, 0, 12, 0);
  hullGrad.addColorStop(0, '#b6cfe1');
  hullGrad.addColorStop(0.22, '#f2f8fc');
  hullGrad.addColorStop(0.56, '#e4eff7');
  hullGrad.addColorStop(0.86, '#bad2e4');
  hullGrad.addColorStop(1, '#9fbcd2');
  ctx.fillStyle = hullGrad;
  ctx.strokeStyle = ART.outline;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(-12, -10);
  ctx.lineTo(-12, -75);
  ctx.quadraticCurveTo(-12, -82, -5, -82);
  ctx.lineTo(5, -82);
  ctx.quadraticCurveTo(12, -82, 12, -75);
  ctx.lineTo(12, -10);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.save();
  ctx.beginPath();
  ctx.rect(-11, -81, 22, 72);
  ctx.clip();
  ctx.fillStyle = ART.blue;
  ctx.fillRect(-12, -77, 24, 6);
  ctx.fillRect(-12, -24, 24, 5);
  ctx.fillStyle = ART.teal;
  ctx.fillRect(-12, -27, 24, 2);
  ctx.fillStyle = 'rgba(255,255,255,.35)';
  ctx.fillRect(-7.5, -76, 2.2, 6);
  ctx.restore();

  ctx.strokeStyle = 'rgba(20,38,53,.32)';
  ctx.lineWidth = 1;
  for (const yy of [-30, -47, -64]) {
    ctx.beginPath();
    ctx.moveTo(-11, yy);
    ctx.lineTo(11, yy);
    ctx.stroke();
  }

  if (has('fuel-tank')) {
    ctx.fillStyle = 'rgba(47,111,174,.18)';
    ctx.strokeStyle = ART.blue;
    ctx.lineWidth = 1.4;
    roundedRect(ctx, -6.5, -61, 13, 17, 3.2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = ART.blue;
    ctx.beginPath();
    ctx.arc(-2.4, -52.5, 1.7, 0, Math.PI * 2);
    ctx.arc(2.4, -52.5, 1.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(20,38,53,.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-4.5, -58);
    ctx.lineTo(4.5, -58);
    ctx.stroke();
  }

  if (has('lander')) {
    ctx.fillStyle = '#f6e2b0';
    ctx.strokeStyle = ART.outline;
    ctx.lineWidth = 1.8;
    roundedRect(ctx, -6.2, -74, 12.4, 12.5, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = ART.amber;
    ctx.fillRect(-5.2, -66.8, 10.4, 2.4);
    ctx.fillStyle = '#2e5c7c';
    ctx.beginPath();
    ctx.arc(-2.3, -70.2, 1.15, 0, Math.PI * 2);
    ctx.arc(2.3, -70.2, 1.15, 0, Math.PI * 2);
    ctx.fill();
  }

  const noseGrad = ctx.createLinearGradient(-12, 0, 12, 0);
  noseGrad.addColorStop(0, '#b9d4e6');
  noseGrad.addColorStop(0.4, '#f4f9fc');
  noseGrad.addColorStop(0.8, '#cfe2ef');
  noseGrad.addColorStop(1, '#a8c4d8');
  ctx.fillStyle = noseGrad;
  ctx.strokeStyle = ART.outline;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(-12, -81);
  ctx.quadraticCurveTo(-11.5, -93, -1.6, -99.5);
  ctx.quadraticCurveTo(0, -101, 1.6, -99.5);
  ctx.quadraticCurveTo(11.5, -93, 12, -81);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-12, -81);
  ctx.quadraticCurveTo(-11.5, -93, -1.6, -99.5);
  ctx.quadraticCurveTo(0, -101, 1.6, -99.5);
  ctx.quadraticCurveTo(11.5, -93, 12, -81);
  ctx.closePath();
  ctx.clip();
  ctx.fillStyle = ART.blue;
  ctx.beginPath();
  ctx.moveTo(-12, -96);
  ctx.quadraticCurveTo(0, -95, 12, -96);
  ctx.lineTo(12, -110);
  ctx.lineTo(-12, -110);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = ART.teal;
  ctx.fillRect(-11.5, -84, 23, 2.2);

  // Orientation: hatch, ladder and pennant follow the rocket's facing.
  const hx = hatchSide * 9.1;
  ctx.fillStyle = ART.blueDark;
  ctx.strokeStyle = ART.outline;
  ctx.lineWidth = 1.6;
  roundedRect(ctx, hx - 3.1, -44, 6.2, 10, 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = 'rgba(170,230,255,.75)';
  roundedRect(ctx, hx - 1.8, -42.4, 3.6, 4.2, 1);
  ctx.fill();
  ctx.strokeStyle = '#5d6f80';
  ctx.lineWidth = 1.1;
  for (let i = 0; i < 7; i++) {
    const ly = -42 + i * 3.4;
    ctx.beginPath();
    ctx.moveTo(hatchSide * 12.2, ly);
    ctx.lineTo(hatchSide * 14.8, ly);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(hatchSide * 13.5, -43);
  ctx.lineTo(hatchSide * 13.5, -21);
  ctx.stroke();

  ctx.strokeStyle = ART.outline;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(0, -101);
  ctx.lineTo(0, -109);
  ctx.stroke();
  ctx.fillStyle = ART.amber;
  ctx.beginPath();
  ctx.moveTo(0, -109);
  ctx.lineTo(hatchSide * 9, -106);
  ctx.lineTo(0, -103);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

function drawRackBooster(ctx, x, baseY, height) {
  const scale = height / 74;
  ctx.save();
  ctx.translate(x, baseY);
  ctx.scale(scale, scale);
  drawBoosterUnit(ctx, -1, -72, 0, 10);
  drawBoosterUnit(ctx, 1, -72, 0, 10);
  ctx.restore();
}

// ── workshop interior ───────────────────────────────────────────────────────
function drawCeiling(ctx, W, H) {
  const ceilH = H * 0.075;
  ctx.fillStyle = '#12202c';
  ctx.fillRect(0, 0, W, ceilH);
  ctx.strokeStyle = '#2b3f50';
  ctx.lineWidth = Math.max(6, H * 0.008);
  ctx.beginPath();
  ctx.moveTo(0, ceilH);
  ctx.lineTo(W, ceilH);
  ctx.stroke();
  ctx.lineWidth = Math.max(4, H * 0.006);
  for (let x = -ceilH; x < W + ceilH; x += Math.max(80, W * 0.11)) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + ceilH, ceilH);
    ctx.moveTo(x + ceilH, 0);
    ctx.lineTo(x, ceilH);
    ctx.stroke();
  }
}

function drawLamp(ctx, x, topY, W) {
  const shadeW = Math.max(34, W * 0.04);
  const shadeH = Math.max(13, W * 0.014);
  ctx.strokeStyle = '#101b26';
  ctx.lineWidth = Math.max(2, W * 0.002);
  ctx.beginPath();
  ctx.moveTo(x, 0);
  ctx.lineTo(x, topY);
  ctx.stroke();
  ctx.fillStyle = '#20313f';
  ctx.strokeStyle = '#0e1822';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x - shadeW / 2, topY + shadeH);
  ctx.lineTo(x - shadeW * 0.22, topY);
  ctx.lineTo(x + shadeW * 0.22, topY);
  ctx.lineTo(x + shadeW / 2, topY + shadeH);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ffe7b0';
  ctx.fillRect(x - shadeW * 0.32, topY + shadeH - 3, shadeW * 0.64, 4);
  const glow = ctx.createRadialGradient(x, topY + shadeH, 4, x, topY + shadeH, shadeW * 4);
  glow.addColorStop(0, 'rgba(255,224,150,.24)');
  glow.addColorStop(1, 'rgba(255,224,150,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, topY + shadeH, shadeW * 4, 0, Math.PI * 2);
  ctx.fill();
}

function drawWorkshopWall(ctx, W, H, floorY, windowRect, showBayLabel) {
  const wall = ctx.createLinearGradient(0, 0, 0, floorY);
  wall.addColorStop(0, '#1a2b3a');
  wall.addColorStop(0.65, '#243b4d');
  wall.addColorStop(1, '#1c2f3f');
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, W, floorY);

  ctx.strokeStyle = 'rgba(180,215,235,.07)';
  ctx.lineWidth = 2;
  const cols = Math.max(4, Math.round(W / 220));
  for (let i = 1; i < cols; i++) {
    const x = (W * i) / cols;
    ctx.beginPath();
    ctx.moveTo(x, H * 0.075);
    ctx.lineTo(x, floorY - H * 0.05);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(0, H * 0.42);
  ctx.lineTo(W, H * 0.42);
  ctx.stroke();

  ctx.fillStyle = 'rgba(200,225,240,.12)';
  for (let i = 1; i < cols; i++) {
    for (const y of [H * 0.11, H * 0.4, H * 0.66]) {
      if (y < floorY - 12) {
        ctx.beginPath();
        ctx.arc((W * i) / cols - 8, y, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc((W * i) / cols + 8, y, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  ctx.fillStyle = '#172633';
  ctx.fillRect(0, floorY - H * 0.05, W, H * 0.05);
  ctx.fillStyle = '#2f4457';
  ctx.fillRect(0, floorY - H * 0.05, W, 3);

  if (showBayLabel) {
    ctx.save();
    ctx.fillStyle = 'rgba(210,230,245,.28)';
    ctx.font = `700 ${Math.max(11, Math.min(16, W * 0.012))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillText('HANGAR 01 · ASSEMBLY BAY', W * 0.06, windowRect.y + windowRect.h + H * 0.06);
    ctx.restore();
  }
}

function drawBayAlcove(ctx, rect, W) {
  const fill = ctx.createLinearGradient(0, rect.y, 0, rect.y + rect.h);
  fill.addColorStop(0, '#152433');
  fill.addColorStop(1, '#0d1721');
  ctx.fillStyle = fill;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

  ctx.strokeStyle = 'rgba(170,205,230,.10)';
  ctx.lineWidth = 2;
  for (let i = 1; i < 4; i++) {
    const x = rect.x + (rect.w * i) / 4;
    ctx.beginPath();
    ctx.moveTo(x, rect.y);
    ctx.lineTo(x, rect.y + rect.h);
    ctx.stroke();
  }
  for (let i = 1; i < 3; i++) {
    const y = rect.y + (rect.h * i) / 3;
    ctx.beginPath();
    ctx.moveTo(rect.x, y);
    ctx.lineTo(rect.x + rect.w, y);
    ctx.stroke();
  }

  ctx.strokeStyle = '#33475a';
  ctx.lineWidth = Math.max(8, W * 0.012);
  ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);

  const beamH = Math.max(16, rect.h * 0.07);
  const beamY = rect.y + rect.h - beamH;
  ctx.fillStyle = '#1c2a37';
  ctx.fillRect(rect.x, beamY, rect.w, beamH);
  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.x, beamY, rect.w, beamH);
  ctx.clip();
  ctx.fillStyle = '#d9a93e';
  for (let x = rect.x - beamH; x < rect.x + rect.w + beamH; x += beamH * 1.8) {
    ctx.beginPath();
    ctx.moveTo(x, rect.y + rect.h);
    ctx.lineTo(x + beamH, beamY);
    ctx.lineTo(x + beamH * 1.55, beamY);
    ctx.lineTo(x + beamH * 0.55, rect.y + rect.h);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  const signW = Math.min(rect.w * 0.5, 280);
  const signH = Math.max(22, rect.h * 0.07);
  const sx = rect.x + (rect.w - signW) / 2;
  const sy = rect.y + signH * 0.55;
  ctx.fillStyle = '#223648';
  ctx.strokeStyle = 'rgba(180,210,230,.35)';
  ctx.lineWidth = 2;
  roundedRect(ctx, sx, sy, signW, signH, 4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = 'rgba(225,238,248,.75)';
  ctx.font = `700 ${Math.max(10, signH * 0.46)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('ASSEMBLY BAY 01', sx + signW / 2, sy + signH / 2 + 1);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

function drawWorkshopFloor(ctx, W, H, floorY, rocketX, rocketBaseY, rocketHeight) {
  const floor = ctx.createLinearGradient(0, floorY, 0, H);
  floor.addColorStop(0, '#4f5b68');
  floor.addColorStop(1, '#323e4b');
  ctx.fillStyle = floor;
  ctx.fillRect(0, floorY, W, H - floorY);

  ctx.strokeStyle = 'rgba(15,25,36,.35)';
  ctx.lineWidth = 1.5;
  for (let i = -8; i <= 8; i++) {
    const x0 = W * 0.5 + i * W * 0.09;
    const x1 = W * 0.5 + i * W * 0.24;
    ctx.beginPath();
    ctx.moveTo(x0, floorY);
    ctx.lineTo(x1, H);
    ctx.stroke();
  }
  for (const t of [0.35, 0.72]) {
    const y = floorY + (H - floorY) * t;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(217,169,62,.5)';
  ctx.lineWidth = Math.max(2, rocketHeight * 0.012);
  ctx.setLineDash([Math.max(8, rocketHeight * 0.04), Math.max(6, rocketHeight * 0.028)]);
  ctx.beginPath();
  ctx.ellipse(rocketX, rocketBaseY + rocketHeight * 0.01, rocketHeight * 0.36, rocketHeight * 0.07, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawSiteWindow(ctx, rect, dpr) {
  const off = document.createElement('canvas');
  off.width = Math.max(1, Math.round(rect.w * dpr));
  off.height = Math.max(1, Math.round(rect.h * dpr));
  const g = off.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const pad = site.get(PAD_OBJECT_ID);
  drawBaseScene(g, rect.w, rect.h, {
    seed: site.seed,
    environment: true,
    view: { focusX: pad.worldX, focusZ: pad.worldZ, zoom: 3, anchorX: 0.36, anchorY: 0.67 },
    facilities: siteFacilities().filter(facility => facility.type === 'launchpad'),
    assets: { gantry: assets.gantry },
  });
  ctx.drawImage(off, rect.x, rect.y, rect.w, rect.h);
}

function drawWindow(ctx, rect, W, dpr) {
  ctx.save();
  ctx.beginPath();
  roundedRect(ctx, rect.x, rect.y, rect.w, rect.h, 2);
  ctx.clip();
  drawSiteWindow(ctx, rect, dpr);
  ctx.fillStyle = 'rgba(160,205,225,.07)';
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  ctx.fillStyle = 'rgba(255,255,255,.06)';
  ctx.beginPath();
  ctx.moveTo(rect.x + rect.w * 0.62, rect.y);
  ctx.lineTo(rect.x + rect.w * 0.78, rect.y);
  ctx.lineTo(rect.x + rect.w * 0.42, rect.y + rect.h);
  ctx.lineTo(rect.x + rect.w * 0.26, rect.y + rect.h);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(rect.x + rect.w * 0.84, rect.y);
  ctx.lineTo(rect.x + rect.w * 0.89, rect.y);
  ctx.lineTo(rect.x + rect.w * 0.53, rect.y + rect.h);
  ctx.lineTo(rect.x + rect.w * 0.48, rect.y + rect.h);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  const frame = Math.max(8, Math.min(14, W * 0.009));
  ctx.lineWidth = frame;
  ctx.strokeStyle = '#2b3d4d';
  ctx.strokeRect(rect.x - frame / 2, rect.y - frame / 2, rect.w + frame, rect.h + frame);
  ctx.lineWidth = frame * 0.35;
  ctx.strokeStyle = 'rgba(170,200,220,.35)';
  ctx.strokeRect(rect.x - frame * 0.75, rect.y - frame * 0.75, rect.w + frame * 1.5, rect.h + frame * 1.5);

  const mullion = Math.max(4, W * 0.005);
  ctx.fillStyle = '#243542';
  for (const fx of [1 / 3, 2 / 3]) {
    ctx.fillRect(rect.x + rect.w * fx - mullion / 2, rect.y, mullion, rect.h);
  }
  ctx.fillRect(rect.x, rect.y + rect.h * 0.44 - mullion / 2, rect.w, mullion);

  ctx.fillStyle = '#3a4d5e';
  ctx.fillRect(rect.x - frame * 0.8, rect.y + rect.h + frame * 0.5, rect.w + frame * 1.6, frame * 0.9);
  ctx.fillStyle = 'rgba(200,225,240,.25)';
  ctx.fillRect(rect.x - frame * 0.8, rect.y + rect.h + frame * 0.5, rect.w + frame * 1.6, 2);

  // View tag sits over the glass and mullions so it stays readable at any size.
  const label = `SITE ${SEED} · EARTH BASE`;
  const labelFont = Math.max(9, Math.min(11, W * 0.0085));
  ctx.font = `700 ${labelFont}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  const labelW = ctx.measureText(label).width + 14;
  const labelH = labelFont + 10;
  ctx.fillStyle = 'rgba(9,20,30,.68)';
  roundedRect(ctx, rect.x + 10, rect.y + 10, labelW, labelH, 4);
  ctx.fill();
  ctx.fillStyle = 'rgba(234,243,249,.9)';
  ctx.fillText(label, rect.x + 17, rect.y + 10 + labelH - 6);
}

function drawWorkbench(ctx, x, baseY, width) {
  const height = width * 0.48;
  const topY = baseY - height * 0.62;
  ctx.fillStyle = '#26394b';
  ctx.fillRect(x + width * 0.08, topY + 8, width * 0.06, height * 0.62);
  ctx.fillRect(x + width * 0.86, topY + 8, width * 0.06, height * 0.62);
  ctx.fillStyle = '#2f4356';
  ctx.strokeStyle = '#152331';
  ctx.lineWidth = 2;
  roundedRect(ctx, x + width * 0.16, topY + 16, width * 0.68, height * 0.54, 3);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = 'rgba(180,210,230,.14)';
  ctx.fillRect(x + width * 0.2, topY + 22, width * 0.6, 4);
  ctx.fillStyle = '#5b6e80';
  roundedRect(ctx, x, topY, width, Math.max(8, height * 0.1), 3);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#c8553d';
  roundedRect(ctx, x + width * 0.14, topY - height * 0.16, width * 0.26, height * 0.16, 3);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#e8b84a';
  ctx.fillRect(x + width * 0.24, topY - height * 0.11, width * 0.06, 3);
  ctx.fillStyle = '#1b2c3c';
  roundedRect(ctx, x + width * 0.52, topY - height * 0.34, width * 0.32, height * 0.34, 4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = 'rgba(80,210,200,.55)';
  ctx.fillRect(x + width * 0.55, topY - height * 0.29, width * 0.26, height * 0.24);
}

function drawTrolley(ctx, cx, floorY, width, boosterFitted) {
  const baseH = Math.max(18, width * 0.11);
  const topY = floorY - baseH;
  ctx.fillStyle = 'rgba(8,14,22,.28)';
  ctx.beginPath();
  ctx.ellipse(cx, floorY + 4, width * 0.56, baseH * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();

  for (const dx of [-width * 0.34, width * 0.34]) {
    ctx.fillStyle = '#1b2835';
    ctx.beginPath();
    ctx.arc(cx + dx, floorY - baseH * 0.1, baseH * 0.42, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#71818f';
    ctx.beginPath();
    ctx.arc(cx + dx, floorY - baseH * 0.1, baseH * 0.18, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = '#405262';
  ctx.lineWidth = Math.max(4, width * 0.045);
  ctx.lineCap = 'round';
  for (const dx of [-width * 0.4, width * 0.4]) {
    ctx.beginPath();
    ctx.moveTo(cx + dx, topY);
    ctx.lineTo(cx + dx, topY - width * 0.55);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(cx - width * 0.4, topY - width * 0.55);
  ctx.lineTo(cx + width * 0.4, topY - width * 0.55);
  ctx.stroke();

  ctx.fillStyle = '#44576a';
  ctx.strokeStyle = '#172634';
  ctx.lineWidth = 2;
  roundedRect(ctx, cx - width / 2, topY, width, baseH, 4);
  ctx.fill();
  ctx.stroke();
  ctx.save();
  ctx.beginPath();
  roundedRect(ctx, cx - width / 2, topY, width, baseH, 4);
  ctx.clip();
  ctx.fillStyle = '#d9a93e';
  for (let x = cx - width / 2; x < cx + width / 2; x += 26) {
    ctx.beginPath();
    ctx.moveTo(x, topY + baseH);
    ctx.lineTo(x + baseH, topY);
    ctx.lineTo(x + baseH + 8, topY);
    ctx.lineTo(x + 8, topY + baseH);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  const boosterHeight = rackBoosterHeight(width);
  if (!boosterFitted) {
    drawRackBooster(ctx, cx, topY - 2, boosterHeight);
  } else {
    ctx.save();
    ctx.strokeStyle = 'rgba(210,230,245,.16)';
    ctx.setLineDash([8, 7]);
    ctx.lineWidth = 2;
    ctx.strokeRect(cx - width * 0.22, topY - boosterHeight - 2, width * 0.44, boosterHeight);
    ctx.restore();
  }
}

function rackBoosterHeight(width) {
  return Math.min(width * 0.8, 190);
}

function drawRocketCradle(ctx, x, baseY, rocketHeight) {
  const platformW = rocketHeight * 0.62;
  const platformH = Math.max(10, rocketHeight * 0.06);
  const top = baseY - platformH * 0.2;
  ctx.fillStyle = 'rgba(8,14,22,.3)';
  ctx.beginPath();
  ctx.ellipse(x, top + platformH * 1.05, platformW * 0.62, platformH * 0.55, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#5b6c7d';
  ctx.lineWidth = Math.max(5, platformH * 0.42);
  ctx.lineCap = 'round';
  const hullHalf = rocketHeight * 0.135;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(x + side * platformW * 0.32, top);
    ctx.lineTo(x + side * hullHalf * 1.22, baseY - rocketHeight * 0.22);
    ctx.stroke();
  }

  for (const dx of [-platformW * 0.34, platformW * 0.34]) {
    ctx.fillStyle = '#1b2835';
    ctx.beginPath();
    ctx.arc(x + dx, top + platformH * 0.5, platformH * 0.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#7d8e9e';
    ctx.beginPath();
    ctx.arc(x + dx, top + platformH * 0.5, platformH * 0.22, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = '#4b5f72';
  ctx.strokeStyle = '#172634';
  ctx.lineWidth = 2;
  roundedRect(ctx, x - platformW / 2, top, platformW, platformH, 4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#d9a93e';
  ctx.fillRect(x - platformW * 0.34, top + platformH * 0.28, platformW * 0.16, platformH * 0.44);
  ctx.fillRect(x + platformW * 0.18, top + platformH * 0.28, platformW * 0.16, platformH * 0.44);
}

function drawWorkshopView(ctx, W, H, state, dpr) {
  const portrait = W < H * 0.78;
  const floorY = H * (portrait ? 0.7 : 0.76);
  const windowRect = portrait
    ? { x: W * 0.07, y: H * 0.095, w: W * 0.86, h: H * 0.3 }
    : { x: W * 0.055, y: H * 0.105, w: W * 0.5, h: H * 0.46 };
  const bayRect = portrait
    ? { x: W * 0.14, y: H * 0.45, w: W * 0.84, h: floorY - H * 0.45 - 4 }
    : { x: W * 0.58, y: H * 0.09, w: W * 0.37, h: floorY - H * 0.09 - 4 };

  drawWorkshopWall(ctx, W, H, floorY, windowRect, !portrait);
  drawCeiling(ctx, W, H);
  drawBayAlcove(ctx, bayRect, W);
  drawWindow(ctx, windowRect, W, dpr);

  const room = site.get(ROOM_OBJECT_ID);
  const rocket = state.rocket;
  const booster = state.byId[TOGGLE_PART];
  if (!room || rocket.roomPlacement?.roomId !== room.id || booster.roomPlacement?.roomId !== room.id) {
    throw new Error('workshop objects must be placed in room.workshop');
  }
  const rocketX = roomObjectX(rocket.roomPlacement, portrait, W);
  const rocketBaseY = H * (portrait ? 0.87 : 0.875);
  const rocketHeight = H * (portrait ? 0.33 : 0.47);
  drawWorkshopFloor(ctx, W, H, floorY, rocketX, rocketBaseY, rocketHeight);

  if (!portrait) {
    drawWorkbench(ctx, W * 0.045, floorY + H * 0.015, Math.min(W * 0.15, 220));
  }

  const rackCx = roomObjectX(booster.roomPlacement, portrait, W);
  const rackWidth = Math.min(W * (portrait ? 0.34 : 0.16), 260);
  const rackFloorY = H * (portrait ? 0.79 : 0.845);
  drawTrolley(ctx, rackCx, rackFloorY, rackWidth, booster.fitted);

  drawRocketCradle(ctx, rocketX, rocketBaseY, rocketHeight);
  drawRocket(ctx, {
    x: rocketX,
    y: rocketBaseY,
    height: rocketHeight,
    fitted: state.fitted,
    orientation: rocket.orientation,
  });

  if (!portrait) {
    drawLamp(ctx, W * 0.64, H * 0.14, W);
    drawLamp(ctx, W * 0.9, H * 0.19, W);
  }

  hotspots.push({
    name: 'rocket',
    action: 'toggle-booster',
    x: rocketX - rocketHeight * 0.32,
    y: rocketBaseY - rocketHeight * 1.12,
    w: rocketHeight * 0.64,
    h: rocketHeight * 1.16,
  });
  hotspots.push({
    name: 'rack',
    action: 'toggle-booster',
    x: rackCx - rackWidth * 0.56,
    y: rackFloorY - rackWidth * 0.58 - rackBoosterHeight(rackWidth),
    w: rackWidth * 1.12,
    h: rackBoosterHeight(rackWidth) + rackWidth * 0.58 + 20,
  });
}

// ── launchpad view (same site, different projection) ────────────────────────
function siteFacilities() {
  const facilities = [];
  for (const object of site.list()) {
    if (object.kind === 'room') {
      facilities.push({ id: object.id, type: object.type ?? 'workshop', worldX: object.worldX, worldZ: object.worldZ });
    } else if (object.kind === 'launchpad') {
      facilities.push({ id: object.id, type: object.kind, worldX: object.worldX, worldZ: object.worldZ });
    }
  }
  return facilities;
}

function padRocketObject(state) {
  const rocket = site.get(ROCKET_OBJECT_ID);
  return {
    id: rocket.id,
    worldX: rocket.worldX,
    worldZ: rocket.worldZ,
    elevation: rocket.elevation,
    draw(ctx, at) {
      drawRocket(ctx, {
        x: at.x,
        y: at.y,
        height: PAD_HEIGHT_UNITS * ROCKET_TO_PAD * at.scale,
        fitted: state.fitted,
        orientation: rocket.orientation,
      });
    },
  };
}

function drawLaunchpadView(ctx, W, H, state) {
  const portrait = W < H * 0.78;
  const baseCamera = createBaseCamera(W, H);
  const spanX = portrait ? 38 : 60;
  const spanY = portrait ? 48 : 34;
  const zoom = Math.max(
    1.3,
    Math.min(3, W / (baseCamera.scale * spanX), H / (baseCamera.scale * spanY)),
  );
  const rocket = site.get(ROCKET_OBJECT_ID);
  drawBaseScene(ctx, W, H, {
    seed: site.seed,
    environment: true,
    view: { focusX: rocket.worldX, focusZ: rocket.worldZ, zoom, anchorX: portrait ? 0.57 : 0.5, anchorY: portrait ? 0.6 : 0.62 },
    facilities: siteFacilities(),
    assets: { workshop: assets.workshop, gantry: assets.gantry },
    objects: [padRocketObject(state)],
  });
}

// ── render loop ─────────────────────────────────────────────────────────────
function drawLoading(ctx, W, H) {
  ctx.fillStyle = '#0c1722';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(210,230,245,.7)';
  ctx.font = '600 15px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('Loading Earth base site…', W / 2, H / 2);
  ctx.textAlign = 'left';
}

function render() {
  const rect = canvas.getBoundingClientRect();
  const W = Math.max(1, Math.round(rect.width));
  const H = Math.max(1, Math.round(rect.height));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const pixelW = Math.round(W * dpr);
  const pixelH = Math.round(H * dpr);
  if (canvas.width !== pixelW || canvas.height !== pixelH) {
    canvas.width = pixelW;
    canvas.height = pixelH;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  hotspots = [];
  const state = getState();
  if (!assets.workshop || !assets.gantry) {
    drawLoading(ctx, W, H);
    updateOverlay(state);
    return;
  }
  if (activeView === VIEW.workshop) drawWorkshopView(ctx, W, H, state, dpr);
  else drawLaunchpadView(ctx, W, H, state);
  renderCounts[activeView] += 1;
  updateOverlay(state);
}

function hitAt(event) {
  const rect = canvas.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  return [...hotspots].reverse().find(hot => x >= hot.x && x <= hot.x + hot.w && y >= hot.y && y <= hot.y + hot.h);
}

canvas.addEventListener('click', event => {
  const hit = hitAt(event);
  if (!hit) return;
  if (hit.action === 'toggle-booster' && activeView === VIEW.workshop) toggleBooster();
});
canvas.addEventListener('pointermove', event => {
  canvas.style.cursor = hitAt(event) ? 'pointer' : 'default';
});
window.addEventListener('resize', () => render());
if (typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(() => render()).observe(canvas);
}

// ── debug / verification surface ────────────────────────────────────────────
window.__baseDemo = {
  site,
  get siteCreates() { return siteCreates; },
  get view() { return activeView; },
  snapshot() {
    const state = getState();
    return {
      view: activeView,
      site: site.snapshot(),
      rocket: {
        id: ROCKET_OBJECT_ID,
        rocketId: state.rocket.rocketId,
        orientation: state.rocket.orientation,
        fittedParts: state.fitted,
      },
      siteCreates,
      renderCounts: { ...renderCounts },
      terrainSamples: {
        launchpad: sampleBaseTerrain(PAD.x, PAD.z, site.seed),
        workshop: sampleBaseTerrain(ROOM.x, ROOM.z, site.seed),
      },
      overlay: {
        viewChip: viewChip.textContent,
        primary: primaryButton.textContent,
        backDisabled: backButton.disabled,
        rolloutHidden: rolloutButton.hidden,
      },
    };
  },
  hotspots() {
    const rect = canvas.getBoundingClientRect();
    return hotspots.map(hotspot => ({
      name: hotspot.name,
      action: hotspot.action,
      x: rect.left + hotspot.x + hotspot.w / 2,
      y: rect.top + hotspot.y + hotspot.h / 2,
      rect: { x: rect.left + hotspot.x, y: rect.top + hotspot.y, width: hotspot.w, height: hotspot.h },
    }));
  },
  actions: { setView, toggleBooster },
};

async function init() {
  render();
  const [workshop, gantry] = await Promise.all([
    loadImage(`${ASSET_ROOT}${BASE_SCENE_ASSET_MANIFEST.workshop}`),
    loadImage(`${ASSET_ROOT}${BASE_SCENE_ASSET_MANIFEST.gantry}`),
  ]);
  assets.workshop = workshop;
  assets.gantry = gantry;
  render();
  window.__baseDemoReady = true;
}

init().catch(error => {
  console.error(error);
  const rect = canvas.getBoundingClientRect();
  const W = Math.max(1, Math.round(rect.width));
  const H = Math.max(1, Math.round(rect.height));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawLoading(ctx, W, H);
  ctx.fillStyle = '#ffb4a8';
  ctx.textAlign = 'center';
  ctx.fillText(String(error?.message ?? error), W / 2, H / 2 + 26);
  ctx.textAlign = 'left';
});
