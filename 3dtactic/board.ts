// 3dtactic — board, tiles and unit visuals (content layer).
// Reuses the engine's grid.ts for coordinates/queries; this file owns the
// *content*: what tile types exist, the arena layout, and the meshes.

import * as THREE from 'three'
import type { Grid, Cell } from '../src/engine/index.js'

// ── Tile types ──────────────────────────────────────────────────────────────

export type TileType =
  | 'floor' | 'conduit' | 'spike' | 'pillar' | 'pit' | 'slick'
  | 'vault' | 'spring' | 'hook'

export interface TileDef {
  label:   string
  glyph:   string
  color:   number   // pad / legend tint
  blocks:  boolean  // impassable to stand on / path through
  pad:     boolean  // draws an emissive floor pad
  desc:    string
}

export const TILE_DEFS: Record<TileType, TileDef> = {
  floor:   { label: 'Floor',   glyph: '·', color: 0x556080, blocks: false, pad: false, desc: 'Plain ground.' },
  conduit: { label: 'Conduit', glyph: '⚡', color: 0x33e0ff, blocks: false, pad: true,  desc: 'Strike from here: ×1.7 damage, cheap flow.' },
  spike:   { label: 'Spikes',  glyph: '▲', color: 0xff5533, blocks: false, pad: true,  desc: 'Anything standing here takes damage each round.' },
  pillar:  { label: 'Pillar',  glyph: '▮', color: 0x8a8aa0, blocks: true,  pad: false, desc: 'Cover. Blocks movement, strikes and dashes.' },
  pit:     { label: 'Pit',     glyph: '✖', color: 0xc24a7a, blocks: true,  pad: false, desc: 'Knock a foe in for an instant kill.' },
  slick:   { label: 'Slick',   glyph: '≈', color: 0x55ffcc, blocks: false, pad: true,  desc: 'Moving onto it slides you one extra tile.' },
  vault:   { label: 'Vault',   glyph: '↟', color: 0xffd24a, blocks: false, pad: true,  desc: 'Step on to load — your next strike costs no flow.' },
  spring:  { label: 'Spring',  glyph: '➤', color: 0x9b8cff, blocks: false, pad: true,  desc: 'Flings a shoved foe an extra tile (combo into hazards).' },
  hook:    { label: 'Hook',    glyph: '↩', color: 0x44ddaa, blocks: false, pad: true,  desc: 'Strike from here PULLS the foe toward you.' },
}

// Ember is a *dynamic* hazard (not a static tile) — colour used for its mesh/legend.
export const EMBER_COLOR = 0xff7a1a

// ── Units ────────────────────────────────────────────────────────────────────

export type HeroClass = 'striker' | 'lancer'
export type EnemyKind = 'rusher' | 'zoner' | 'bruiser'

export interface Unit {
  id:     string
  team:   'player' | 'enemy'
  kind?:  EnemyKind     // enemies only; default 'rusher'
  col:    number
  row:    number
  hp:     number
  maxHp:  number
  mesh:   THREE.Group
  alive:  boolean
}

// ── Arena layout ──────────────────────────────────────────────────────────────
// 7×7. Authored top-down: string row 0 is the FAR side (high grid row), the last
// string row is the NEAR side (player). Enemy spawns are fixed below.

const LAYOUT = [
  '...C...',  // row6 (far): centre conduit
  '.#...#.',  // row5: corner pillars (cover near the foes)
  'FS.P.SF',  // row4: ember/spike … pit … spike/ember
  '.>H.H>.',  // row3: spring · hook … hook · spring
  'C..P..C',  // row2: side conduits … centre pit
  '.#.V.#.',  // row1: pillars + a Vault right above the player
  '...@...',  // row0 (near): player
]

const GLYPH_TO_TILE: Record<string, TileType> = {
  '.': 'floor', 'S': 'spike', 'C': 'conduit', '#': 'pillar', 'P': 'pit',
  '~': 'slick', 'V': 'vault', '>': 'spring', 'H': 'hook',
}

export interface ArenaData {
  cols: number
  rows: number
  tiles: TileType[][]                       // tiles[row][col]
  tileAt(col: number, row: number): TileType
  playerStart: Cell
  enemyStarts: Cell[]
  emberStarts: Cell[]
}

/**
 * Random enemy spawns in the far half (rows ≥ 3): distinct, non-blocked, never the
 * player's cell. Shared by the live game (replayability) and the sim harness (so the
 * tuned difficulty matches what ships). `rng` defaults to Math.random.
 */
