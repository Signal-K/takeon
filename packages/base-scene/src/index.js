const COLORS = {
  skyTop: '#a8d3e9', skyLow: '#d9e8ed', far: '#a7c1d4', hill: '#879fb4',
  ground: '#7f9a74', ink: '#253b41',
}

const DEFAULT_SEED = 12612
const TERRAIN_TILE_SIZE = 4
const WORLD_GRID_SIZE = 10
const TERRAIN_BOUNDS = Object.freeze({ minX: -112, maxX: 112, minZ: -72, maxZ: 72 })
const VIEW_BOUNDS = Object.freeze({
  landscape: Object.freeze({ minX: -58, maxX: 58, minZ: -30, maxZ: 30 }),
  portrait: Object.freeze({ minX: -52, maxX: 52, minZ: -10, maxZ: 10 }),
})

/** World coordinates are stable game data; pixel positions are camera output. One unit is an abstract scene unit. */
export const BASE_WORLD_COORDINATES = Object.freeze({
  launchpad: Object.freeze({ x: -45, z: 0 }),
  workshop: Object.freeze({ x: -15, z: 0 }),
  storage: Object.freeze({ x: 15, z: 0 }),
  control: Object.freeze({ x: 45, z: 0 }),
})

export const BASE_WORLD_GRID = Object.freeze({ units: 'u', cellSize: WORLD_GRID_SIZE, terrainTileSize: TERRAIN_TILE_SIZE })

const PARTS = Object.freeze({
  // Fit the production v7 side-on sprites into the generated world. The X/Z
  // anchors and world widths remain independent of their source image pixels.
  workshop: { ratio: 68 / 55.165, worldWidth: 23 },
  control: { ratio: 74 / 55.9, worldWidth: 23 },
  storage: { ratio: 192 / 205, worldWidth: 16 },
  launchpad: { ratio: 112 / 98.638, worldWidth: 20 },
  comms: { ratio: .565, worldWidth: 5 },
  lab: { ratio: 1.3, worldWidth: 20 },
})

function mix(a, b, t) { return a + (b - a) * t }
function smooth(t) { return t * t * (3 - 2 * t) }

function hash(seed, n) {
  let x = (seed ^ Math.imul(n + 1, 0x45d9f3b)) | 0
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b)
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b)
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296
}

function hash2(seed, x, z) {
  let value = (seed ^ Math.imul(x | 0, 0x9e3779b1) ^ Math.imul(z | 0, 0x85ebca6b)) | 0
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d)
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b)
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296
}

/** Smooth deterministic value noise sampled only from world-space lattice coordinates. */
function noise2(x, z, seed) {
  const ix = Math.floor(x)
  const iz = Math.floor(z)
  const fx = smooth(x - ix)
  const fz = smooth(z - iz)
  const a = mix(hash2(seed, ix, iz), hash2(seed, ix + 1, iz), fx)
  const b = mix(hash2(seed, ix, iz + 1), hash2(seed, ix + 1, iz + 1), fx)
  return mix(a, b, fz)
}

export function sampleBaseTerrain(x, z, seed = DEFAULT_SEED) {
  const broad = noise2(x * .035, z * .035, seed + 101) * 2 - 1
  const detail = noise2(x * .12, z * .12, seed + 211) * 2 - 1
  return broad * 2.1 + detail * .45
}

function stableIdHash(text) {
  let value = 2166136261
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 16777619)
  return value >>> 0
}

function getFacilityWorldPosition(facility) {
  if (Number.isFinite(facility.worldX) && Number.isFinite(facility.worldZ)) {
    return { x: facility.worldX, z: facility.worldZ }
  }
  if (Number.isFinite(facility.world?.x) && Number.isFinite(facility.world?.z)) {
    return { x: facility.world.x, z: facility.world.z }
  }
  const anchor = BASE_WORLD_COORDINATES[facility.id] ?? BASE_WORLD_COORDINATES[facility.type]
  if (anchor) return { x: anchor.x, z: anchor.z }
  const key = stableIdHash(facility.id || facility.type || 'facility')
  const column = key % 11
  const row = Math.floor(key / 11) % 5
  return { x: (column - 5) * WORLD_GRID_SIZE, z: (row - 2) * WORLD_GRID_SIZE }
}

