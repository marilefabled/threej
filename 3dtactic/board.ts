// 3dtactic — board, tiles and unit visuals (content layer).
// Reuses the engine's grid.ts for coordinates/queries; this file owns the
// *content*: what tile types exist, the arena layout, and the meshes.

import * as THREE from 'three'
import type { Grid, Cell } from '../src/engine/index.js'

// ── Tile types ──────────────────────────────────────────────────────────────

export type TileType = 'floor' | 'conduit' | 'spike' | 'pillar' | 'pit' | 'slick'

export interface TileDef {
  label:   string
  glyph:   string
  color:   number   // pad tint (0 = no pad, plain floor)
  blocks:  boolean  // impassable to stand on / path through
  desc:    string
}

export const TILE_DEFS: Record<TileType, TileDef> = {
  floor:   { label: 'Floor',   glyph: '·', color: 0x000000, blocks: false, desc: 'Plain ground.' },
  conduit: { label: 'Conduit', glyph: '⚡', color: 0x33e0ff, blocks: false, desc: 'Strike from here: ×1.7 damage, cheap flow.' },
  spike:   { label: 'Spikes',  glyph: '▲', color: 0xff5533, blocks: false, desc: 'Anything standing here takes damage each round.' },
  pillar:  { label: 'Pillar',  glyph: '▮', color: 0x6a6a7a, blocks: true,  desc: 'Cover. Blocks movement and strikes.' },
  pit:     { label: 'Pit',     glyph: '✖', color: 0x000000, blocks: true,  desc: 'Knock an enemy in for an instant kill.' },
  slick:   { label: 'Slick',   glyph: '≈', color: 0x55ffcc, blocks: false, desc: 'Moving onto it slides you one extra tile.' },
}

// ── Units ────────────────────────────────────────────────────────────────────

export interface Unit {
  id:     string
  team:   'player' | 'enemy'
  col:    number
  row:    number
  hp:     number
  maxHp:  number
  mesh:   THREE.Group
  alive:  boolean
}

// ── Arena layout ──────────────────────────────────────────────────────────────
// 7×7. Authored top-down: string row 0 is the FAR side (high row index), the
// last string row is the NEAR side (player). Converted to grid rows below.

const LAYOUT = [
  '..S.C..',
  '.#...#.',
  '..C.P..',
  '...P...',
  '..P.C..',
  '.#.S.#.',
  '...@...',
]

export interface ArenaData {
  cols: number
  rows: number
  tiles: TileType[][]              // tiles[row][col]
  tileAt(col: number, row: number): TileType
  playerStart: Cell
  enemyStarts: Cell[]
}

const GLYPH_TO_TILE: Record<string, TileType> = {
  '.': 'floor', 'S': 'spike', 'C': 'conduit', '#': 'pillar', 'P': 'pit', '~': 'slick',
}

export function parseArena(): ArenaData {
  const rows = LAYOUT.length
  const cols = LAYOUT[0].length
  const tiles: TileType[][] = Array.from({ length: rows }, () => Array(cols).fill('floor' as TileType))
  let playerStart: Cell = { col: 3, row: 0 }
  const enemyStarts: Cell[] = []

  for (let r = 0; r < rows; r++) {
    // string row 0 → grid row (rows-1); last string row → grid row 0 (near player)
    const gridRow = rows - 1 - r
    const line = LAYOUT[r]
    for (let c = 0; c < cols; c++) {
      const ch = line[c]
      if (ch === '@') { playerStart = { col: c, row: gridRow }; tiles[gridRow][c] = 'floor' }
      else if (ch === 'E') { enemyStarts.push({ col: c, row: gridRow }); tiles[gridRow][c] = 'floor' }
      else tiles[gridRow][c] = GLYPH_TO_TILE[ch] ?? 'floor'
    }
  }

  // Fixed enemy spawns (kept off special tiles, spread across the far half)
  enemyStarts.push({ col: 1, row: 6 }, { col: 5, row: 6 }, { col: 3, row: 5 })

  return {
    cols, rows, tiles,
    tileAt: (col, row) => (tiles[row]?.[col] ?? 'floor'),
    playerStart,
    enemyStarts,
  }
}

// ── Visual build ───────────────────────────────────────────────────────────────

export interface BoardVisuals {
  group: THREE.Group
  flashTile(col: number, row: number, color: number): void
}

