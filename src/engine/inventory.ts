// Inventory system — slot-based item storage for RPGs, tactics, survival,
// and any game that tracks "what the player (or unit) is carrying."
//
// Workflow:
//   // 1. Define your items once (a shared registry, or plain objects inline)
//   const items = createItemRegistry()
//   items.define({ id: 'sword',  name: 'Iron Sword',  category: 'weapon', data: { atk: 10 } })
//   items.define({ id: 'potion', name: 'Health Potion', category: 'consumable', stackSize: 10 })
//
//   // 2. Create inventories per actor
//   const playerInv = createInventory(20)
//   playerInv.add(items.get('sword')!)
//   playerInv.add(items.get('potion')!, 3)
//
//   // 3. React to changes
//   playerInv.on('add',    ev => hud.showPickup(ev.item.name))
//   playerInv.on('remove', ev => checkQuestProgress(ev.item.id))
//
//   // 4. Equipment slots: tag specific slots by purpose
//   playerInv.setSlotTag(0, 'weapon')
//   playerInv.setSlotTag(1, 'offhand')
//   playerInv.setSlotTag(2, 'head')
//   const equipped = playerInv.getSlotByTag('weapon')   // → ItemStack | null

// ── Types ──────────────────────────────────────────────────────────────────

export interface Item {
  id:         string
  name:       string
  category?:  string          // 'weapon' | 'armor' | 'consumable' | anything
  stackSize?: number          // max per stack; 1 (default) = not stackable
  data?:      Record<string, any>  // game-specific metadata (damage, weight, …)
}

export interface ItemStack {
  item:  Item
  count: number
}

export interface InventorySlot {
  stack: ItemStack | null
  tag?:  string   // slot purpose label, e.g. 'weapon', 'ring', 'helmet'
}

export type InventoryEvent = 'add' | 'remove' | 'move'

export interface InventoryEventPayload {
  item:  Item
  count: number
  slot:  number
}

export interface Inventory {
  readonly slots:    readonly InventorySlot[]
  readonly capacity: number

  // ── Queries ───────────────────────────────────────────────────────────
  /** Total count of the given item across all slots. */
  count(itemId: string): number
  /** True if the inventory holds at least `amount` of the given item. */
  has(itemId: string, amount?: number): boolean
  /** All slot indices holding the given item. */
  find(itemId: string): number[]
  /** First slot with a matching tag, or -1. */
  findTag(tag: string): number
  /** Stack in the tagged slot, or null. */
  getSlotByTag(tag: string): ItemStack | null

  // ── Mutations ─────────────────────────────────────────────────────────
  /**
   * Add `count` of `item`.  Fills partial stacks first (if stackable), then
   * opens new slots.  Returns `{ added, overflow }` — overflow > 0 means
   * the inventory was full and some items were not added.
   */
  add(item: Item, count?: number): { added: number; overflow: number }
  /**
   * Remove up to `count` of `itemId` (last-slot-first).
   * Returns how many were actually removed.
   */
  remove(itemId: string, count?: number): number
  /**
   * Move stack between slots.  If both slots hold the same stackable item
   * the source is merged into the destination up to its stack limit.
   * Otherwise the stacks are swapped.
   */
  move(from: number, to: number): void
  /**
   * Equip `item` into the slot tagged `tag`.  Returns the displaced item
   * (if any) so the caller can put it back in the main inventory.
   * Throws if no slot carries that tag.
   */
  equip(item: Item, tag: string): Item | null
  /**
   * Clear one slot (pass index) or the entire inventory (no argument).
   * Returns the cleared stacks so the caller can drop them into the world.
   */
  clear(slotIndex?: number): ItemStack[]

  // ── Slot configuration ────────────────────────────────────────────────
  getSlot(index: number): InventorySlot
  setSlotTag(index: number, tag: string): void

  // ── Events ────────────────────────────────────────────────────────────
  on(event: InventoryEvent, fn: (ev: InventoryEventPayload) => void): () => void
}

// ── createInventory ────────────────────────────────────────────────────────