function projectPlane(camera, x, z) {
  return {
    x: x * camera.cosYaw - z * camera.sinYaw,
    y: (x * camera.sinYaw + z * camera.cosYaw) * camera.verticalScale,
  }
}

/**
 * Build the base camera for a viewport. World X/Z values are never changed by
 * the camera; `view` only chooses the projection crop (a zoomed close-up or a
 * window onto the same site) so hosts can frame one place without a second
 * renderer. With no `view` the projection is identical to 0.1.19.
 */
export function createBaseCamera(width, height, view = {}) {
  const portrait = width < height * .78
  const bounds = portrait ? VIEW_BOUNDS.portrait : VIEW_BOUNDS.landscape
  // Keep the shared facility row side-on on tall screens. Rotating the plane
  // made each fixed X anchor appear at a different height over the legacy
  // runway art; world X/Z values remain identical in either camera.
  const yaw = 0
  const verticalScale = portrait ? 1 : .66
  const camera = { portrait, bounds, yaw, cosYaw: Math.cos(yaw), sinYaw: Math.sin(yaw), verticalScale }
  const corners = [
    projectPlane(camera, bounds.minX, bounds.minZ), projectPlane(camera, bounds.minX, bounds.maxZ),
    projectPlane(camera, bounds.maxX, bounds.minZ), projectPlane(camera, bounds.maxX, bounds.maxZ),
  ]
  const minX = Math.min(...corners.map(point => point.x))
  const maxX = Math.max(...corners.map(point => point.x))
  const minY = Math.min(...corners.map(point => point.y))
  const maxY = Math.max(...corners.map(point => point.y))
  const baseScale = Math.min(
    width * (portrait ? .9 : .86) / Math.max(1, maxX - minX),
    height * (portrait ? .54 : .36) / Math.max(1, maxY - minY),
  )
  const zoom = Number.isFinite(view?.zoom) && view.zoom > 0 ? view.zoom : 1
  const focusX = Number.isFinite(view?.focusX) ? view.focusX : 0
  const focusZ = Number.isFinite(view?.focusZ) ? view.focusZ : 0
  const anchorX = Number.isFinite(view?.anchorX) ? view.anchorX : .5
  const anchorY = Number.isFinite(view?.anchorY) ? view.anchorY : .635
  camera.scale = baseScale * zoom
  camera.centerX = width * anchorX - ((minX + maxX) * .5 + focusX) * camera.scale
  camera.centerY = height * anchorY - ((minY + maxY) * .5 + focusZ * verticalScale) * camera.scale
  camera.screenBounds = { minX: 0, maxX: width, minY: height * .34, maxY: height }
  camera.width = width
  camera.height = height
  camera.view = { focusX, focusZ, zoom, anchorX, anchorY }
  camera.project = (x, z, elevation = 0) => {
    const point = projectPlane(camera, x, z)
    return { x: camera.centerX + point.x * camera.scale, y: camera.centerY + point.y * camera.scale - elevation * camera.scale }
  }
  return camera
}

/**
 * Map persistent world coordinates into a viewport camera. The same facility
 * always has the same (X,Z); only its pixel projection changes with the camera.
 */
export function layoutBaseFacilities(width, height, facilities = [], options = {}) {
  if (width <= 0 || height <= 0) return []
  const seed = options.seed ?? DEFAULT_SEED
  const camera = options.camera ?? createBaseCamera(width, height, options.view)
  return facilities.map((facility, index) => {
    const part = PARTS[facility.type] ?? PARTS.workshop
    const world = getFacilityWorldPosition(facility)
    const widthPx = part.worldWidth * camera.scale
    const heightPx = widthPx / part.ratio
    const base = camera.project(world.x, world.z, sampleBaseTerrain(world.x, world.z, seed))
    return {
      ...facility,
      worldX: world.x,
      worldZ: world.z,
      x: base.x - widthPx / 2,
      y: base.y - heightPx,
      width: widthPx,
      height: heightPx,
      index,
    }
  })
}

