const COLORS = {
  skyTop: '#a8d3e9', skyLow: '#d9e8ed', far: '#a7c1d4', hill: '#879fb4',
  ground: '#7f9a74', ink: '#253b41',
}

const PARTS = {
  workshop: { w: 2.14, h: 1 },
  control: { w: 2.28, h: 1 },
  storage: { w: 1.52, h: 1 },
  launchpad: { w: .875, h: 1 },
  comms: { w: .565, h: 1 },
  lab: { w: 1.3, h: 1 },
}

function hash(seed, n) {
  let x = (seed ^ Math.imul(n + 1, 0x45d9f3b)) | 0
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b)
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b)
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296
}

/** Arrange authored facilities in a responsive, readable line or two-row portrait composition. */
export function layoutBaseFacilities(width, height, facilities = []) {
  const portrait = width < height * .78
  const floor = height * (portrait ? .7 : .72)
  const pad = Math.max(16, width * .055)
  const gap = portrait ? Math.max(12, width * .035) : Math.max(16, width * .035)
  const maxW = portrait ? width * .48 : Math.min(width * .30, 360)
  const rowCount = portrait ? 2 : 1
  const rows = []
  for (let i = 0; i < rowCount; i++) rows.push([])
  facilities.forEach((facility, i) => rows[i % rowCount].push({ facility, index: i }))
  return facilities.map((facility, index) => {
    const part = PARTS[facility.type] ?? PARTS.workshop
    const row = portrait ? index % 2 : 0
    const col = portrait ? Math.floor(index / 2) : index
    const rowItems = rows[row]
    const cellW = Math.min(maxW, (width - pad * 2 - gap * Math.max(0, rowItems.length - 1)) / Math.max(1, rowItems.length))
    const total = cellW * rowItems.length + gap * Math.max(0, rowItems.length - 1)
    const left = (width - total) / 2
    const itemW = cellW * (portrait ? .96 : .94)
    const itemH = Math.min(height * .46, itemW * part.h / part.w)
    const y = floor - itemH - (portrait ? row * height * .26 : 0)
    return { id: facility.id, type: facility.type, level: Math.max(1, facility.level || 1), label: facility.label, x: left + col * (cellW + gap) + (cellW - itemW) / 2, y, width: itemW, height: itemH, index }
  })
}

