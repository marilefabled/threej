// Per-frame BODY separation — the "two characters can't stand in the same spot"
// primitive. Static walls are the collision world's job (engine/collision.ts);
// THIS is the complementary body-vs-body push: given a small set of moving
// circles (character footprints in the XZ plane), gently shove every overlapping
// pair apart so a crowd JOSTLES for position and surrounds a target instead of
// stacking on one point. It does NOT know about walls — the caller re-resolves
// each nudged body against its static world afterward (order: move → separate →
// wall-resolve). Deliberately tiny and O(n²): built for the handful of bodies in
// a melee (~10), where a spatial hash would cost more than it saves.
//
//   separateBodies([
//     { position: player.position, radius: 0.4, weight: Infinity },  // never shoved
//     { position: mobA.position,   radius: 0.4 },                    // weight 1
//     { position: mobB.position,   radius: 0.4 },
//   ])
//   // then: for each body, pos = world.resolve(fromX, fromZ, pos.x, pos.z, radius)
//
// SOFT + STABLE is the whole point. Each overlap is resolved only a FRACTION per
// pass (a couple of damped iterations), so bodies settle into a ring over a few
// frames instead of vibrating or getting flung — and the push never fights a
// standoff-ring steering behaviour into an oscillation. Split of the push is by
// INVERSE weight: a high/Infinity-weight body (a player you never want shoved by
// a mob) holds its ground and the lighter body yields fully; equal weights split
// 50/50. Robust: never NaN, y is untouched, and two exactly-coincident centres
// get a deterministic tiny nudge apart (so a fresh spawn-on-spawn can't divide
// by zero or stay welded).

import type * as THREE from 'three'

export interface Body {
  /** The body's world position — mutated in place (XZ only; y untouched). */
  position: THREE.Vector3
  /** Footprint radius. A pair overlaps when centres are closer than r1 + r2. */
  radius: number
  /** Higher = yields less to a push (Infinity/large = immovable). Default 1. */
  weight?: number
}

// How much of each overlap to resolve PER iteration. < 1 keeps it soft: the
// residual is cleaned up over the next few frames, so bodies ease apart rather
// than snapping (snapping is what reads as jitter / a flung body).
const SOFTNESS = 0.5

/**
 * Push apart every overlapping XZ pair so no two bodies interpenetrate. Mutates
 * `position` in place. `iterations` damped passes (default 2) settle clusters/
 * corners without a hard snap. Static-world colliders are NOT handled — the
 * caller must re-resolve each moved body against its walls afterward.
 */
export function separateBodies(bodies: readonly Body[], iterations = 2): void {
  const n = bodies.length
  if (n < 2) return
  for (let iter = 0; iter < iterations; iter++) {
    for (let i = 0; i < n; i++) {
      const a = bodies[i]
      const ai = 1 / (a.weight ?? 1)   // inverse weight: Infinity → 0 (immovable)
      for (let j = i + 1; j < n; j++) {
        const b = bodies[j]
        const minDist = a.radius + b.radius
        let dx = b.position.x - a.position.x
        let dz = b.position.z - a.position.z
        const distSq = dx * dx + dz * dz
        if (distSq >= minDist * minDist) continue   // not overlapping — nothing to do
        let dist = Math.sqrt(distSq)
        if (dist > 1e-6) {
          dx /= dist
          dz /= dist
        } else {
          // Coincident centres: pick a deterministic per-pair direction so the
          // two never stay welded (and we never divide by ~0). Treat as fully
          // penetrated so the nudge is the full min-distance.
          const ang = (i * 12.9898 + j * 78.233)
          dx = Math.cos(ang)
          dz = Math.sin(ang)
          dist = 0
        }
        const bi = 1 / (b.weight ?? 1)
        const sum = ai + bi
        if (!(sum > 0)) continue   // both immovable (Infinity weight) — leave them
        const push = (minDist - dist) * SOFTNESS
        const moveA = push * (ai / sum)
        const moveB = push * (bi / sum)
        a.position.x -= dx * moveA
        a.position.z -= dz * moveA
        b.position.x += dx * moveB
        b.position.z += dz * moveB
      }
    }
  }
}
