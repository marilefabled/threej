// Projectile system — pooled, TTL-tracked moving objects for shooters, spells,
// thrown items, or any "fire-and-forget" game mechanic. Manages logic only;
// rendering is the caller's responsibility (sync meshes from system.active()).
//
//   const bullets = createProjectileSystem(64)
//
//   // Spawn (e.g. on fire-button press)
//   bullets.spawn(gun.position, aim.direction, { speed: 30, lifetime: 2, radius: 0.2 })
//
//   // Each frame
//   loop.onFrame((_, dt) => {
//     bullets.update(dt)
//     bullets.check(enemies)   // sphere-sphere hit test
//     bullets.active().forEach((b, i) => instancedMesh.setMatrixAt(i, matFrom(b.position)))
//   })
//
//   bullets.on('hit', (p, target) => target.hp -= 10)
//   bullets.on('expire', p => spawnSmoke(p.position))

import * as THREE from 'three';

export interface ProjectileDef {
  speed:     number    // units / sec
  lifetime:  number    // seconds before auto-despawn
  gravity?:  number    // downward acceleration (units/s²); 0 = straight; default 0
  radius?:   number    // hitbox radius for check(); default 0.25
  /**
   * Homing / tracking. Each frame the velocity is lerped toward the target's position
   * at `force` rate (0–1 per second; higher = snappier tracking).
   */
  tracking?: {
    target: { position: THREE.Vector3Like }
    /** Lerp factor per second (e.g. 5 = fast tracking, 1 = gentle curve). */
    force: number
  }
  /**
   * Number of times the projectile can bounce off a target before despawning.
   * On hit the velocity reflects off the approximate surface normal (vector to target).
   * 0 or omitted = no bouncing.
   */
  bounce?: number
  onHit?(projectile: Projectile, target: any): void
  onExpire?(projectile: Projectile): void
}

export interface Projectile {
  readonly position: THREE.Vector3
  readonly velocity: THREE.Vector3
  readonly age:      number         // seconds since spawn
  readonly active:   boolean
  readonly def:      ProjectileDef
  data:              any            // game payload: owner, damage, element, etc.
}

export type ProjectileEvent = 'spawn' | 'hit' | 'expire'

export interface ProjectileSystem {
  /**
   * Spawn a projectile from `position` travelling in `direction`.
   * Returns the projectile, or null if the pool is exhausted.
   */
  spawn(
    position:  THREE.Vector3Like,
    direction: THREE.Vector3Like,
    def:       ProjectileDef,
    data?:     any,
  ): Projectile | null

  /** Advance all active projectiles. Call from loop.onFrame. */
  update(dt: number): void

  /**
   * Sphere-sphere hit test against `targets`.
   * Each target needs `{ position: THREE.Vector3, radius: number }` plus any game data.
   * Fires 'hit' and calls def.onHit on first target hit per projectile per frame.
   */
  check(targets: Array<{ position: THREE.Vector3; radius: number; [k: string]: any }>): void

  /** All currently active projectiles (use to sync instance meshes). */
  active(): readonly Projectile[]

  /** Total pool size. */
  readonly capacity: number
  /** Currently active count. */
  readonly count: number

  on(event: ProjectileEvent, fn: (p: Projectile, target?: any) => void): () => void
}

// ── Internal pool entry ────────────────────────────────────────────────────

type _P = {
  position:       THREE.Vector3
  velocity:       THREE.Vector3
  age:            number
  active:         boolean
  def:            ProjectileDef
  data:           any
  bouncesLeft:    number
}

const _tmp = new THREE.Vector3()

// ── Implementation ─────────────────────────────────────────────────────────

export function createProjectileSystem(capacity = 64): ProjectileSystem {
  const pool: _P[] = Array.from({ length: capacity }, () => ({
    position: new THREE.Vector3(),
    velocity: new THREE.Vector3(),
    age: 0, active: false,
    def: { speed: 0, lifetime: 0 },
    data: null, bouncesLeft: 0,
  }))

  const handlers = new Map<ProjectileEvent, Set<(p: Projectile, t?: any) => void>>()

  function fire(event: ProjectileEvent, p: _P, target?: any) {
    handlers.get(event)?.forEach(fn => { try { fn(p as Projectile, target) } catch(e) { console.error('[Projectile]', e) } })
  }

  let _count = 0

  return {
    spawn(position, direction, def, data) {
      const p = pool.find(p => !p.active)
      if (!p) return null
      p.position.set(position.x, position.y, position.z)
      p.velocity.set(direction.x, direction.y, direction.z).normalize().multiplyScalar(def.speed)
      p.age         = 0
      p.active      = true
      p.def         = def
      p.data        = data ?? null
      p.bouncesLeft = def.bounce ?? 0
      _count++
      fire('spawn', p)
      return p as Projectile
    },

    update(dt) {
      for (const p of pool) {
        if (!p.active) continue
        p.age += dt
        if (p.age >= p.def.lifetime) {
          p.active = false; _count--
          fire('expire', p); p.def.onExpire?.(p as Projectile)
          continue
        }
        if (p.def.gravity) p.velocity.y -= p.def.gravity * dt

        // Homing: lerp velocity toward target each frame
        if (p.def.tracking) {
          const { target, force } = p.def.tracking
          const tpos = target.position
          _tmp.set(tpos.x, tpos.y, tpos.z).sub(p.position).normalize().multiplyScalar(p.def.speed)
          p.velocity.lerp(_tmp, Math.min(1, force * dt))
        }

        p.position.addScaledVector(p.velocity, dt)
      }
    },

    check(targets) {
      for (const p of pool) {
        if (!p.active) continue
        const pRadius = p.def.radius ?? 0.25
        for (const t of targets) {
          _tmp.copy(p.position).sub(t.position)
          if (_tmp.lengthSq() < (pRadius + t.radius) ** 2) {
            fire('hit', p, t); p.def.onHit?.(p as Projectile, t)
            if (p.bouncesLeft > 0) {
              // Reflect velocity off approximate surface normal (away from target center)
              _tmp.copy(p.position).sub(t.position).normalize()
              const dot = p.velocity.dot(_tmp)
              p.velocity.addScaledVector(_tmp, -2 * dot)
              p.bouncesLeft--
            } else {
              p.active = false; _count--
            }
            break
          }
        }
      }
    },

    active() { return pool.filter(p => p.active) as readonly Projectile[] },

    get capacity() { return capacity },
    get count()    { return _count },

    on(event, fn) {
      if (!handlers.has(event)) handlers.set(event, new Set())
      handlers.get(event)!.add(fn)
      return () => handlers.get(event)?.delete(fn)
    },
  }
}