export function buildBoard(scene: THREE.Scene, grid: Grid, arena: ArenaData): BoardVisuals {
  const group = new THREE.Group()
  scene.add(group)
  const cs = grid.cellSize

  // Arena floor slab
  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(arena.cols * cs + 0.6, 0.4, arena.rows * cs + 0.6),
    new THREE.MeshStandardMaterial({ color: 0x14141f, roughness: 0.95, metalness: 0.05 }),
  )
  slab.position.set(0, -0.2, 0)
  slab.receiveShadow = true
  group.add(slab)

  // Shared materials per tile type (engine principle: share materials)
  const padMats: Partial<Record<TileType, THREE.MeshStandardMaterial>> = {}
  for (const t of ['conduit', 'spike', 'slick'] as TileType[]) {
    padMats[t] = new THREE.MeshStandardMaterial({
      color: TILE_DEFS[t].color, roughness: 0.5, metalness: 0.2,
      emissive: new THREE.Color(TILE_DEFS[t].color), emissiveIntensity: 0.55,
    })
  }
  const pillarMat = new THREE.MeshStandardMaterial({ color: 0x5a5a70, roughness: 0.8, metalness: 0.25 })
  const padGeo = new THREE.BoxGeometry(cs * 0.88, 0.06, cs * 0.88)

  const flashMats: { mat: THREE.MeshStandardMaterial; t: number; base: number }[] = []

  for (let row = 0; row < arena.rows; row++) {
    for (let col = 0; col < arena.cols; col++) {
      const tile = arena.tileAt(col, row)
      const p = grid.cellToWorld(col, row)

      if (tile === 'pillar') {
        grid.setBlocked(col, row, true)
        const m = new THREE.Mesh(new THREE.BoxGeometry(cs * 0.8, 1.5, cs * 0.8), pillarMat)
        m.position.set(p.x, 0.75, p.z)
        m.castShadow = true; m.receiveShadow = true
        group.add(m)
      } else if (tile === 'pit') {
        grid.setBlocked(col, row, true)
        const m = new THREE.Mesh(
          new THREE.BoxGeometry(cs * 0.92, 0.8, cs * 0.92),
          new THREE.MeshStandardMaterial({ color: 0x05050a, roughness: 1 }),
        )
        m.position.set(p.x, -0.45, p.z)
        group.add(m)
        // faint rim
        const rim = new THREE.Mesh(
          new THREE.BoxGeometry(cs * 0.96, 0.05, cs * 0.96),
          new THREE.MeshStandardMaterial({ color: 0x221122, emissive: 0x551133, emissiveIntensity: 0.4 }),
        )
        rim.position.set(p.x, 0.02, p.z)
        group.add(rim)
      } else if (padMats[tile]) {
        const mat = padMats[tile]!.clone()
        const m = new THREE.Mesh(padGeo, mat)
        m.position.set(p.x, 0.03, p.z)
        m.receiveShadow = true
        group.add(m)
        flashMats.push({ mat, t: 0, base: 0.55 })
      }
    }
  }

  // Gentle pulse on special pads + flash decay handled by caller via frame hook
  const _pulseMats = flashMats.slice()

  function flashTile(col: number, row: number, color: number) {
    // find a pad mat near this cell — cheap: rebuild map not needed for slice
    // (no-op fallback; flashes are driven through particles in main instead)
  }

  // expose pulse update via userData on group for the loop
  ;(group.userData as any).pulse = (t: number) => {
    for (const fm of _pulseMats) fm.mat.emissiveIntensity = fm.base + Math.sin(t * 2.2) * 0.18
  }

  return { group, flashTile }
}

// ── Unit meshes ────────────────────────────────────────────────────────────────

export function makePlayerMesh(): THREE.Group {
  const g = new THREE.Group()
  const body = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.32, 0.7, 6, 14),
    new THREE.MeshStandardMaterial({
      color: 0x0a1430, emissive: 0x3b82f6, emissiveIntensity: 0.9,
      roughness: 0.35, metalness: 0.4,
    }),
  )
  body.position.y = 0.75
  body.castShadow = true
  g.add(body)
  // visor ring
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.34, 0.05, 8, 20),
    new THREE.MeshStandardMaterial({ color: 0x88ccff, emissive: 0x66bbff, emissiveIntensity: 1.2 }),
  )
  ring.rotation.x = Math.PI / 2
  ring.position.y = 1.05
  g.add(ring)
  return g
}

export function makeEnemyMesh(): THREE.Group {
  const g = new THREE.Group()
  const body = new THREE.Mesh(
    new THREE.ConeGeometry(0.42, 1.2, 5),
    new THREE.MeshStandardMaterial({
      color: 0x2a0808, emissive: 0xff3322, emissiveIntensity: 0.85,
      roughness: 0.5, metalness: 0.3,
    }),
  )
  body.position.y = 0.62
  body.castShadow = true
  g.add(body)
  const eye = new THREE.Mesh(
    new THREE.SphereGeometry(0.1, 10, 10),
    new THREE.MeshStandardMaterial({ color: 0xffee88, emissive: 0xffcc33, emissiveIntensity: 1.6 }),
  )
  eye.position.set(0, 0.95, 0.3)
  g.add(eye)
  return g
}
