// Waypoint follower — moves a virtual position along a sequence of world-space
// points at a fixed speed. Works for patrol routes, racing lines, RTS unit paths,
// cutscene dolly moves — any situation where an object follows a pre-defined path.
//
//   const patrol = createWaypointFollower([
//     { x: -3, y: 0, z: -3 },
//     { x:  3, y: 0, z: -3 },
//     { x:  3, y: 0, z:  3 },
//     { x: -3, y: 0, z:  3 },
//   ], { speed: 4, loop: true })
//
//   patrol.on('reach', i => console.log('reached waypoint', i))
//
//   loop.onFrame((_, dt) => {
//     patrol.update(dt)
//     guardMesh.position.copy(patrol.position)
//   })

import * as THREE from 'three';

export interface WaypointOpts {
  speed?:    number   // world units / sec; default 5
  loop?:     boolean  // wrap back to waypoint 0 after the last; default false
  pingPong?: boolean  // reverse direction at each end; default false
}

export interface WaypointFollower {
  /** Advance position along the path. Returns false when complete (non-loop path). */
  update(dt: number): boolean
  setSpeed(s: number): void
  /** Teleport to waypoint `index` and continue from there. */
  goto(index: number): void
  add(point: THREE.Vector3Like, at?: number): void
  remove(index: number): void
  pause(): void
  resume(): void
  /** Flip travel direction (ping-pong at call site). */
  reverse(): void
  on(event: 'reach' | 'complete', fn: (index: number) => void): () => void

  readonly position: THREE.Vector3   // current interpolated world position
  readonly index:    number          // index of the waypoint we're heading toward
  readonly progress: number          // 0–1 fraction along the current segment
  readonly paused:   boolean
  readonly done:     boolean
  readonly points:   readonly THREE.Vector3[]
}

// ── Implementation ─────────────────────────────────────────────────────────

export function createWaypointFollower(
  points: THREE.Vector3Like[],
  opts:   WaypointOpts = {},
): WaypointFollower {
  const pts: THREE.Vector3[] = points.map(p => new THREE.Vector3(p.x, p.y, p.z))

  let speed    = opts.speed    ?? 5
  let loop     = opts.loop     ?? false
  let pingPong = opts.pingPong ?? false

  let cur  = 0    // "from" waypoint index
  let next = 1    // "to" waypoint index (the target we're heading toward)
  let prog = 0    // 0–1 progress from pts[cur] to pts[next]
  let dir  = 1    // +1 forward, -1 reverse (ping-pong)

  let _paused = false
  let _done   = false

  const pos = pts.length > 0 ? pts[0].clone() : new THREE.Vector3()
  const handlers = new Map<string, Set<(i: number) => void>>()

  function fire(event: string, i: number) {
    handlers.get(event)?.forEach(fn => { try { fn(i) } catch(e) { console.error('[Waypoint]', e) } })
  }

  function _goto(index: number) {
    cur  = Math.max(0, Math.min(pts.length - 1, index))
    next = Math.min(pts.length - 1, cur + 1)
    prog = 0; _done = false
    pos.copy(pts[cur])
  }

  function advanceSegment() {
    fire('reach', next)
    cur = next
    const candidate = next + dir

    if (candidate < 0 || candidate >= pts.length) {
      if (loop) {
        // Wrap: jump back to the beginning (or end, for reverse loop)
        cur  = dir > 0 ? 0 : pts.length - 1
        next = dir > 0 ? 1 : pts.length - 2
      } else if (pingPong) {
        dir  = -dir
        next = cur + dir
      } else {
        pos.copy(pts[cur])
        prog = 0; _done = true
        fire('complete', cur)
      }
    } else {
      next = candidate
    }
  }

  return {
    update(dt) {
      if (_paused || _done || pts.length < 2) return !_done

      const from = pts[cur]
      const to   = pts[next]
      const segLen = from.distanceTo(to)

      if (segLen < 1e-5) { advanceSegment(); return !_done }

      prog += (speed * dt) / segLen

      while (prog >= 1 && !_done) {
        prog -= 1
        advanceSegment()
      }

      if (!_done) pos.lerpVectors(pts[cur], pts[next], prog)
      return !_done
    },

    setSpeed(s) { speed = s },

    goto(index) {
      cur  = Math.max(0, Math.min(pts.length - 1, index))
      next = Math.min(pts.length - 1, cur + 1)
      prog = 0; _done = false
      pos.copy(pts[cur])
    },

    add(p, at) {
      const v = new THREE.Vector3(p.x, p.y, p.z)
      if (at != null) pts.splice(at, 0, v); else pts.push(v)
    },

    remove(index) {
      pts.splice(index, 1)
      if (cur  >= pts.length) cur  = Math.max(0, pts.length - 1)
      if (next >= pts.length) next = Math.max(0, pts.length - 1)
    },

    pause()   { _paused = true },
    resume()  { _paused = false; if (_done && !loop) { _done = false; follower.goto(0) } },
    reverse() { dir = -dir; [cur, next] = [next, cur]; prog = 1 - prog },

    on(event, fn) {
      if (!handlers.has(event)) handlers.set(event, new Set())
      handlers.get(event)!.add(fn)
      return () => handlers.get(event)?.delete(fn)
    },

    get position() { return pos },
    get index()    { return next },
    get progress() { return prog },
    get paused()   { return _paused },
    get done()     { return _done },
    get points()   { return pts as readonly THREE.Vector3[] },
  }
}
