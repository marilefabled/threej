// Square-cell grid for strategy/tactics games — coordinate conversion, spatial
// queries, A* pathfinding, line of sight, highlight overlays, and plane picking.
// Zero dependencies beyond Three.js.
//
//   const grid = createGrid(scene, { cols: 12, rows: 12, cellSize: 1 })
//   // grid is centered at world origin; lines already added to scene
//
//   // Coordinate helpers
//   const cell = grid.worldToCell(hit.x, hit.z)   // PointerEvent → Cell
//   const pos  = grid.cellToWorld(3, 7)            // Cell → THREE.Vector3 center
//
//   // Spatial queries
//   const moves  = grid.inRange(col, row, 4)             // diamond (manhattan)
//   const los    = grid.lineOfSight({col:0,row:0}, {col:5,row:3})
//   const path   = grid.findPath({col:0,row:0}, {col:8,row:8})  // A*
//
//   // Highlights — each call returns a cleanup fn; call it to remove
//   const offMove   = grid.highlight(moves, 0x3366ff, 0.3)
//   const offSelect = grid.highlight([cell], 0xffcc00, 0.7)
//   offMove()   // clear movement highlight
//
//   // Plane picking (converts a pointer event → Cell)
//   canvas.addEventListener('pointerup', e => {
//     const c = grid.pick(e, camera, renderer)
//     if (c) console.log(c.col, c.row)
//   })
//
//   // Block cells and path around them
//   grid.setBlocked(4, 4, true)
//   grid.setData(4, 4, { terrain: 'wall' })

import * as THREE from 'three'

// ── Types ──────────────────────────────────────────────────────────────────

export type Cell = { col: number; row: number }
export type DistanceMode = 'manhattan' | 'chebyshev' | 'euclidean'

export interface GridOpts {
  cols:          number
  rows:          number
  cellSize?:     number         // world units per cell side; default 1
  /** Bottom-left corner in world XZ. Default: centers the entire grid at world origin. */
  origin?:       THREE.Vector3
  y?:            number         // world Y of the grid plane; default 0.01
  lineColor?:    number         // default 0x3a4a6a
  lineOpacity?:  number         // default 0.45
}

export interface Grid {
  // ── Coordinate conversion ──────────────────────────────────────────────
  /** World XZ → Cell. Returns null if the point is outside the grid. */
  worldToCell(x: number, z: number): Cell | null
  /** Cell → world-space center of that cell (at grid Y). */
  cellToWorld(col: number, row: number): THREE.Vector3

  // ── Cell state ─────────────────────────────────────────────────────────
  inBounds(col: number, row: number): boolean
  setBlocked(col: number, row: number, blocked: boolean): void
  getBlocked(col: number, row: number): boolean
  /** Attach arbitrary game data to a cell (unit ref, terrain type, etc.). */
  setData(col: number, row: number, data: unknown): void
  getData(col: number, row: number): unknown

  // ── Spatial queries ────────────────────────────────────────────────────
  /** Orthogonal (and optionally diagonal) neighbours within bounds. */
  neighbors(col: number, row: number, diagonal?: boolean): Cell[]
  /** All cells within `range` steps (geometric — ignores blocked state). */
  inRange(col: number, row: number, range: number, mode?: DistanceMode): Cell[]
  distance(a: Cell, b: Cell, mode?: DistanceMode): number
  /** Bresenham line-of-sight; returns false if any cell along the ray is blocked. */
  lineOfSight(a: Cell, b: Cell): boolean

  // ── Pathfinding ────────────────────────────────────────────────────────
  /** A* shortest path from `from` to `to`. Returns null if unreachable. */
  findPath(from: Cell, to: Cell, opts?: { diagonal?: boolean }): Cell[] | null
  /**
   * Dijkstra flow field — pre-computes the cheapest next cell toward `target`
   * for every reachable cell. Cost uses cell weights and blocked state.
   * Returns a Map keyed by `"col:row"` — look up `map.get(`${col}:${row}`)`.
   */
  flowField(targetCol: number, targetRow: number, opts?: { diagonal?: boolean }): Map<string, Cell>
  /** Per-cell movement cost multiplier for pathfinding (1.0 = normal, 2.0 = slow). */
  setWeight(col: number, row: number, weight: number): void
  getWeight(col: number, row: number): number

  // ── Visual ─────────────────────────────────────────────────────────────
  /**
   * Highlight a set of cells with a colour overlay.
   * Returns a cleanup function — call it to remove this highlight layer.
   * Multiple calls stack independently.
   */
  highlight(cells: Cell[], color?: number, alpha?: number): () => void
  /** Remove all active highlight layers. */
  clearHighlights(): void