export function randomEnemySpawns(arena: ArenaData, count: number, rng: () => number = Math.random): Cell[] {
  const cells: Cell[] = []
  let tries = 0
  while (cells.length < count && tries++ < 400) {
    const col = Math.floor(rng() * arena.cols)
    const row = 3 + Math.floor(rng() * (arena.rows - 3))
    if (TILE_DEFS[arena.tileAt(col, row)].blocks) continue
    if (col === arena.playerStart.col && row === arena.playerStart.row) continue
    if (cells.some(c => c.col === col && c.row === row)) continue
    cells.push({ col, row })
  }
  return cells
}

export function parseArena(): ArenaData {
  const rows = LAYOUT.length
  const cols = LAYOUT[0].length
  const tiles: TileType[][] = Array.from({ length: rows }, () => Array(cols).fill('floor' as TileType))
  let playerStart: Cell = { col: 3, row: 0 }
  const emberStarts: Cell[] = []

  for (let r = 0; r < rows; r++) {
    const gridRow = rows - 1 - r
    const line = LAYOUT[r]
    for (let c = 0; c < cols; c++) {
      const ch = line[c]
      if (ch === '@') { playerStart = { col: c, row: gridRow } }
      else if (ch === 'F') { tiles[gridRow][c] = 'floor'; emberStarts.push({ col: c, row: gridRow }) }
      else tiles[gridRow][c] = GLYPH_TO_TILE[ch] ?? 'floor'
    }
  }

  // Fallback/default spawns — sized to the run loop's max wave (6 foes). Actual
  // gameplay always overrides these via randomEnemySpawns(arena, count).
  const enemyStarts: Cell[] = [
    { col: 1, row: 6 }, { col: 5, row: 6 }, { col: 2, row: 5 }, { col: 4, row: 5 },
    { col: 0, row: 5 }, { col: 6, row: 5 },
  ]

  return {
    cols, rows, tiles,
    tileAt: (col, row) => (tiles[row]?.[col] ?? 'floor'),
    playerStart, enemyStarts, emberStarts,
  }
}

// ── Visual build ───────────────────────────────────────────────────────────────

export interface BoardVisuals {
  group: THREE.Group
  pulse(t: number): void
}

/**
 * Mark pillar/pit cells impassable on the grid. Pure (no Three.js) — shared by the
 * visual `buildBoard` and the headless sim harness so blocking can never diverge.
 */
export function applyArenaBlocking(grid: Grid, arena: ArenaData): void {
  for (let row = 0; row < arena.rows; row++)
    for (let col = 0; col < arena.cols; col++)
      if (TILE_DEFS[arena.tileAt(col, row)].blocks) grid.setBlocked(col, row, true)
}

export function buildBoard(scene: THREE.Scene, grid: Grid, arena: ArenaData): BoardVisuals {
  const group = new THREE.Group()
  scene.add(group)
  const cs = grid.cellSize
  applyArenaBlocking(grid, arena)

  // Arena floor slab
  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(arena.cols * cs + 0.6, 0.4, arena.rows * cs + 0.6),
    new THREE.MeshStandardMaterial({ color: 0x14141f, roughness: 0.95, metalness: 0.05 }),
  )
  slab.position.set(0, -0.2, 0)
  slab.receiveShadow = true
  group.add(slab)

  const pillarMat = new THREE.MeshStandardMaterial({ color: 0x5a5a70, roughness: 0.8, metalness: 0.25 })
  const padGeo = new THREE.BoxGeometry(cs * 0.86, 0.06, cs * 0.86)
  const pulseMats: { mat: THREE.MeshStandardMaterial; base: number; phase: number }[] = []

  for (let row = 0; row < arena.rows; row++) {
    for (let col = 0; col < arena.cols; col++) {
      const tile = arena.tileAt(col, row)
      const def = TILE_DEFS[tile]
      const p = grid.cellToWorld(col, row)

      if (tile === 'pillar') {
        grid.setBlocked(col, row, true)
        const m = new THREE.Mesh(new THREE.BoxGeometry(cs * 0.8, 1.5, cs * 0.8), pillarMat)
        m.position.set(p.x, 0.75, p.z); m.castShadow = true; m.receiveShadow = true
        group.add(m)
      } else if (tile === 'pit') {
        grid.setBlocked(col, row, true)
        const hole = new THREE.Mesh(
          new THREE.BoxGeometry(cs * 0.92, 0.8, cs * 0.92),
          new THREE.MeshStandardMaterial({ color: 0x05050a, roughness: 1 }),
        )
        hole.position.set(p.x, -0.45, p.z); group.add(hole)
        const rim = new THREE.Mesh(
          new THREE.BoxGeometry(cs * 0.96, 0.05, cs * 0.96),
          new THREE.MeshStandardMaterial({ color: 0x2a1224, emissive: 0xc24a7a, emissiveIntensity: 0.5 }),
        )
        rim.position.set(p.x, 0.02, p.z); group.add(rim)
      } else if (def.pad) {
        const mat = new THREE.MeshStandardMaterial({
          color: def.color, roughness: 0.5, metalness: 0.2,
          emissive: new THREE.Color(def.color), emissiveIntensity: 0.5,
        })
        const m = new THREE.Mesh(padGeo, mat)
        m.position.set(p.x, 0.03, p.z); m.receiveShadow = true
        group.add(m)
        pulseMats.push({ mat, base: 0.5, phase: (col * 7 + row * 13) % 7 })
      }
    }
  }

  function pulse(t: number) {
    for (const pm of pulseMats) pm.mat.emissiveIntensity = pm.base + Math.sin(t * 2.2 + pm.phase) * 0.16
  }

  return { group, pulse }
}