/**
 * Project individually placed objects onto the same world terrain and camera
 * as facilities. An object is host-owned data plus a `draw(ctx, at)` painter;
 * `at` carries the projected anchor, camera scale and the source item.
 */
export function layoutBaseObjects(width, height, objects = [], options = {}) {
  if (width <= 0 || height <= 0) return []
  const seed = options.seed ?? DEFAULT_SEED
  const camera = options.camera ?? createBaseCamera(width, height, options.view)
  return objects
    .filter(object => object && object.visible !== false)
    .map((object, index) => {
      const world = getFacilityWorldPosition(object)
      const elevation = sampleBaseTerrain(world.x, world.z, seed) + (Number.isFinite(object.elevation) ? object.elevation : 0)
      const point = camera.project(world.x, world.z, elevation)
      const bias = Number.isFinite(object.bias) ? object.bias : 0
      return {
        ...object,
        worldX: world.x,
        worldZ: world.z,
        x: point.x,
        y: point.y,
        index,
        depth: world.x * camera.sinYaw + world.z * camera.cosYaw + bias,
      }
    })
    .sort((a, b) => a.depth - b.depth || a.index - b.index)
}

/**
 * Create the persistent state for one Earth base site. Objects are plain data
 * with stable ids; views read clones and never regenerate the site. Mutations
 * bump `revision`, so a view switch can be checked to leave it untouched.
 */
export function createBaseSite({ id, seed = DEFAULT_SEED, objects = [] } = {}) {
  if (!id) throw new Error('createBaseSite: id required')
  const data = new Map()
  for (const object of objects) {
    if (!object || !object.id) throw new Error('createBaseSite: every object needs an id')
    if (data.has(object.id)) throw new Error(`createBaseSite: duplicate object id ${object.id}`)
    data.set(object.id, JSON.parse(JSON.stringify(object)))
  }
  let revision = 0
  const clone = value => JSON.parse(JSON.stringify(value))
  return {
    id,
    seed,
    get revision() { return revision },
    has(objectId) { return data.has(objectId) },
    get(objectId) { return data.has(objectId) ? clone(data.get(objectId)) : undefined },
    list() { return [...data.values()].map(clone) },
    place(object) {
      if (!object || !object.id) throw new Error('base site: placed object needs an id')
      data.set(object.id, clone(object))
      revision += 1
      return clone(object)
    },
    update(objectId, patch) {
      if (!data.has(objectId)) return undefined
      const current = data.get(objectId)
      const next = { ...current, ...clone(patch ?? {}), id: current.id }
      data.set(objectId, next)
      revision += 1
      return clone(next)
    },
    remove(objectId) {
      if (!data.delete(objectId)) return false
      revision += 1
      return true
    },
    snapshot() {
      return { id, seed, revision, objects: [...data.values()].map(clone) }
    },
  }
}

