// A per-unit combat-MOVEMENT + attack-RHYTHM state machine (Craig-Reynolds
// steering, composed). It answers "where do I stand and WHEN do I swing" so a
// melee unit reads as a skilled fighter instead of a beeline-and-cooldown
// automaton: it spaces out and SURROUNDS a target, telegraphs an attack window,
// TAKES TURNS with its pack (a shared token arbiter) instead of all-swinging at
// once, reacts to hits, and can break and run when routed.
//
// The split that keeps this generic (no game imports beyond three + steering):
//   • THIS module owns MOVEMENT (steering) and TIMING (state durations).
//   • The GAME owns DAMAGE and CLIPS, via two callbacks:
//       - onEnter(state)  → play the matching animation clip (windup→attack,
//         stagger→hit, approach/retreat→walk/run, strafe/idle→a menace stance).
//       - onCommit()      → apply damage ONCE, at the strike frame.
//   • notifyHit() (call when the unit takes damage) interrupts to `stagger`.
//   • release() frees any held attack token (call on death/despawn) — the game
//     stops calling update() on a dead unit, so it must hand the token back or
//     the pack could deadlock. See LIVENESS below.
//
// LIVENESS (the #1 risk is a STUCK unit — verified live, GAME.md §8):
//   • A lone attacker ALWAYS gets a token (slots ≥ 1; an absent arbiter grants
//     unconditionally). A windup ALWAYS commits (a deterministic timer). A token
//     is released on recover / stagger / retreat / release() — never orphaned.
//     A routed (fleeing) unit holds no token, so it can't freeze the fight.
//   Combat therefore always resolves.

import * as THREE from 'three'
import type { SteeringAgent } from './steering.js'

export type CombatState =
  | 'approach'   // close the distance, decelerating to a standoff ring; spread via separate()
  | 'strafe'     // in range but waiting for a turn: circle the target at range
  | 'windup'     // committed to a swing: stop and telegraph for `windup` seconds
  | 'commit'     // the strike frame: fire onCommit() once, then → recover
  | 'recover'    // post-swing vulnerable pause; releases the attack token
  | 'stagger'    // hit-reaction freeze (from notifyHit)
  | 'retreat'    // routed: flee the target (only if retreatBelowHpFrac is set)
  | 'idle'       // passive hold (no target / told to wait)

export interface CombatBehaviorOpts {
  steering: SteeringAgent
  /** The unit's world position — usually `object.position`. The module moves it. */
  position: THREE.Vector3
  attackRange: number
  /** Stand just inside attackRange (default 0.85 * attackRange). */
  preferredRange?: number
  /** Telegraph seconds before the strike (default 0.4). */
  windup?: number
  /** Vulnerable pause after the strike (default 0.5). */
  recover?: number
  /** Hit-reaction freeze (default 0.4). */
  staggerTime?: number
  /** 0..1; when hpFrac drops below this the unit routs and flees. Omit = never
   *  flees (a mindless unit). Once routed it stays routed (no re-engage). */
  retreatBelowHpFrac?: number
  /** Shared per-target token holder so only ~slots attackers commit at once. */
  arbiter?: AttackArbiter
  /** Game hook: play the clip that matches the new state. */
  onEnter?(state: CombatState): void
  /** Game hook: APPLY DAMAGE here — fires exactly once, at the strike. */
  onCommit?(): void
}

export interface CombatContext {
  target: { position: THREE.Vector3 }
  /** Whether the target is within striking distance (the game decides the metric). */
  targetInRange: boolean
  /** Current hp fraction 0..1, for the retreat check. */
  hpFrac: number
  /** Other units to space away from (surround, don't stack). */
  neighbours: ReadonlyArray<{ position: THREE.Vector3 }>
}

export interface CombatBehavior {
  update(dt: number, ctx: CombatContext): void
  /** Trigger a hit-reaction stagger (call when the unit takes damage). */
  notifyHit(): void
  /** Hand back any held attack token — call on death/despawn. */
  release(): void
  readonly state: CombatState
  /** True while hit-reacting (frozen in stagger) — the game may suppress AI clips. */
  readonly canBeHitReacting: boolean
}

// ── Attack arbiter ──────────────────────────────────────────────────────────
// A tiny token-count guard shared across one target's attackers. At most
// `slots` units may hold a token (be in windup/commit/recover) at once; the
// rest circle in `strafe`. acquire() is idempotent (a holder re-acquiring keeps
// its slot). This is what makes a swarm take turns instead of all-swinging.

export interface AttackArbiter {
  acquire(id: object): boolean
  release(id: object): void
}

export function createAttackArbiter(slots = 2): AttackArbiter {
  const holders = new Set<object>()
  return {
    acquire(id) {
      if (holders.has(id)) return true          // idempotent — keep the slot
      if (holders.size >= slots) return false
      holders.add(id)
      return true
    },
    release(id) { holders.delete(id) },
  }
}

// ── Behavior ────────────────────────────────────────────────────────────────

const _dir = new THREE.Vector3()
const _standoff = new THREE.Vector3()
const _tangent = new THREE.Vector3()

