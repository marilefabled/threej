// Platformer controller — manages jump physics, coyote time, and jump buffer
// for a kinematic character. Owns velocity; the caller owns position and ground detection.
//
// Usage pattern:
//   const ctrl = createPlatformerController({ gravity: 25, jumpForce: 12 })
//
//   loop.onFrame((_, dt) => {
//     const grounded = mesh.position.y <= FLOOR_Y + 0.01
//     ctrl.update(dt, grounded)
//     mesh.position.addScaledVector(ctrl.velocity, dt)
//     if (mesh.position.y < FLOOR_Y) mesh.position.y = FLOOR_Y
//   })
//
//   inputSystem.on('jump', () => ctrl.jump())
//   inputSystem.on('jumpRelease', () => ctrl.releaseJump())   // variable height

import * as THREE from 'three';

export interface PlatformerOpts {
  gravity?:        number   // downward acceleration, units/s²; default 25
  jumpForce?:      number   // initial upward velocity on jump; default 12
  maxFallSpeed?:   number   // terminal velocity (positive number); default 40
  coyoteTime?:     number   // seconds after leaving ground where jump still fires; default 0.12
  jumpBuffer?:     number   // seconds before landing where a queued jump fires; default 0.15
  cutoffFactor?:   number   // y-vel multiplier on early jump release (0=instant cut); default 0.35
  airJumps?:       number   // extra mid-air jumps allowed; default 0
  dashForce?:      number   // horizontal speed during a dash, units/s; default 15
  dashDuration?:   number   // how long one dash lasts, seconds; default 0.15
  dashCooldown?:   number   // minimum seconds between dashes; default 0.8
}

export type PlatformerEvent = 'jump' | 'land' | 'falloff' | 'dash'

export interface PlatformerController {
  /** Call once per frame. Pass whether the character is currently touching ground. */
  update(dt: number, isGrounded: boolean): void
  /** Request a jump — starts coyote-time grace or queues a buffer jump if airborne. Air jumps used when neither grounded nor in coyote window. */
  jump(): void
  /** Release jump early for variable-height arcs. */
  releaseJump(): void
  /** Dash horizontally in the current facing direction. No-op if on cooldown. */
  dash(): void
  /** Override horizontal velocity directly (e.g. from an input axis). */
  setVelocityX(vx: number): void
  setVelocityZ(vz: number): void
  /** Force the character to a grounded state (use after teleport). */
  land(): void

  readonly grounded:      boolean
  readonly jumping:       boolean
  readonly dashing:       boolean
  readonly canDash:       boolean
  readonly airJumpsLeft:  number
  /** Current velocity. Integrate into position each frame: pos.addScaledVector(ctrl.velocity, dt). */
  readonly velocity: THREE.Vector3

  on(event: PlatformerEvent, fn: () => void): () => void
}

// ── Implementation ─────────────────────────────────────────────────────────

export function createPlatformerController(opts: PlatformerOpts = {}): PlatformerController {
  const gravity      = opts.gravity      ?? 25
  const jumpForce    = opts.jumpForce    ?? 12
  const maxFall      = opts.maxFallSpeed ?? 40
  const coyoteMax    = opts.coyoteTime   ?? 0.12
  const bufferMax    = opts.jumpBuffer   ?? 0.15
  const cutoff       = opts.cutoffFactor ?? 0.35
  const airJumpsMax  = opts.airJumps     ?? 0
  const dashForce    = opts.dashForce    ?? 15
  const dashDur      = opts.dashDuration ?? 0.15
  const dashCD       = opts.dashCooldown ?? 0.8

  const vel        = new THREE.Vector3()
  const _dashDir   = new THREE.Vector3()
  let _grounded    = false
  let _jumping     = false
  let _coyote      = 0   // time remaining in coyote window
  let _buffer      = 0   // time remaining in jump-buffer window
  let _airJumps    = 0   // remaining air jumps
  let _dashTimer   = 0   // seconds remaining in active dash
  let _dashCooldown = 0  // seconds until next dash is available

  const handlers = new Map<PlatformerEvent, Set<() => void>>()

  function fire(event: PlatformerEvent) {
    handlers.get(event)?.forEach(fn => { try { fn() } catch(e) { console.error('[Platformer]', e) } })
  }

  function _doJump() {
    vel.y    = jumpForce
    _jumping = true
    _coyote  = 0
    _buffer  = 0
    fire('jump')
  }

  const ctrl: PlatformerController = {
    update(dt, isGrounded) {
      const wasGrounded = _grounded
      _grounded = isGrounded

      // Coyote timer
      if (!_grounded) {
        if (wasGrounded) _coyote = coyoteMax
        else _coyote = Math.max(0, _coyote - dt)
      }

      // Jump buffer countdown
      if (_buffer > 0) _buffer = Math.max(0, _buffer - dt)

      // Dash timers
      if (_dashTimer    > 0) _dashTimer    = Math.max(0, _dashTimer    - dt)
      if (_dashCooldown > 0) _dashCooldown = Math.max(0, _dashCooldown - dt)

      // Landing
      if (_grounded && !wasGrounded) {
        _jumping  = false
        vel.y     = 0
        _airJumps = airJumpsMax
        fire('land')
        if (_buffer > 0) _doJump()
      }

      // Gravity
      if (!_grounded) {
        vel.y = Math.max(-maxFall, vel.y - gravity * dt)
      } else if (!_jumping) {
        vel.y = 0
      }

      // During a dash: lock horizontal velocity to dash direction
      if (_dashTimer > 0) {
        vel.x = _dashDir.x * dashForce
        vel.z = _dashDir.z * dashForce
      }
    },

    jump() {
      if (_grounded || _coyote > 0) _doJump()
      else if (_airJumps > 0) { _airJumps--; _doJump() }
      else _buffer = bufferMax
    },

    dash() {
      if (_dashCooldown > 0 || _dashTimer > 0) return
      // Use current horizontal velocity direction; fall back to -Z (forward)
      _dashDir.set(vel.x, 0, vel.z)
      if (_dashDir.lengthSq() < 0.001) _dashDir.set(0, 0, -1)
      _dashDir.normalize()
      _dashTimer    = dashDur
      _dashCooldown = dashCD
      fire('dash')
    },

    releaseJump() {
      if (_jumping && vel.y > 0) {
        vel.y   *= cutoff
        _jumping = false
      }
    },

    setVelocityX(vx) { vel.x = vx },
    setVelocityZ(vz) { vel.z = vz },

    land() {
      _grounded = true
      _jumping  = false
      vel.y     = 0
      _airJumps = airJumpsMax
    },

    get grounded()     { return _grounded },
    get jumping()      { return _jumping  },
    get dashing()      { return _dashTimer > 0 },
    get canDash()      { return _dashCooldown <= 0 && _dashTimer <= 0 },
    get airJumpsLeft() { return _airJumps },
    get velocity()     { return vel },

    on(event, fn) {
      if (!handlers.has(event)) handlers.set(event, new Set())
      handlers.get(event)!.add(fn)
      return () => handlers.get(event)?.delete(fn)
    },
  }

  return ctrl
}