function drawSkyAndHills(ctx, width, height, seed) {
  const horizon = height * .405
  const sky = ctx.createLinearGradient(0, 0, 0, horizon)
  sky.addColorStop(0, COLORS.skyTop)
  sky.addColorStop(1, COLORS.skyLow)
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, width, height)

  for (let layer = 0; layer < 3; layer++) {
    const base = height * (.21 + layer * .045)
    const phase = hash(seed + 5, layer) * Math.PI * 2
    const step = Math.max(18, width * .035)
    ctx.beginPath()
    ctx.moveTo(0, height * (.37 + layer * .018))
    for (let x = 0; x <= width + step; x += step) {
      const t = x / Math.max(width, 1) * Math.PI * 3
      const broad = Math.sin(t + phase) * height * .027
      const smaller = Math.sin(t * 1.8 + phase * .7) * height * .012
      const edge = (hash(seed + 15 + layer, Math.floor(x / step)) - .5) * height * .012
      ctx.lineTo(x, base + broad + smaller + edge)
    }
    ctx.lineTo(width, height * (.40 + layer * .008))
    ctx.closePath()
    ctx.fillStyle = [COLORS.far, '#9bb3c6', COLORS.hill][layer]
    ctx.fill()
  }
  // Varied low-poly crowns give the generated field a consistent distant
  // horizon. This backdrop is camera-facing; buildable terrain remains in X/Z.
  const treeStride = Math.max(14, width * .024)
  for (let i = 0; i <= Math.ceil(width / treeStride); i++) {
    const x = i * treeStride
    const crownWidth = treeStride * (.65 + hash(seed + 701, i) * .9)
    const crownHeight = height * (.014 + hash(seed + 702, i) * .023)
    const baseY = horizon + height * (.004 + hash(seed + 703, i) * .018)
    ctx.beginPath()
    ctx.moveTo(x - crownWidth * .6, baseY)
    ctx.lineTo(x - crownWidth * .48, baseY - crownHeight * .35)
    ctx.lineTo(x - crownWidth * .28, baseY - crownHeight * .28)
    ctx.lineTo(x - crownWidth * .12, baseY - crownHeight)
    ctx.lineTo(x + crownWidth * .08, baseY - crownHeight * .62)
    ctx.lineTo(x + crownWidth * .32, baseY - crownHeight * .84)
    ctx.lineTo(x + crownWidth * .52, baseY - crownHeight * .22)
    ctx.lineTo(x + crownWidth * .62, baseY)
    ctx.closePath()
    ctx.fillStyle = ['#66875e', '#718f63', '#789567', '#6a895e'][i % 4]
    ctx.fill()
  }
  ctx.fillStyle = COLORS.ground
  ctx.fillRect(0, horizon, width, height - horizon)
  return horizon
}

function fillTriangle(ctx, a, b, c, color) {
  ctx.beginPath()
  ctx.moveTo(a.x, a.y)
  ctx.lineTo(b.x, b.y)
  ctx.lineTo(c.x, c.y)
  ctx.closePath()
  ctx.fillStyle = color
  ctx.fill()
}

function terrainColor(value) {
  const low = [116, 141, 106]
  const high = [135, 158, 121]
  const channels = low.map((channel, index) => Math.round(mix(channel, high[index], value)))
  return `rgb(${channels[0]} ${channels[1]} ${channels[2]})`
}

/** The base field is a seedable low-poly mesh sampled on a fixed world grid. */
function drawWorldTerrain(ctx, camera, seed) {
  const { minX, maxX, minZ, maxZ } = TERRAIN_BOUNDS
  const size = TERRAIN_TILE_SIZE
  const cells = []
  for (let x = minX; x < maxX; x += size) {
    for (let z = minZ; z < maxZ; z += size) cells.push({ x, z })
  }
  for (const { x, z } of cells) {
    const p00 = camera.project(x, z, sampleBaseTerrain(x, z, seed))
    const p10 = camera.project(x + size, z, sampleBaseTerrain(x + size, z, seed))
    const p11 = camera.project(x + size, z + size, sampleBaseTerrain(x + size, z + size, seed))
    const p01 = camera.project(x, z + size, sampleBaseTerrain(x, z + size, seed))
    const variation = noise2((x + size / 2) * .034, (z + size / 2) * .034, seed + 311)
    const shade = terrainColor(variation)
    fillTriangle(ctx, p00, p10, p11, shade)
    fillTriangle(ctx, p00, p11, p01, shade)
  }

  // World-anchored grass tufts are deterministic and sparse; they do not move
  // when the viewport changes and do not require any downloaded texture.
  ctx.lineWidth = Math.max(1, camera.scale * .11)
  for (let x = minX; x < maxX; x += 12) {
    for (let z = minZ; z < maxZ; z += 12) {
      if (hash2(seed + 509, x, z) < .67) continue
      const px = x + hash2(seed + 510, x, z) * 8
      const pz = z + hash2(seed + 511, x, z) * 8
      const point = camera.project(px, pz, sampleBaseTerrain(px, pz, seed))
      const blade = camera.scale * (1.0 + hash2(seed + 512, x, z) * .8)
      ctx.strokeStyle = hash2(seed + 513, x, z) > .5 ? 'rgba(64, 99, 65, .36)' : 'rgba(199, 210, 164, .38)'
      ctx.beginPath()
      ctx.moveTo(point.x, point.y)
      ctx.lineTo(point.x - blade * .25, point.y - blade)
      ctx.moveTo(point.x, point.y)
      ctx.lineTo(point.x + blade * .45, point.y - blade * .8)
      ctx.stroke()
    }
  }
}