  // ── Picking ────────────────────────────────────────────────────────────
  /** Convert a PointerEvent to a Cell by intersecting the grid plane. */
  pick(event: PointerEvent, camera: THREE.Camera, renderer: THREE.WebGLRenderer): Cell | null
  /** Same as `pick` but from NDC coordinates — use for crosshair / controller reticle. */
  pickNDC(nx: number, ny: number, camera: THREE.Camera): Cell | null

  // ── Properties ─────────────────────────────────────────────────────────
  readonly cols:     number
  readonly rows:     number
  readonly cellSize: number
  readonly origin:   THREE.Vector3
  readonly mesh:     THREE.LineSegments
  /** Show/hide the grid line overlay. */
  visible: boolean
  dispose(): void
}

// ── Binary min-heap (A* open set) ─────────────────────────────────────────

class _Heap<T> {
  private h: T[] = []
  constructor(private score: (t: T) => number) {}

  push(v: T): void {
    this.h.push(v)
    this._up(this.h.length - 1)
  }

  pop(): T | undefined {
    const top = this.h[0]
    const last = this.h.pop()!
    if (this.h.length) { this.h[0] = last; this._dn(0) }
    return top
  }

  get size() { return this.h.length }

  private _up(i: number) {
    const { h, score } = this
    while (i > 0) {
      const p = (i - 1) >> 1
      if (score(h[p]) <= score(h[i])) break
      ;[h[p], h[i]] = [h[i], h[p]]; i = p
    }
  }

  private _dn(i: number) {
    const { h, score } = this; const n = h.length
    for (;;) {
      let m = i
      const l = 2 * i + 1, r = 2 * i + 2
      if (l < n && score(h[l]) < score(h[m])) m = l
      if (r < n && score(h[r]) < score(h[m])) m = r
      if (m === i) break
      ;[h[m], h[i]] = [h[i], h[m]]; i = m
    }
  }
}

// ── Factory ────────────────────────────────────────────────────────────────

