// Status effects — timed, stackable modifiers that sit on top of a StatBlock.
// Each effect can buff/debuff stats, deal periodic damage, and clean itself up
// on expiry. The set is the single update authority — call update(dt) once per frame.
//
//   const fx = createStatusEffectSet()
//   fx.apply(BURN, playerStats)         // -2 HP/s for 5 s
//   fx.apply(SHIELD, playerStats, 2)    // stacks up to 3×
//   loop.onFrame((_, dt) => fx.update(dt))

import type { StatBlock } from './stats.js';

// ── Types ──────────────────────────────────────────────────────────────────

export interface StatusEffectDef {
  id:            string
  name:          string
  /** Seconds; undefined = permanent until manually removed. */
  duration?:     number
  /** How many times this effect can stack on the same target. Default 1. */
  maxStacks?:    number
  /** Called when the effect is first applied (or a stack is added). */
  onApply?:  (stats: StatBlock, stacks: number) => void
  /** Called when the last stack expires or the effect is manually removed. */
  onRemove?: (stats: StatBlock, stacks: number) => void
  /** Called repeatedly while the effect is active. Rate set by tickInterval. */
  onTick?:   (stats: StatBlock, stacks: number, dt: number) => void
  /** Seconds between onTick calls. Default = every frame (i.e. pass raw dt). */
  tickInterval?: number
}

export interface ActiveEffect {
  readonly def:       StatusEffectDef
  readonly stacks:    number
  /** Seconds remaining; undefined for permanent effects. */
  readonly remaining: number | undefined
  readonly elapsed:   number
}

export type StatusEffectEvent = 'apply' | 'expire' | 'stack' | 'tick' | 'remove'

export interface StatusEffectSnapshot {
  [id: string]: { stacks: number; elapsed: number }
}

export interface StatusEffectSet {
  /** Apply an effect to a stat block. Stacks if the effect is already active and maxStacks > 1. */
  apply(def: StatusEffectDef, stats: StatBlock, stacks?: number): void
  /** Manually remove an effect (fires onRemove). No-op if not active. */
  remove(id: string, stats: StatBlock): void
  /** Add extra seconds to a running effect's remaining duration. No-op for permanent or absent effects. */
  extend(id: string, seconds: number): void
  has(id: string): boolean
  get(id: string): ActiveEffect | undefined
  all(): readonly ActiveEffect[]
  /** Clear all active effects (fires onRemove for each). */
  clear(stats: StatBlock): void
  update(dt: number): void
  on(event: StatusEffectEvent, fn: (effect: ActiveEffect) => void): () => void
  /** Serialise active state (stacks + elapsed time per effect id). */
  snapshot(): StatusEffectSnapshot
  /**
   * Restore from a snapshot. Re-applies each def found in `defs`; defs not in
   * the array are skipped (graceful degradation across save versions).
   */
  restore(snap: StatusEffectSnapshot, stats: StatBlock, defs: StatusEffectDef[]): void
}

// ── Implementation ─────────────────────────────────────────────────────────

interface _Entry {
  def:        StatusEffectDef
  stats:      StatBlock
  stacks:     number
  elapsed:    number
  tickTimer:  number
}

export function createStatusEffectSet(): StatusEffectSet {
  const _active  = new Map<string, _Entry>()
  const handlers = new Map<string, Set<(e: ActiveEffect) => void>>()

  function fire(event: StatusEffectEvent, entry: _Entry) {
    const snap: ActiveEffect = {
      def: entry.def, stacks: entry.stacks, elapsed: entry.elapsed,
      remaining: entry.def.duration != null ? Math.max(0, entry.def.duration - entry.elapsed) : undefined,
    }
    handlers.get(event)?.forEach(fn => { try { fn(snap) } catch(e) { console.error('[StatusEffect]', e) } })
  }

  function _remove(entry: _Entry) {
    entry.def.onRemove?.(entry.stats, entry.stacks)
    fire('expire', entry)
    _active.delete(entry.def.id)
  }

  const set: StatusEffectSet = {
    apply(def, stats, stacks = 1) {
      const existing = _active.get(def.id)
      if (existing) {
        const max = def.maxStacks ?? 1
        const added = Math.min(stacks, max - existing.stacks)
        if (added <= 0) return
        existing.stacks += added
        // Refresh duration on re-stack
        existing.elapsed = 0
        def.onApply?.(stats, existing.stacks)
        fire('stack', existing)
        return
      }
      const entry: _Entry = { def, stats, stacks: Math.min(stacks, def.maxStacks ?? 1), elapsed: 0, tickTimer: 0 }
      _active.set(def.id, entry)
      def.onApply?.(stats, entry.stacks)
      fire('apply', entry)
    },

    remove(id, stats) {
      const entry = _active.get(id)
      if (!entry) return
      entry.def.onRemove?.(stats, entry.stacks)
      fire('remove', entry)
      _active.delete(id)
    },

    has(id)   { return _active.has(id) },
    get(id)   {
      const e = _active.get(id)
      if (!e) return undefined
      return { def: e.def, stacks: e.stacks, elapsed: e.elapsed,
               remaining: e.def.duration != null ? Math.max(0, e.def.duration - e.elapsed) : undefined }
    },
    all()     {
      return [..._active.values()].map(e => ({
        def: e.def, stacks: e.stacks, elapsed: e.elapsed,
        remaining: e.def.duration != null ? Math.max(0, e.def.duration - e.elapsed) : undefined,
      }))
    },

    clear(stats) {
      for (const entry of [..._active.values()]) {
        entry.def.onRemove?.(stats, entry.stacks)
        fire('remove', entry)
      }
      _active.clear()
    },

    update(dt) {
      for (const entry of [..._active.values()]) {
        entry.elapsed += dt

        // onTick
        if (entry.def.onTick) {
          const interval = entry.def.tickInterval ?? 0
          if (interval <= 0) {
            entry.def.onTick(entry.stats, entry.stacks, dt)
            fire('tick', entry)
          } else {
            entry.tickTimer += dt
            while (entry.tickTimer >= interval) {
              entry.tickTimer -= interval
              entry.def.onTick(entry.stats, entry.stacks, interval)
              fire('tick', entry)
            }
          }
        }

        // Expiry
        if (entry.def.duration != null && entry.elapsed >= entry.def.duration) {
          _remove(entry)
        }
      }
    },

    extend(id, seconds) {
      const entry = _active.get(id)
      if (!entry || entry.def.duration == null) return
      entry.elapsed = Math.max(0, entry.elapsed - seconds)
    },

    snapshot() {
      const out: StatusEffectSnapshot = {}
      for (const [id, e] of _active) out[id] = { stacks: e.stacks, elapsed: e.elapsed }
      return out
    },

    restore(snap, stats, defs) {
      set.clear(stats)
      const defMap = new Map(defs.map(d => [d.id, d]))
      for (const [id, { stacks, elapsed }] of Object.entries(snap)) {
        const def = defMap.get(id)
        if (!def) continue
        const entry: _Entry = { def, stats, stacks, elapsed, tickTimer: 0 }
        _active.set(id, entry)
        def.onApply?.(stats, stacks)
        fire('apply', entry)
      }
    },

    on(event, fn) {
      if (!handlers.has(event)) handlers.set(event, new Set())
      handlers.get(event)!.add(fn)
      return () => handlers.get(event)?.delete(fn)
    },
  }

  return set
}
