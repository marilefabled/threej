// Ability / skill system — cooldown-tracked named actions for characters, units,
// spells, items, or anything that "fires and waits to fire again".
//
//   const abilities = createAbilitySet()
//   abilities.add({ id: 'slash', name: 'Slash', cooldown: 1.5,
//     use(ctx) { ctx.target.hp -= ctx.caster.atk * 1.2 } })
//   abilities.add({ id: 'heal',  name: 'Heal',  cooldown: 8,
//     use(ctx) { ctx.caster.hp = Math.min(100, ctx.caster.hp + 30) } })
//
//   abilities.use('slash', { caster: player, target: enemy })  // → true if ready
//   abilities.on('ready', slot => ui.enableButton(slot.def.id))
//   loop.onFrame((_, dt) => abilities.update(dt))

export interface AbilityCost {
  /** Key into the context's `stats` object (duck-typed: `ctx.stats.get/modify`). */
  statKey: string
  amount:  number
}

export interface AbilityDef {
  id:        string
  name:      string
  cooldown?: number               // seconds; 0 / omitted = no cooldown
  /**
   * Max charges (uses) before the cooldown triggers. Each use consumes one charge;
   * cooldown fires when charges reach 0 and restores all charges on completion.
   * Omit for the simple one-use-per-cooldown model.
   */
  charges?:  number
  /** Stat cost checked and consumed on each use. Requires ctx.stats (StatBlock-like). */
  cost?:     AbilityCost
  /** Mark as passive — always active, cannot be triggered via use(). */
  passive?:  boolean
  /** Called when the ability is used. Return false to cancel (cooldown won't start). */
  use(ctx: any): boolean | void
}

export interface AbilitySlot {
  readonly def:          AbilityDef
  readonly cd:           number          // remaining cooldown in seconds
  readonly ready:        boolean         // true when cd === 0
  readonly chargesLeft:  number | undefined  // undefined when no charge system
}

export type AbilityEvent = 'use' | 'ready'

export interface AbilitySet {
  add(def: AbilityDef): void
  remove(id: string): void
  /**
   * Attempt to fire ability `id` with context `ctx`.
   * Returns false if: on cooldown, passive, not found, out of charges, cost not met,
   * or ability cancelled itself (returned false).
   */
  use(id: string, ctx?: any): boolean
  /** Tick cooldown timers. Call from loop.onFrame each frame. */
  update(dt: number): void
  get(id: string): AbilitySlot | undefined
  all(): readonly AbilitySlot[]
  /** Remaining charges for a charge-based ability, or undefined for non-charge abilities. */
  getCharges(id: string): number | undefined
  /** Manually reset charges to full without touching the cooldown. */
  resetCharges(id: string): void
  on(event: AbilityEvent, fn: (slot: AbilitySlot, ctx?: any) => void): () => void
}

// ── Implementation ─────────────────────────────────────────────────────────

type _Slot = { def: AbilityDef; cd: number }

function _asSlot(s: _Slot): AbilitySlot {
  return {
    def: s.def,
    get cd()    { return s.cd },
    get ready() { return s.cd <= 0 },
  }
}

export function createAbilitySet(): AbilitySet {
  const slots    = new Map<string, _Slot>()
  const handlers = new Map<AbilityEvent, Set<(slot: AbilitySlot, ctx?: any) => void>>()

  function fire(event: AbilityEvent, s: _Slot, ctx?: any) {
    handlers.get(event)?.forEach(fn => { try { fn(_asSlot(s), ctx) } catch(e) { console.error('[Ability]', e) } })
  }

  return {
    add(def)   { slots.set(def.id, { def, cd: 0 }) },
    remove(id) { slots.delete(id) },

    use(id, ctx) {
      const s = slots.get(id)
      if (!s || s.cd > 0) return false
      if (s.def.use(ctx) === false) return false
      s.cd = s.def.cooldown ?? 0
      fire('use', s, ctx)
      return true
    },

    update(dt) {
      for (const s of slots.values()) {
        if (s.cd <= 0) continue
        s.cd = Math.max(0, s.cd - dt)
        if (s.cd === 0) fire('ready', s)
      }
    },

    get(id)  { const s = slots.get(id); return s ? _asSlot(s) : undefined },
    all()    { return [...slots.values()].map(_asSlot) },

    on(event, fn) {
      if (!handlers.has(event)) handlers.set(event, new Set())
      handlers.get(event)!.add(fn)
      return () => handlers.get(event)?.delete(fn)
    },
  }
}