export function createGrid(scene: THREE.Scene, opts: GridOpts): Grid {
  const { cols, rows } = opts
  const cellSize = opts.cellSize ?? 1
  const y        = opts.y        ?? 0.01
  const origin   = opts.origin?.clone() ?? new THREE.Vector3(
    -(cols * cellSize) / 2,
    0,
    -(rows * cellSize) / 2,
  )

  // ── Cell state ──────────────────────────────────────────────────────────

  const _blocked  = new Uint8Array(cols * rows)
  const _weights  = new Float32Array(cols * rows).fill(1)
  const _data     = new Map<number, unknown>()
  const _idx      = (col: number, row: number) => row * cols + col

  // ── Grid line mesh ──────────────────────────────────────────────────────

  const lineCount = (cols + 1) + (rows + 1)
  const pos = new Float32Array(lineCount * 2 * 3)
  let p = 0
  const ly = y + 0.002   // just above the highlight quads (y + 0.001)

  for (let c = 0; c <= cols; c++) {
    const x = origin.x + c * cellSize
    pos[p++] = x; pos[p++] = ly; pos[p++] = origin.z
    pos[p++] = x; pos[p++] = ly; pos[p++] = origin.z + rows * cellSize
  }
  for (let r = 0; r <= rows; r++) {
    const z = origin.z + r * cellSize
    pos[p++] = origin.x; pos[p++] = ly; pos[p++] = z
    pos[p++] = origin.x + cols * cellSize; pos[p++] = ly; pos[p++] = z
  }

  const lineGeo = new THREE.BufferGeometry()
  lineGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  const lineMat = new THREE.LineBasicMaterial({
    color: opts.lineColor ?? 0x3a4a6a,
    transparent: true, opacity: opts.lineOpacity ?? 0.45,
  })
  const mesh = new THREE.LineSegments(lineGeo, lineMat)
  scene.add(mesh)

  // ── Highlights ──────────────────────────────────────────────────────────

  const _hls = new Set<THREE.Mesh>()

  // ── Raycasting (pick) ───────────────────────────────────────────────────

  const _ray   = new THREE.Raycaster()
  const _plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -y)
  const _pt    = new THREE.Vector3()
  const _ndc   = new THREE.Vector2()

  // ── Coordinate helpers ──────────────────────────────────────────────────

  function inBounds(col: number, row: number): boolean {
    return col >= 0 && col < cols && row >= 0 && row < rows
  }

  function worldToCell(x: number, z: number): Cell | null {
    const col = Math.floor((x - origin.x) / cellSize)
    const row = Math.floor((z - origin.z) / cellSize)
    return inBounds(col, row) ? { col, row } : null
  }

  function cellToWorld(col: number, row: number): THREE.Vector3 {
    return new THREE.Vector3(
      origin.x + (col + 0.5) * cellSize,
      y,
      origin.z + (row + 0.5) * cellSize,
    )
  }

  // ── Spatial queries ─────────────────────────────────────────────────────

  function distance(a: Cell, b: Cell, mode: DistanceMode = 'manhattan'): number {
    const dx = Math.abs(a.col - b.col), dz = Math.abs(a.row - b.row)
    if (mode === 'chebyshev') return Math.max(dx, dz)
    if (mode === 'euclidean') return Math.sqrt(dx * dx + dz * dz)
    return dx + dz   // manhattan
  }

  function neighbors(col: number, row: number, diagonal = false): Cell[] {
    const dirs: [number, number][] = [[0, -1], [1, 0], [0, 1], [-1, 0]]
    if (diagonal) dirs.push([1, -1], [1, 1], [-1, 1], [-1, -1])
    const out: Cell[] = []
    for (const [dc, dr] of dirs) {
      const c = col + dc, r = row + dr
      if (inBounds(c, r)) out.push({ col: c, row: r })
    }
    return out
  }

  function inRange(col: number, row: number, range: number, mode: DistanceMode = 'manhattan'): Cell[] {
    const out: Cell[] = []
    const bound = Math.ceil(range)
    for (let dc = -bound; dc <= bound; dc++) {
      for (let dr = -bound; dr <= bound; dr++) {
        if (dc === 0 && dr === 0) continue
        const c = col + dc, r = row + dr
        if (inBounds(c, r) && distance({ col, row }, { col: c, row: r }, mode) <= range)
          out.push({ col: c, row: r })
      }
    }
    return out
  }

  function lineOfSight(a: Cell, b: Cell): boolean {
    let { col: x0, row: y0 } = a
    const { col: x1, row: y1 } = b
    const dx = Math.abs(x1 - x0), dz = Math.abs(y1 - y0)
    const sx = x0 < x1 ? 1 : -1, sz = y0 < y1 ? 1 : -1
    let err = dx - dz
    for (;;) {
      if (_blocked[_idx(x0, y0)]) return false
      if (x0 === x1 && y0 === y1) return true
      const e2 = 2 * err
      if (e2 > -dz) { err -= dz; x0 += sx }
      if (e2 < dx)  { err += dx; y0 += sz }
    }
  }

  // ── A* pathfinding ──────────────────────────────────────────────────────

  function findPath(from: Cell, to: Cell, { diagonal = false } = {}): Cell[] | null {
    if (!inBounds(from.col, from.row) || !inBounds(to.col, to.row)) return null
    if (_blocked[_idx(from.col, from.row)] || _blocked[_idx(to.col, to.row)]) return null

    const key = (c: Cell) => c.row * cols + c.col
    const h   = (c: Cell) => diagonal
      ? Math.max(Math.abs(c.col - to.col), Math.abs(c.row - to.row))
      : Math.abs(c.col - to.col) + Math.abs(c.row - to.row)

    const gCost  = new Map<number, number>()
    const parent = new Map<number, number>()
    const closed = new Set<number>()
    const open   = new _Heap<Cell>(c => (gCost.get(key(c)) ?? Infinity) + h(c))

    gCost.set(key(from), 0)
    open.push(from)

    while (open.size > 0) {
      const cur = open.pop()!
      const ck  = key(cur)
      if (closed.has(ck)) continue
      closed.add(ck)

      if (cur.col === to.col && cur.row === to.row) {
        const path: Cell[] = []
        for (let k: number | undefined = ck; k !== undefined; k = parent.get(k))
          path.unshift({ col: k % cols, row: Math.floor(k / cols) })
        return path
      }

      const cg = gCost.get(ck)!
      for (const nb of neighbors(cur.col, cur.row, diagonal)) {
        const nk = key(nb)
        if (closed.has(nk) || _blocked[nk]) continue
        const stepCost = ((diagonal && nb.col !== cur.col && nb.row !== cur.row) ? 1.414 : 1)
                       * (_weights[nk] ?? 1)
        const ng = cg + stepCost
        if (ng < (gCost.get(nk) ?? Infinity)) {
          gCost.set(nk, ng)
          parent.set(nk, ck)
          open.push(nb)
        }
      }
    }
    return null
  }

  // ── Flow field (Dijkstra) ───────────────────────────────────────────────

  function flowField(targetCol: number, targetRow: number, { diagonal = false } = {}): Map<string, Cell> {
    const result = new Map<string, Cell>()
    if (!inBounds(targetCol, targetRow)) return result

    const key  = (c: Cell) => c.row * cols + c.col
    const dist = new Map<number, number>()
    const open = new _Heap<Cell>(c => dist.get(key(c)) ?? Infinity)

    const tk = key({ col: targetCol, row: targetRow })
    dist.set(tk, 0)
    open.push({ col: targetCol, row: targetRow })

    while (open.size > 0) {
      const cur = open.pop()!
      const ck  = key(cur)
      const cg  = dist.get(ck)!

      for (const nb of neighbors(cur.col, cur.row, diagonal)) {
        const nk = key(nb)
        if (_blocked[nk]) continue
        const stepCost = ((diagonal && nb.col !== cur.col && nb.row !== cur.row) ? 1.414 : 1)
                       * (_weights[nk] ?? 1)
        const ng = cg + stepCost
        if (ng < (dist.get(nk) ?? Infinity)) {
          dist.set(nk, ng)
          open.push(nb)
          // From nb, the cheapest next step is cur (lower cost = closer to target)
          result.set(`${nb.col}:${nb.row}`, cur)
        }
      }
    }

    return result
  }

  // ── Highlights ──────────────────────────────────────────────────────────

  function highlight(cells: Cell[], color = 0x4488ff, alpha = 0.35): () => void {
    if (!cells.length) return () => {}
    const hs  = cellSize * 0.46    // slight inset so grid lines show through
    const gy  = y + 0.001
    const buf = new Float32Array(cells.length * 18)

    cells.forEach(({ col, row }, i) => {
      const cx = origin.x + (col + 0.5) * cellSize
      const cz = origin.z + (row + 0.5) * cellSize
      // Two triangles (CCW) — no normals needed for MeshBasicMaterial
      buf.set([
        cx-hs, gy, cz-hs,  cx+hs, gy, cz-hs,  cx+hs, gy, cz+hs,
        cx-hs, gy, cz-hs,  cx+hs, gy, cz+hs,  cx-hs, gy, cz+hs,
      ], i * 18)
    })

    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(buf, 3))
    const mat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: alpha,
      depthWrite: false, side: THREE.DoubleSide,
    })
    const m = new THREE.Mesh(geo, mat)
    m.renderOrder = 1
    scene.add(m)
    _hls.add(m)

    return () => {
      scene.remove(m)
      geo.dispose()
      mat.dispose()
      _hls.delete(m)
    }
  }

  function clearHighlights(): void {
    for (const m of _hls) {
      scene.remove(m)
      ;(m.geometry as THREE.BufferGeometry).dispose()
      ;(m.material as THREE.MeshBasicMaterial).dispose()
    }
    _hls.clear()
  }

  // ── Picking ─────────────────────────────────────────────────────────────

  function pick(event: PointerEvent, camera: THREE.Camera, renderer: THREE.WebGLRenderer): Cell | null {
    const rect = renderer.domElement.getBoundingClientRect()
    return pickNDC(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
      camera,
    )
  }

  function pickNDC(nx: number, ny: number, camera: THREE.Camera): Cell | null {
    _ndc.set(nx, ny)
    _ray.setFromCamera(_ndc, camera)
    return _ray.ray.intersectPlane(_plane, _pt) ? worldToCell(_pt.x, _pt.z) : null
  }

  // ── Dispose ─────────────────────────────────────────────────────────────

  function dispose(): void {
    scene.remove(mesh)
    lineGeo.dispose()
    lineMat.dispose()
    clearHighlights()
  }

  // ── Public API ───────────────────────────────────────────────────────────

  return {
    worldToCell, cellToWorld, inBounds,
    setBlocked:  (col, row, v) => { if (inBounds(col, row)) _blocked[_idx(col, row)] = v ? 1 : 0 },
    getBlocked:  (col, row)    => inBounds(col, row) ? !!_blocked[_idx(col, row)] : false,
    setData:     (col, row, d) => { if (inBounds(col, row)) _data.set(_idx(col, row), d) },
    getData:     (col, row)    => inBounds(col, row) ? _data.get(_idx(col, row)) : undefined,
    setWeight:   (col, row, w) => { if (inBounds(col, row)) _weights[_idx(col, row)] = Math.max(0.001, w) },
    getWeight:   (col, row)    => inBounds(col, row) ? _weights[_idx(col, row)] : 1,
    neighbors, inRange, distance, lineOfSight, findPath, flowField,
    highlight, clearHighlights, pick, pickNDC,
    cols, rows, cellSize, origin, mesh,
    get visible()  { return mesh.visible },
    set visible(v) { mesh.visible = v },
    dispose,
  }
}