function drawTerrain(ctx, w, h, seed) {
  const horizon = h * .42
  const sky = ctx.createLinearGradient(0, 0, 0, horizon)
  sky.addColorStop(0, COLORS.skyTop); sky.addColorStop(1, COLORS.skyLow)
  ctx.fillStyle = sky; ctx.fillRect(0, 0, w, horizon + 1)
  // Layered, procedural mountain silhouettes echo the supplied landscape reference.
  for (let layer = 0; layer < 3; layer++) {
    const base = h * (.205 + layer * .045)
    const phase = hash(seed + 5, layer) * Math.PI * 2
    ctx.beginPath(); ctx.moveTo(0, h * (.37 + layer * .02))
    const step = Math.max(12, w * .035)
    for (let x = 0; x <= w + step; x += step) {
      const t = x / Math.max(w, 1) * Math.PI * 3
      const broad = Math.sin(t + phase) * h * .027
      const smaller = Math.sin(t * 1.8 + phase * .7) * h * .012
      const brokenEdge = (hash(seed + 15 + layer, Math.floor(x / step)) - .5) * h * .012
      ctx.lineTo(x, base + broad + smaller + brokenEdge)
    }
    ctx.lineTo(w, h * (.40 + layer * .008)); ctx.closePath()
    ctx.fillStyle = [COLORS.far, '#9bb3c6', COLORS.hill][layer]
    ctx.fill()
  }
  ctx.fillStyle = COLORS.ground; ctx.fillRect(0, h * .40, w, h * .60)
  // Layered, irregular tree crowns form a proper distant horizon instead of
  // the dotted hedge that made the facilities read like floating icons.
  const stride = Math.max(20, w * .045)
  for (let i = 0; i < Math.ceil(w / stride) + 2; i++) {
    const x = i * stride - stride * .5
    const crownW = stride * (.72 + hash(seed + 40, i) * .72)
    const crownH = h * (.012 + hash(seed + 41, i) * .016)
    const y = h * (.405 + hash(seed + 42, i) * .012)
    const colors = ['#62835e', '#718f63', '#789566', '#66865d']
    ctx.fillStyle = colors[i % colors.length]
    ctx.beginPath()
    ctx.moveTo(x - crownW * .62, y + crownH * .48)
    ctx.lineTo(x - crownW * .55, y - crownH * .08)
    ctx.lineTo(x - crownW * .25, y - crownH * .22)
    ctx.lineTo(x - crownW * .12, y - crownH * .76)
    ctx.lineTo(x + crownW * .14, y - crownH * .52)
    ctx.lineTo(x + crownW * .34, y - crownH)
    ctx.lineTo(x + crownW * .55, y - crownH * .34)
    ctx.lineTo(x + crownW * .66, y + crownH * .48)
    ctx.closePath(); ctx.fill()
  }
  // Wide, subdued faceted patches keep the field readable at mobile scale.
  for (let i = 0; i < 10; i++) {
    const x = hash(seed + 70, i) * w
    const y = h * (.68 + hash(seed + 71, i) * .29)
    const rx = w * (.045 + hash(seed + 72, i) * .085)
    const ry = h * (.014 + hash(seed + 73, i) * .025)
    ctx.fillStyle = i % 2 ? 'rgba(111, 143, 74, .18)' : 'rgba(182, 197, 128, .16)'
    ctx.beginPath()
    const vertices = 7
    for (let point = 0; point < vertices; point++) {
      const angle = point / vertices * Math.PI * 2
      const jitter = .7 + hash(seed + 74 + i, point) * .6
      const px = x + Math.cos(angle) * rx * jitter
      const py = y + Math.sin(angle) * ry * jitter
      if (point === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.closePath(); ctx.fill()
  }
  // Sparse grass marks make the open field read as terrain while leaving the
  // construction area clear enough for facilities and future build pieces.
  ctx.lineWidth = Math.max(1, w * .0015)
  for (let i = 0; i < Math.floor(w / 45); i++) {
    const x = hash(seed + 90, i) * w
    const y = h * (.72 + hash(seed + 91, i) * .24)
    const size = h * (.006 + hash(seed + 92, i) * .007)
    ctx.strokeStyle = i % 2 ? 'rgba(70, 105, 69, .34)' : 'rgba(193, 205, 152, .40)'
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - size * .25, y - size); ctx.moveTo(x, y); ctx.lineTo(x + size * .55, y - size * .75); ctx.stroke()
  }
}

/** Draw individually-authored transparent props. Each remains a separate scene object. */
function drawAsset(ctx, image, item) {
  if (!image || !image.complete || !image.naturalWidth) return false
  const ratio = image.naturalWidth / image.naturalHeight
  let w = item.width
  let h = item.height
  if (w / h > ratio) w = h * ratio
  else h = w / ratio
  ctx.drawImage(image, item.x + (item.width - w) / 2, item.y + item.height - h, w, h)
  return true
}

/** Paint the live, modular base environment into a canvas context. */
export function drawBaseScene(ctx, width, height, options = {}) {
  if (width <= 0 || height <= 0) return []
  const dpr = options.dpr || 1
  ctx.save(); ctx.scale(dpr, dpr)
  drawTerrain(ctx, width, height, options.seed ?? 20261206)
  const facilities = options.facilities ?? []
  const layout = layoutBaseFacilities(width, height, facilities)
  layout.forEach(item => {
    const key = item.type === 'workshop' ? 'workshop' : item.type === 'control' ? 'control' : item.type === 'storage' ? 'storage' : item.type === 'launchpad' ? 'gantry' : item.type
    drawAsset(ctx, options.assets?.[key], item)
    if (item.type === 'control' && options.assets?.dish) {
      drawAsset(ctx, options.assets.dish, {
        x: item.x + item.width * .69,
        y: item.y - item.height * .45,
        width: item.width * .30,
        height: item.height * .55,
      })
    }
  })
  if (options.rocketOnPad) {
    const pad = layout.find(item => item.id === 'launchpad')
    if (pad) drawAsset(ctx, options.assets?.rocket, {
      x: pad.x + pad.width * .35,
      y: pad.y + pad.height * .06,
      width: pad.width * .30,
      height: pad.height * .91,
    })
  }
  ctx.restore()
  return layout
}

export const BASE_SCENE_PARTS = Object.freeze({ ...PARTS })

export const BASE_SCENE_ASSET_MANIFEST = Object.freeze({
  workshop: 'assets/workshop-bay.png',
  control: 'assets/control-cabin.png',
  storage: 'assets/storage-modules.png',
  gantry: 'assets/launch-gantry.png',
  rocket: 'assets/launch-rocket.png',
  dish: 'assets/communications-dish.png',
})