export function createCombatBehavior(opts: CombatBehaviorOpts): CombatBehavior {
  const { steering, position, onEnter, onCommit, arbiter } = opts
  const attackRange = opts.attackRange
  const preferredRange = opts.preferredRange ?? attackRange * 0.85
  const windupTime = opts.windup ?? 0.4
  const recoverTime = opts.recover ?? 0.5
  const staggerTime = opts.staggerTime ?? 0.4
  const retreatFrac = opts.retreatBelowHpFrac
  const id = {}   // this unit's arbiter token identity

  // Circle one way or the other so a pack doesn't all orbit in lock-step.
  const strafeSign = Math.random() < 0.5 ? 1 : -1

  let state: CombatState = 'approach'
  let timer = 0
  let holdsToken = false
  let routed = false
  let pendingStagger = false

  function releaseToken() {
    if (holdsToken) { arbiter?.release(id); holdsToken = false }
  }

  function tryAcquireToken(): boolean {
    if (holdsToken) return true
    if (!arbiter || arbiter.acquire(id)) { holdsToken = true; return true }
    return false
  }

  function durationFor(s: CombatState): number {
    if (s === 'windup') return windupTime
    if (s === 'recover') return recoverTime
    if (s === 'stagger') return staggerTime
    return 0
  }

  function enter(next: CombatState) {
    if (next === state) return
    state = next
    timer = durationFor(next)
    onEnter?.(next)
  }

  // Steer toward a point on the `preferredRange` ring around the target, from
  // the unit's CURRENT bearing — so a pack naturally fans out around it. Adds
  // separation so units don't stack on one point.
  function moveTowardStandoff(target: THREE.Vector3, neighbours: CombatContext['neighbours'], dt: number, slowRadius: number) {
    _dir.copy(position).sub(target); _dir.y = 0
    if (_dir.lengthSq() < 1e-6) _dir.set(1, 0, 0)
    _dir.normalize()
    _standoff.copy(target).addScaledVector(_dir, preferredRange)
    steering.arrive(_standoff, slowRadius)
    steering.separate(neighbours as ReadonlyArray<{ position: THREE.Vector3Like }>)
    if (steering.update(dt)) position.copy(steering.position)
  }

  function update(dt: number, ctx: CombatContext) {
    const { target, targetInRange, hpFrac, neighbours } = ctx
    if (timer > 0) timer -= dt

    // Keep the steering agent in sync with any external move (spawn/teleport).
    if (!position.equals(steering.position)) steering.position.copy(position)

    // Rout latch (highest priority after death, which the game handles): once a
    // fragile unit drops below its break point it flees and stays fleeing.
    if (retreatFrac != null && !routed && hpFrac < retreatFrac) {
      routed = true
      releaseToken()
      enter('retreat')
    }

    // Hit-reaction: interrupt to stagger from any state except mid-commit (let a
    // strike that's already landing resolve) and except retreat (keep fleeing).
    if (pendingStagger) {
      pendingStagger = false
      if (!routed && state !== 'commit' && state !== 'stagger') {
        releaseToken()
        enter('stagger')
      }
    }

    switch (state) {
      case 'retreat': {
        steering.flee(target.position)
        steering.separate(neighbours as ReadonlyArray<{ position: THREE.Vector3Like }>)
        if (steering.update(dt)) position.copy(steering.position)
        break
      }

      case 'stagger': {
        steering.reset()   // frozen — read the recoil
        if (timer <= 0) enter(targetInRange ? 'strafe' : 'approach')
        break
      }

      case 'idle': {
        steering.reset()
        enter(targetInRange ? 'strafe' : 'approach')
        break
      }

      case 'approach': {
        if (targetInRange && tryAcquireToken()) { enter('windup'); break }
        if (targetInRange) { enter('strafe'); break }
        moveTowardStandoff(target.position, neighbours, dt, Math.max(preferredRange, 3))
        break
      }

      case 'strafe': {
        if (!targetInRange) { enter('approach'); break }
        if (tryAcquireToken()) { enter('windup'); break }
        // Hold the ring and drift tangentially — a circling "my turn's coming".
        _dir.copy(position).sub(target.position); _dir.y = 0
        if (_dir.lengthSq() < 1e-6) _dir.set(1, 0, 0)
        _dir.normalize()
        _standoff.copy(target.position).addScaledVector(_dir, preferredRange)
        steering.arrive(_standoff, 0.5)
        _tangent.set(-_dir.z, 0, _dir.x).multiplyScalar(strafeSign)
        steering.seek(_standoff.copy(position).add(_tangent))
        steering.separate(neighbours as ReadonlyArray<{ position: THREE.Vector3Like }>)
        if (steering.update(dt)) position.copy(steering.position)
        break
      }

      case 'windup': {
        steering.reset()   // plant and telegraph
        if (timer <= 0) enter('commit')
        break
      }

      case 'commit': {
        onCommit?.()       // the strike — damage lands here, exactly once
        enter('recover')
        break
      }

      case 'recover': {
        steering.reset()   // vulnerable pause
        if (timer <= 0) { releaseToken(); enter(targetInRange ? 'strafe' : 'approach') }
        break
      }
    }
  }

  return {
    update,
    notifyHit() { pendingStagger = true },
    release() { releaseToken() },
    get state() { return state },
    get canBeHitReacting() { return state === 'stagger' },
  }
}
