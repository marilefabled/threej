// Autonomous steering behaviors (Craig Reynolds model).
// The agent owns its velocity; the caller owns the mesh and integrates position.
//
//   const agent = createSteeringAgent({ maxSpeed: 4, maxForce: 8 })
//   agent.position.copy(mesh.position)
//   loop.onFrame((_, dt) => {
//     agent.wander()
//     agent.separate(otherAgents)
//     if (agent.update(dt)) mesh.position.copy(agent.position)
//   })

import * as THREE from 'three';

export interface WanderOpts {
  /** Radius of the wander circle. Default 1.5. */
  radius?:     number
  /** Distance ahead of the agent that the circle is projected. Default 2.5. */
  distance?:   number
  /** Max angle change per frame (radians). Default 0.4. */
  jitter?:     number
}

export interface SteeringOpts {
  maxSpeed?: number       // units/s; default 4
  maxForce?: number       // units/s²; default 10
  /** Lock to XZ plane (ignore Y in steering). Default true. */
  flatPlane?: boolean
}

export interface FlockOpts {
  /** Neighbourhood radius for cohesion, alignment, and separation. Default 3. */
  radius?: number
  weights?: {
    separate?: number  // default 1.5
    cohesion?: number  // default 1.0
    align?:    number  // default 1.0
    wander?:   number  // default 0.5
  }
}

export interface SteeringAgent {
  // ── State (caller may read; position is writable for teleport) ──────────
  position:  THREE.Vector3
  velocity:  THREE.Vector3
  maxSpeed:  number
  maxForce:  number

  // ── Behaviors — call any combination per frame before update() ──────────
  seek(target: THREE.Vector3Like): void
  flee(target: THREE.Vector3Like, safeRadius?: number): void
  /** Like seek but decelerates within slowRadius. Default slowRadius = maxSpeed. */
  arrive(target: THREE.Vector3Like, slowRadius?: number): void
  wander(opts?: WanderOpts): void
  /** Intercepts a moving target by predicting its future position. */
  pursue(target: { position: THREE.Vector3Like; velocity: THREE.Vector3Like }): void
  evade(threat: { position: THREE.Vector3Like; velocity: THREE.Vector3Like }): void
  /** Repulsion from a group — keeps spacing between agents. */
  separate(neighbours: ReadonlyArray<{ position: THREE.Vector3Like }>, radius?: number): void
  /** Pull toward the average position of nearby agents. */
  cohesion(neighbours: ReadonlyArray<{ position: THREE.Vector3Like }>, radius?: number): void
  /** Steer to match the average velocity of nearby agents. */
  alignment(neighbours: ReadonlyArray<{ position: THREE.Vector3Like; velocity: THREE.Vector3Like }>, radius?: number): void
  /**
   * Convenience: wander + separate + cohesion + alignment in one call,
   * each weighted so they don't cancel each other out.
   */
  flock(neighbours: ReadonlyArray<{ position: THREE.Vector3Like; velocity: THREE.Vector3Like }>, opts?: FlockOpts): void

  /**
   * Integrate accumulated steering forces and advance position.
   * Returns true if the agent actually moved.
   * Call ONCE per frame, AFTER all behavior calls.
   */
  update(dt: number): boolean
  /** Zero velocity and accumulated force (keep position). */
  reset(): void
}

// ── Helpers ────────────────────────────────────────────────────────────────

const _tmp     = new THREE.Vector3()
const _tmp2    = new THREE.Vector3()
const _flockAcc = new THREE.Vector3()  // reusable accumulator for flock()

function clampLen(v: THREE.Vector3, max: number): THREE.Vector3 {
  const len = v.length()
  if (len > max) v.multiplyScalar(max / len)
  return v
}

// ── Implementation ─────────────────────────────────────────────────────────