function drawGridLine(ctx, camera, from, to, seed) {
  const steps = Math.max(2, Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / 5))
  ctx.beginPath()
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const x = mix(from.x, to.x, t)
    const z = mix(from.z, to.z, t)
    const point = camera.project(x, z, sampleBaseTerrain(x, z, seed) + .08)
    if (i === 0) ctx.moveTo(point.x, point.y)
    else ctx.lineTo(point.x, point.y)
  }
  ctx.stroke()
}

function drawCoordinateDebug(ctx, camera, facilities, seed) {
  const bounds = camera.bounds
  const minX = Math.ceil(bounds.minX / WORLD_GRID_SIZE) * WORLD_GRID_SIZE
  const maxX = Math.floor(bounds.maxX / WORLD_GRID_SIZE) * WORLD_GRID_SIZE
  const minZ = Math.ceil(bounds.minZ / WORLD_GRID_SIZE) * WORLD_GRID_SIZE
  const maxZ = Math.floor(bounds.maxZ / WORLD_GRID_SIZE) * WORLD_GRID_SIZE
  ctx.save()
  ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, monospace'
  ctx.textBaseline = 'middle'
  ctx.beginPath()
  ctx.rect(0, camera.horizon, camera.width, camera.height - camera.horizon)
  ctx.clip()
  for (let x = minX; x <= maxX; x += WORLD_GRID_SIZE) {
    ctx.strokeStyle = x === 0 ? 'rgba(43, 246, 224, .9)' : (x % 20 === 0 ? 'rgba(37, 220, 210, .50)' : 'rgba(34, 188, 196, .24)')
    ctx.lineWidth = x === 0 ? 2 : (x % 20 === 0 ? 1.25 : .8)
    drawGridLine(ctx, camera, { x, z: minZ }, { x, z: maxZ }, seed)
  }
  for (let z = minZ; z <= maxZ; z += WORLD_GRID_SIZE) {
    ctx.strokeStyle = z === 0 ? 'rgba(43, 246, 224, .9)' : (z % 20 === 0 ? 'rgba(37, 220, 210, .50)' : 'rgba(34, 188, 196, .24)')
    ctx.lineWidth = z === 0 ? 2 : (z % 20 === 0 ? 1.25 : .8)
    drawGridLine(ctx, camera, { x: minX, z }, { x: maxX, z }, seed)
  }
  ctx.restore()
  ctx.save()
  ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, monospace'
  ctx.textBaseline = 'middle'

  for (const item of facilities) {
    const point = camera.project(item.worldX, item.worldZ, sampleBaseTerrain(item.worldX, item.worldZ, seed) + .2)
    ctx.strokeStyle = '#5cfff0'
    ctx.lineWidth = 2
    ctx.beginPath(); ctx.arc(point.x, point.y, 5, 0, Math.PI * 2); ctx.stroke()
    const compactId = ({ 'surface-silo': 'silo', 'control-station': 'control' })[item.id] ?? item.id
    const label = camera.portrait
      ? `${compactId} X${item.worldX} Z${item.worldZ}`
      : `${item.id}  X${item.worldX}  Z${item.worldZ}`
    const width = ctx.measureText(label).width + 12
    ctx.fillStyle = 'rgba(5, 26, 34, .9)'
    const labelY = point.y - item.height - 22 - (camera.portrait ? item.index * 20 : 0)
    ctx.fillRect(point.x - width / 2, labelY, width, 18)
    ctx.fillStyle = '#c5fff8'
    ctx.fillText(label, point.x - width / 2 + 6, labelY + 9)
  }
  ctx.fillStyle = 'rgba(5, 26, 34, .88)'
  ctx.fillStyle = '#69fff0'
  ctx.font = '800 11px ui-monospace, SFMono-Regular, Menlo, monospace'
  const gridCaption = `WORLD GRID · ${WORLD_GRID_SIZE}u · X east / Z depth · seed ${seed}`
  ctx.fillStyle = 'rgba(5, 26, 34, .88)'
  ctx.fillRect(12, 72, ctx.measureText(gridCaption).width + 16, 24)
  ctx.fillText(`WORLD GRID · ${WORLD_GRID_SIZE}u · X east / Z depth · seed ${seed}`, 20, 84)
  ctx.restore()
}