export function createInventory(capacity = 20): Inventory {
  const slots: InventorySlot[] = Array.from({ length: capacity }, () => ({ stack: null }))
  const handlers = new Map<InventoryEvent, Set<(ev: InventoryEventPayload) => void>>()

  function fire(event: InventoryEvent, item: Item, count: number, slot: number) {
    handlers.get(event)?.forEach(fn => { try { fn({ item, count, slot }) } catch (e) { console.error('[Inventory]', e) } })
  }

  function findEmptySlot(): number {
    return slots.findIndex(s => s.stack === null)
  }

  const inv: Inventory = {
    get slots()    { return slots as readonly InventorySlot[] },
    get capacity() { return capacity },

    count(itemId) {
      let total = 0
      for (const s of slots) if (s.stack?.item.id === itemId) total += s.stack.count
      return total
    },

    has(itemId, amount = 1) { return inv.count(itemId) >= amount },

    find(itemId) {
      const result: number[] = []
      for (let i = 0; i < slots.length; i++) if (slots[i].stack?.item.id === itemId) result.push(i)
      return result
    },

    findTag(tag) { return slots.findIndex(s => s.tag === tag) },

    getSlotByTag(tag) { return slots.find(s => s.tag === tag)?.stack ?? null },

    add(item, count = 1) {
      let remaining = count
      const maxStack = item.stackSize ?? 1

      // 1. Top up existing partial stacks (only for stackable items)
      if (maxStack > 1) {
        for (let i = 0; i < slots.length && remaining > 0; i++) {
          const st = slots[i].stack
          if (st?.item.id === item.id && st.count < maxStack) {
            const fit   = maxStack - st.count
            const toAdd = Math.min(remaining, fit)
            st.count   += toAdd
            remaining  -= toAdd
            fire('add', item, toAdd, i)
          }
        }
      }

      // 2. Open new slots for the remainder
      while (remaining > 0) {
        const idx = findEmptySlot()
        if (idx === -1) break
        const toAdd      = Math.min(remaining, maxStack)
        slots[idx].stack = { item, count: toAdd }
        remaining       -= toAdd
        fire('add', item, toAdd, idx)
      }

      return { added: count - remaining, overflow: remaining }
    },

    remove(itemId, count = 1) {
      let remaining = count
      // Remove from the last slot first (consistent LIFO behaviour)
      for (let i = slots.length - 1; i >= 0 && remaining > 0; i--) {
        const st = slots[i].stack
        if (st?.item.id === itemId) {
          const toRemove  = Math.min(remaining, st.count)
          st.count       -= toRemove
          remaining      -= toRemove
          fire('remove', st.item, toRemove, i)
          if (st.count === 0) slots[i].stack = null
        }
      }
      return count - remaining
    },

    move(from, to) {
      if (from < 0 || from >= capacity || to < 0 || to >= capacity || from === to) return
      const a = slots[from], b = slots[to]

      // Merge if same stackable item and destination has room
      if (a.stack && b.stack && a.stack.item.id === b.stack.item.id) {
        const maxStack = a.stack.item.stackSize ?? 1
        if (maxStack > 1) {
          const fit    = maxStack - b.stack.count
          const toMove = Math.min(a.stack.count, fit)
          if (toMove > 0) {
            b.stack.count += toMove
            a.stack.count -= toMove
            if (a.stack.count === 0) a.stack = null
            fire('move', b.stack.item, toMove, to)
            return
          }
        }
      }

      // Swap
      const tmp = a.stack
      a.stack   = b.stack
      b.stack   = tmp
      const movedItem = b.stack?.item ?? a.stack?.item
      if (movedItem) fire('move', movedItem, 0, to)
    },

    equip(item, tag) {
      const idx = inv.findTag(tag)
      if (idx === -1) throw new Error(`[Inventory] No slot tagged "${tag}"`)
      const displaced = slots[idx].stack?.item ?? null
      slots[idx].stack = { item, count: 1 }
      if (displaced) fire('remove', displaced, 1, idx)
      fire('add', item, 1, idx)
      return displaced
    },

    clear(slotIndex) {
      if (slotIndex != null) {
        const st = slots[slotIndex].stack
        if (!st) return []
        slots[slotIndex].stack = null
        fire('remove', st.item, st.count, slotIndex)
        return [st]
      }
      const cleared: ItemStack[] = []
      for (let i = 0; i < slots.length; i++) {
        if (slots[i].stack) {
          cleared.push(slots[i].stack!)
          fire('remove', slots[i].stack!.item, slots[i].stack!.count, i)
          slots[i].stack = null
        }
      }
      return cleared
    },

    getSlot(index) { return slots[index] },
    setSlotTag(index, tag) { if (slots[index]) slots[index].tag = tag },

    on(event, fn) {
      if (!handlers.has(event)) handlers.set(event, new Set())
      handlers.get(event)!.add(fn)
      return () => handlers.get(event)?.delete(fn)
    },
  }

  return inv
}

// ── Item registry ──────────────────────────────────────────────────────────
// A simple shared store for item templates.  Define items once; create as
// many instances as needed via `inventory.add(registry.get('sword')!, n)`.

export interface ItemRegistry {
  define(item: Item): void
  get(id: string): Item | undefined
  /** All items, optionally filtered by category. */
  list(category?: string): Item[]
}

export function createItemRegistry(): ItemRegistry {
  const store = new Map<string, Item>()
  return {
    define(item)          { store.set(item.id, { ...item }) },
    get(id)               { return store.get(id) },
    list(category)        { const all = [...store.values()]; return category ? all.filter(i => i.category === category) : all },
  }
}