// ── Unit meshes ────────────────────────────────────────────────────────────────

export function makeHeroMesh(): THREE.Group {
  const g = new THREE.Group()
  const body = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.32, 0.7, 6, 14),
    new THREE.MeshStandardMaterial({ color: 0x0a1430, emissive: 0x3b82f6, emissiveIntensity: 0.9, roughness: 0.35, metalness: 0.4 }),
  )
  body.position.y = 0.75; body.castShadow = true; g.add(body)
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.34, 0.05, 8, 20),
    new THREE.MeshStandardMaterial({ color: 0x88ccff, emissive: 0x66bbff, emissiveIntensity: 1.2 }),
  )
  ring.rotation.x = Math.PI / 2; ring.position.y = 1.05; g.add(ring)
  return g
}

export function makeEnemyMesh(kind: EnemyKind = 'rusher'): THREE.Group {
  const g = new THREE.Group()
  if (kind === 'zoner') {
    // ranged caster — a hovering magenta orb on a thin stalk, visually distinct from rushers
    const stalk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.12, 0.7, 6),
      new THREE.MeshStandardMaterial({ color: 0x2a0a26, emissive: 0x661155, emissiveIntensity: 0.5, roughness: 0.6 }),
    )
    stalk.position.y = 0.35; g.add(stalk)
    const orb = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.34, 0),
      new THREE.MeshStandardMaterial({ color: 0x3a0a3a, emissive: 0xff33cc, emissiveIntensity: 1.1, roughness: 0.35, metalness: 0.4 }),
    )
    orb.position.y = 1.0; orb.castShadow = true; g.add(orb)
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.42, 0.035, 8, 22),
      new THREE.MeshStandardMaterial({ color: 0xff88dd, emissive: 0xff55cc, emissiveIntensity: 1.3 }),
    )
    ring.rotation.x = Math.PI / 2; ring.position.y = 1.0; g.add(ring)
    return g
  }
  if (kind === 'bruiser') {
    // tanky heavy-hitter — a big armored slab, dark amber, visibly heavier than rushers
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.78, 1.25, 0.7),
      new THREE.MeshStandardMaterial({ color: 0x3a1c06, emissive: 0xc25a12, emissiveIntensity: 0.7, roughness: 0.6, metalness: 0.4 }),
    )
    body.position.y = 0.7; body.castShadow = true; g.add(body)
    const pauldron = new THREE.Mesh(
      new THREE.BoxGeometry(1.0, 0.28, 0.86),
      new THREE.MeshStandardMaterial({ color: 0x4a2408, emissive: 0xe07820, emissiveIntensity: 0.9, roughness: 0.55, metalness: 0.45 }),
    )
    pauldron.position.y = 1.18; pauldron.castShadow = true; g.add(pauldron)
    const eye = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.09, 0.05),
      new THREE.MeshStandardMaterial({ color: 0xffcc55, emissive: 0xffaa22, emissiveIntensity: 1.8 }),
    )
    eye.position.set(0, 0.95, 0.36); g.add(eye)
    return g
  }
  const body = new THREE.Mesh(
    new THREE.ConeGeometry(0.42, 1.2, 5),
    new THREE.MeshStandardMaterial({ color: 0x2a0808, emissive: 0xff3322, emissiveIntensity: 0.85, roughness: 0.5, metalness: 0.3 }),
  )
  body.position.y = 0.62; body.castShadow = true; g.add(body)
  const eye = new THREE.Mesh(
    new THREE.SphereGeometry(0.1, 10, 10),
    new THREE.MeshStandardMaterial({ color: 0xffee88, emissive: 0xffcc33, emissiveIntensity: 1.6 }),
  )
  eye.position.set(0, 0.95, 0.3); g.add(eye)
  return g
}
