// Static AABB collision world with circle-vs-box SLIDE resolution — the simplest
// robust "the world stops the mover" primitive for a top-down / third-person
// game. Axis-aligned boxes (in the XZ plane) cover boxy buildings, obstacles,
// and grid wall-cells; a circle is the moving body (a character footprint).
//
//   const world = createCollisionWorld()
//   world.addBox(cx, cz, hx, hz)                       // center + half-extents
//   const next = world.resolve(from.x, from.z, to.x, to.z, radius)
//   mover.position.set(next.x, mover.position.y, next.z)
//
// resolve() applies the full desired move, then for every box the circle
// penetrates it pushes the circle out along the axis of MINIMUM penetration.
// Pushing out along the min axis is what yields SLIDING: moving parallel to a
// wall only penetrates on one axis, so the parallel component survives and the
// body glides along the face instead of hard-stopping. A few iterations resolve
// corners and adjacent boxes cleanly.
//
// Deliberately dependency-free (no three) so it drops into any project: it only
// ever reads plain {x, z} numbers. A grid helper (collisionWorldFromGrid) builds
// a wall box per blocked cell for tile/dungeon worlds.
//
// Robustness contract (the reason a collision bug is a game-breaker): resolve()
// never returns NaN, never teleports the body across the map, and never leaves
// the body inside a box. If a target is so boxed-in it cannot be resolved, the
// from-position (assumed valid — it was last frame's resolved spot) is returned
// rather than a wedged/teleported one. SLIDE, never hard-stop.

export interface AABB {
  cx: number   // center X
  cz: number   // center Z
  hx: number   // half-extent X
  hz: number   // half-extent Z
}

export interface CollisionWorld {
  /** Register a static box (center + half-extents, XZ plane). */
  addBox(cx: number, cz: number, hx: number, hz: number): void
  /** Drop every box (e.g. to rebuild a level's colliders). */
  clear(): void
  /**
   * Move a circle of `radius` from (fromX,fromZ) toward (toX,toZ) and return the
   * SLID target position: the desired move, pushed out of every penetrated box
   * along its minimum-penetration axis so the body glides along faces. Never
   * NaN, never teleports, never ends inside a box.
   */
  resolve(fromX: number, fromZ: number, toX: number, toZ: number, radius: number): { x: number; z: number }
  /** True if a circle at (x,z) with `radius` overlaps any box (spawn-safety). */
  overlaps(x: number, z: number, radius: number): boolean
  /** How many boxes are registered (debug / test). */
  readonly count: number
}

// Push-out iterations — 2-3 is enough to settle corners where two boxes meet;
// more just costs time. Kept small and constant (no while-until-clear loop) so a
// pathological pile-up can never spin.
const RESOLVE_ITERATIONS = 3

export function createCollisionWorld(): CollisionWorld {
  const boxes: AABB[] = []

  function addBox(cx: number, cz: number, hx: number, hz: number): void {
    // Ignore degenerate/NaN boxes rather than poisoning resolve() with them.
    if (!Number.isFinite(cx) || !Number.isFinite(cz) || !(hx > 0) || !(hz > 0)) return
    boxes.push({ cx, cz, hx, hz })
  }

  function clear(): void {
    boxes.length = 0
  }

  function overlaps(x: number, z: number, radius: number): boolean {
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i]
      if (Math.abs(x - b.cx) < b.hx + radius && Math.abs(z - b.cz) < b.hz + radius) return true
    }
    return false
  }

  function resolve(fromX: number, fromZ: number, toX: number, toZ: number, radius: number): { x: number; z: number } {
    let px = toX
    let pz = toZ

    // Push the circle (treated via Minkowski-expanded boxes: each box grown by
    // `radius` on every side, circle -> point) out of every box it sits inside,
    // along the smaller of its X/Z penetration each time. Repeat so a corner
    // (penetrating two boxes) settles.
    for (let iter = 0; iter < RESOLVE_ITERATIONS; iter++) {
      let moved = false
      for (let i = 0; i < boxes.length; i++) {
        const b = boxes[i]
        const dx = px - b.cx
        const dz = pz - b.cz
        const ox = b.hx + radius - Math.abs(dx)   // X penetration depth (>0 = overlapping on X)
        const oz = b.hz + radius - Math.abs(dz)   // Z penetration depth
        if (ox > 0 && oz > 0) {
          // Inside: eject along the shallower axis (the min-translation) so
          // movement parallel to the deeper axis is preserved -> slide.
          if (ox < oz) {
            px += dx >= 0 ? ox : -ox
          } else {
            pz += dz >= 0 ? oz : -oz
          }
          moved = true
        }
      }
      if (!moved) break   // fully clear — nothing left to resolve
    }

    // Safety net. If resolution produced garbage or couldn't get the body clear
    // (a truly boxed-in target), fall back to the from-position — which was a
    // valid, box-free spot last frame — rather than teleporting or wedging.
    if (!Number.isFinite(px) || !Number.isFinite(pz) || overlaps(px, pz, radius)) {
      return { x: fromX, z: fromZ }
    }
    return { x: px, z: pz }
  }

  return {
    addBox, clear, resolve, overlaps,
    get count() { return boxes.length },
  }
}

/**
 * Convenience: build a CollisionWorld with one wall box per BLOCKED grid cell —
 * the standard way to make tile/dungeon walls solid. Pass a grid exposing
 * cols/rows/cellSize plus getBlocked(col,row) and cellToWorld(col,row)->{x,z}
 * (engine/grid.ts's Grid satisfies this directly). Each blocked cell becomes a
 * cellSize/2 half-extent box at the cell's world center. Rebuild per level.
 */
export function collisionWorldFromGrid(grid: {
  cols: number
  rows: number
  cellSize: number
  getBlocked(col: number, row: number): boolean
  cellToWorld(col: number, row: number): { x: number; z: number }
}): CollisionWorld {
  const world = createCollisionWorld()
  const half = grid.cellSize / 2
  for (let col = 0; col < grid.cols; col++) {
    for (let row = 0; row < grid.rows; row++) {
      if (!grid.getBlocked(col, row)) continue
      const p = grid.cellToWorld(col, row)
      world.addBox(p.x, p.z, half, half)
    }
  }
  return world
}