/** Draw one transparent prop at its screen projection while keeping its world anchor stable. */
function drawAsset(ctx, image, item) {
  if (!image || !image.complete || !image.naturalWidth) return false
  const ratio = image.naturalWidth / image.naturalHeight
  let width = item.width
  let height = item.height
  if (width / height > ratio) width = height * ratio
  else height = width / ratio
  ctx.drawImage(image, item.x + (item.width - width) / 2, item.y + item.height - height, width, height)
  return true
}

/** Paint seedable world terrain, individually-authored facilities and placed objects. */
export function drawBaseScene(ctx, width, height, options = {}) {
  if (width <= 0 || height <= 0) return []
  const seed = options.seed ?? DEFAULT_SEED
  const dpr = options.dpr || 1
  const camera = options.camera ?? createBaseCamera(width, height, options.view)
  ctx.save()
  ctx.scale(dpr, dpr)
  if (options.environment !== false) {
    camera.horizon = drawSkyAndHills(ctx, width, height, seed)
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, camera.horizon, width, height - camera.horizon)
    ctx.clip()
    drawWorldTerrain(ctx, camera, seed)
    ctx.restore()
  } else camera.horizon = height * .34
  const layout = layoutBaseFacilities(width, height, options.facilities ?? [], { camera, seed })
  if (options.debugCoordinates) drawCoordinateDebug(ctx, camera, layout, seed)
  const objectLayout = layoutBaseObjects(width, height, options.objects ?? [], { camera, seed })

  // Sort by depth so a front object correctly overlaps a farther one without
  // changing either one's stable world-coordinate anchor. Facilities keep their
  // order on ties, so a placed object on a pad paints over its gantry.
  const depth = item => item.worldX * camera.sinYaw + item.worldZ * camera.cosYaw
  const drawOrder = [
    ...layout.map(item => ({ kind: 'facility', item, depth: depth(item) })),
    ...objectLayout.map(item => ({ kind: 'object', item, depth: item.depth })),
  ].sort((a, b) => a.depth - b.depth)
  for (const entry of drawOrder) {
    const item = entry.item
    if (entry.kind === 'object') {
      if (typeof item.draw === 'function') item.draw(ctx, { x: item.x, y: item.y, scale: camera.scale, camera, seed, item })
      continue
    }
    const key = item.type === 'workshop' ? 'workshop' : item.type === 'control' ? 'control' : item.type === 'storage' ? 'storage' : item.type === 'launchpad' ? 'gantry' : item.type
    drawAsset(ctx, options.assets?.[key], item)
    if (item.type === 'control' && options.assets?.dish) {
      drawAsset(ctx, options.assets.dish, {
        x: item.x + item.width * .69,
        y: item.y - item.height * .47,
        width: item.width * .30,
        height: item.height * .55,
      })
    }
  }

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

export const BASE_SCENE_PARTS = Object.freeze(Object.fromEntries(
  Object.entries(PARTS).map(([name, part]) => [name, Object.freeze({ w: part.ratio, h: 1, worldWidth: part.worldWidth })]),
))

export const BASE_SCENE_ASSET_MANIFEST = Object.freeze({
  workshop: 'base/v7/structures/hangar.png',
  control: 'base/v7/structures/agency.png',
  storage: 'base/surface_silo_flat.png',
  gantry: 'base/v7/structures/launchpad.png',
  rocket: 'base/kit/pad-rocket.png',
})
