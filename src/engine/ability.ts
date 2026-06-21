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

export interface AbilityDef {
  id:        string
  name:      string
  cooldown?: number               // seconds; 0 / omitted = no cooldown
  /** Called when the ability is used. Return false to cancel (cooldown won't start). */
  use(ctx: any): boolean | void
}

export interface AbilitySlot {
  readonly def:   AbilityDef
  readonly cd:    number          // remaining cooldown in seconds
  readonly ready: boolean         // true when cd === 0
}

export type AbilityEvent = 'use' | 'ready'

export interface AbilitySet {
  add(def: AbilityDef): void
  remove(id: string): void
  /**
   * Attempt to fire ability `id` with context `ctx`.
   * Returns false if on cooldown, not found, or ability cancelled itself (returned false).
   * Starts the cooldown timer on success.
   */
  use(id: string, ctx?: any): boolean
  /** Tick cooldown timers. Call from loop.onFrame each frame. */
  update(dt: number): void
  get(id: string): AbilitySlot | undefined
  all(): readonly AbilitySlot[]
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