export function createSteeringAgent(opts: SteeringOpts = {}): SteeringAgent {
  const flat = opts.flatPlane ?? true

  const position  = new THREE.Vector3()
  const velocity  = new THREE.Vector3()
  const _force    = new THREE.Vector3()
  let _wanderAngle = 0

  let maxSpeed = opts.maxSpeed ?? 4
  let maxForce = opts.maxForce ?? 10

  function _steer(desired: THREE.Vector3): THREE.Vector3 {
    if (flat) desired.y = 0
    clampLen(desired, maxSpeed)
    desired.sub(velocity)
    clampLen(desired, maxForce)
    return desired
  }

  const agent: SteeringAgent = {
    get position() { return position },
    get velocity()  { return velocity },
    get maxSpeed()  { return maxSpeed },
    set maxSpeed(v) { maxSpeed = v },
    get maxForce()  { return maxForce },
    set maxForce(v) { maxForce = v },

    seek(target) {
      _tmp.copy(target as THREE.Vector3).sub(position)
      _force.add(_steer(_tmp))
    },

    flee(target, safeRadius = 0) {
      _tmp.copy(position).sub(target as THREE.Vector3)
      if (safeRadius > 0 && _tmp.length() > safeRadius) return
      _force.add(_steer(_tmp))
    },

    arrive(target, slowRadius) {
      const sr = slowRadius ?? maxSpeed
      _tmp.copy(target as THREE.Vector3).sub(position)
      if (flat) _tmp.y = 0
      const dist = _tmp.length()
      if (dist < 0.01) return
      const speed = dist < sr ? maxSpeed * (dist / sr) : maxSpeed
      _tmp.normalize().multiplyScalar(speed)
      _tmp.sub(velocity)
      clampLen(_tmp, maxForce)
      _force.add(_tmp)
    },

    wander({ radius = 1.5, distance = 2.5, jitter = 0.4 } = {}) {
      _wanderAngle += (Math.random() - 0.5) * jitter * 2
      // Project a circle in front of the agent
      const ahead = _tmp.copy(velocity)
      if (flat) ahead.y = 0
      if (ahead.lengthSq() < 0.001) ahead.set(1, 0, 0)
      ahead.normalize().multiplyScalar(distance)
      ahead.add(position)
      // Point on the wander circle
      _tmp2.set(Math.cos(_wanderAngle) * radius, 0, Math.sin(_wanderAngle) * radius).add(ahead)
      agent.seek(_tmp2)
    },

    pursue(target) {
      const ahead = _tmp.copy(target.position as THREE.Vector3).sub(position)
      if (flat) ahead.y = 0
      const t = ahead.length() / maxSpeed
      _tmp2.copy(target.velocity as THREE.Vector3).multiplyScalar(t).add(target.position as THREE.Vector3)
      agent.seek(_tmp2)
    },

    evade(threat) {
      const away = _tmp.copy(position).sub(threat.position as THREE.Vector3)
      if (flat) away.y = 0
      const t = away.length() / maxSpeed
      _tmp2.copy(threat.velocity as THREE.Vector3).multiplyScalar(t).add(threat.position as THREE.Vector3)
      agent.flee(_tmp2)
    },

    cohesion(neighbours, radius = 3) {
      let cx = 0, cz = 0, count = 0
      for (const n of neighbours) {
        const dx = (n.position as any).x - position.x
        const dz = (n.position as any).z - position.z
        const d = Math.sqrt(dx * dx + dz * dz)
        if (d < 0.001 || d > radius) continue
        cx += (n.position as any).x; cz += (n.position as any).z; count++
      }
      if (count > 0) {
        _tmp2.set(cx / count, position.y, cz / count)
        agent.seek(_tmp2)   // seek() uses _tmp internally; _tmp2 is safe as target
      }
    },

    alignment(neighbours, radius = 3) {
      let vx = 0, vz = 0, count = 0
      for (const n of neighbours) {
        const dx = (n.position as any).x - position.x
        const dz = (n.position as any).z - position.z
        const d = Math.sqrt(dx * dx + dz * dz)
        if (d < 0.001 || d > radius) continue
        vx += (n.velocity as any).x; vz += (n.velocity as any).z; count++
      }
      if (count > 0) {
        _tmp.set(vx / count, 0, vz / count)
        _force.add(_steer(_tmp))
      }
    },

    flock(neighbours, opts = {}) {
      const { radius = 3, weights: w = {} } = opts
      const { separate: ws = 1.5, cohesion: wc = 1.0, align: wa = 1.0, wander: ww = 0.5 } = w

      // Save any pre-flock accumulated force, then run each behavior in isolation
      // so we can scale each contribution independently.
      _flockAcc.copy(_force)

      _force.set(0, 0, 0); agent.wander();                    _flockAcc.addScaledVector(_force, ww)
      _force.set(0, 0, 0); agent.separate(neighbours, radius); _flockAcc.addScaledVector(_force, ws)
      _force.set(0, 0, 0); agent.cohesion(neighbours, radius); _flockAcc.addScaledVector(_force, wc)
      _force.set(0, 0, 0); agent.alignment(neighbours, radius); _flockAcc.addScaledVector(_force, wa)

      _force.copy(_flockAcc)
    },

    separate(neighbours, radius = 2) {
      const force = _tmp2.set(0, 0, 0)
      let count = 0
      for (const n of neighbours) {
        _tmp.copy(position).sub(n.position as THREE.Vector3)
        if (flat) _tmp.y = 0
        const d = _tmp.length()
        if (d < 0.001 || d > radius) continue
        _tmp.normalize().divideScalar(d)   // weight by inverse distance
        force.add(_tmp)
        count++
      }
      if (count > 0) {
        force.divideScalar(count)
        _force.add(_steer(force))
      }
    },

    update(dt) {
      if (_force.lengthSq() === 0 && velocity.lengthSq() === 0) return false
      velocity.addScaledVector(_force, dt)
      if (flat) velocity.y = 0
      clampLen(velocity, maxSpeed)
      position.addScaledVector(velocity, dt)
      _force.set(0, 0, 0)
      return true
    },

    reset() {
      velocity.set(0, 0, 0)
      _force.set(0, 0, 0)
    },
  }

  return agent
}
