import * as THREE from 'three'
import { createInventory, createItemRegistry, createDeck, createLootTable, createQuestLog } from '../engine/index.js'
import type { DemoCtx } from './types.js'

const OFFSET_X = 1500

export function createInventoryScene(ctx: DemoCtx) {
  const group = new THREE.Group()
  group.position.set(OFFSET_X, 0, 0)
  let folder: any = null
  let _active = false

  // Floor
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(20, 20),
    new THREE.MeshStandardMaterial({ color: 0x0a0e08, roughness: 0.9 })
  )
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; group.add(floor)

  // Shelf / display table
  const shelfMat = new THREE.MeshStandardMaterial({ color: 0x5c3d1c, roughness: 0.8, metalness: 0.1 })
  const shelf = new THREE.Mesh(new THREE.BoxGeometry(8, 0.18, 2), shelfMat)
  shelf.position.set(0, 0.9, -2.5); shelf.castShadow = true; group.add(shelf)

  const leg1 = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.9, 0.2), shelfMat)
  leg1.position.set(-3.8, 0.45, -2.5); group.add(leg1)
  const leg2 = leg1.clone(); leg2.position.x = 3.8; group.add(leg2)

  // Item registry
  const items = createItemRegistry()
  items.define({ id: 'sword',   name: 'Iron Sword',   category: 'weapon',    data: { atk: 12 } })
  items.define({ id: 'shield',  name: 'Wood Shield',  category: 'offhand',   data: { def: 5  } })
  items.define({ id: 'helm',    name: 'Iron Helm',    category: 'head',      data: { def: 3  } })
  items.define({ id: 'potion',  name: 'HP Potion',    category: 'consumable', stackSize: 10, data: { hp: 30 } })
  items.define({ id: 'arrow',   name: 'Arrow',        category: 'ammo',       stackSize: 99, data: { atk: 1 } })
  items.define({ id: 'gold',    name: 'Gold Coin',    category: 'currency',   stackSize: 999 })

  const ITEM_COLORS: Record<string, number> = {
    sword: 0x8888ff, shield: 0x88cc88, helm: 0xccaa44, potion: 0xff4488, arrow: 0xff8844, gold: 0xffdd22,
  }
  const IDS = ['sword', 'shield', 'helm', 'potion', 'arrow', 'gold']

  // Visual item blocks on shelf
  const itemBlocks: THREE.Mesh[] = []
  IDS.forEach((id, i) => {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 0.55, 0.55),
      new THREE.MeshStandardMaterial({ color: ITEM_COLORS[id], roughness: 0.4, metalness: 0.3, emissive: ITEM_COLORS[id], emissiveIntensity: 0.1 })
    )
    m.position.set(-3.5 + i * 1.4, 1.2, -2.5); m.castShadow = true
    group.add(m); itemBlocks.push(m)
  })

  // Inventory (6 slots)
  const bag = createInventory(6)
  bag.setSlotTag(0, 'weapon'); bag.setSlotTag(1, 'offhand'); bag.setSlotTag(2, 'head')
  bag.on('add',    ev => ctx.toast(`+ ${ev.count}× ${ev.item.name}`))
  bag.on('remove', ev => ctx.toast(`− ${ev.count}× ${ev.item.name}`))

  function invSummary() {
    return bag.slots.map((s, i) => {
      const tag = s.tag ? `[${s.tag}]` : `[${i}]`
      return s.stack ? `${tag} ${s.stack.item.name} ×${s.stack.count}` : `${tag} —`
    }).join('\n')
  }

  // Deck
  const deckCards = [
    { id: 'fireball', name: 'Fireball', cost: 3 }, { id: 'ice', name: 'Ice Shard', cost: 2 },
    { id: 'bolt', name: 'Lightning', cost: 4 }, { id: 'guard', name: 'Guard', cost: 1 },
    { id: 'cure', name: 'Cure', cost: 2 }, { id: 'power', name: 'Power Up', cost: 1 },
    { id: 'mirror', name: 'Mirror', cost: 3 }, { id: 'drain', name: 'Drain', cost: 2 },
    { id: 'rush', name: 'Rush', cost: 1 }, { id: 'nova', name: 'Nova', cost: 5 },
  ]
  const deck = createDeck(deckCards)
  deck.shuffle()
  deck.on('draw', cs => ctx.toast(`Drew: ${cs.map(c => c.name).join(', ')}`))
  deck.on('empty', () => ctx.toast('Deck empty — reshuffle!'))

  // Deck visualization (card stack mesh)
  const cardGeo = new THREE.BoxGeometry(0.7, 0.03, 1.0)
  const cardMat = new THREE.MeshStandardMaterial({ color: 0x2244aa, roughness: 0.3 })
  const cardStack = new THREE.Group()
  for (let i = 0; i < 8; i++) {
    const c = new THREE.Mesh(cardGeo, cardMat)
    c.position.set(4, 0.91 + i * 0.032, -3.2)
    c.rotation.y = Math.random() * 0.15 - 0.075
    group.add(c)
  }
  group.add(cardStack)

  // Loot table
  const loot = createLootTable([
    { item: 'Gold', weight: 55 }, { item: 'Potion', weight: 25 },
    { item: 'Sword', weight: 15 }, { item: 'Relic', weight: 5 },
  ])

  // Quest log
  const quests = createQuestLog()
  const mainQuest = quests.add({
    id: 'collect',
    title: 'Outfit the Hero',
    tasks: [
      { id: 'get-weapon',   label: 'Pick up a weapon',      required: 1 },
      { id: 'draw-cards',   label: 'Draw 5 cards',          required: 5 },
      { id: 'roll-loot',    label: 'Roll loot table 3 times', required: 3 },
    ],
    onComplete: () => ctx.toast('🏆 Quest: Outfit the Hero complete!'),
  })
  bag.on('add', ev => { if (ev.item.category === 'weapon') quests.advance('collect', 'get-weapon') })
  deck.on('draw', cs => quests.advance('collect', 'draw-cards', cs.length))
  quests.on('taskComplete', (q, tid) => ctx.toast(`✓ ${q.tasks.find(t => t.id === tid)?.label}`))

  function questSummary() {
    return mainQuest.tasks.map(t => `${t.done ? '✓' : '○'} ${t.label} (${t.current}/${t.required})`).join('\n')
  }

  const _state = {
    get Contents() { return invSummary() },
    get Quest()    { return questSummary() },
    get Hand()     { return deck.hand.map(c => c.name).join(', ') || '—' },
    get DrawPile() { return deck.drawPile.length },
  }

  return {
    enter() {
      ctx.scene.add(group)
      _active = true

      ctx.camera.position.set(OFFSET_X, 6, 9)
      ctx.zoom.freeze()
      ctx.camera.lookAt(OFFSET_X, 1, -1)

      folder = ctx.gui.addFolder('Inventory Demo')
      IDS.forEach(id => {
        folder.add({ pick() {
          const item = items.get(id)!
          const { overflow } = bag.add(item, id === 'gold' ? 10 : 1)
          if (overflow > 0) ctx.toast('Bag full!')
        } }, 'pick').name(`Pick up ${items.get(id)!.name}`)
      })
      folder.add({ drop() {
        const filled = bag.slots.filter(s => s.stack)
        if (!filled.length) { ctx.toast('Nothing to drop'); return }
        const s = filled[Math.floor(Math.random() * filled.length)]
        bag.remove(s.stack!.item.id, 1)
      } }, 'drop').name('Drop random item')
      folder.add({ clear() { bag.clear() } }, 'clear').name('Clear bag')
      folder.add(_state, 'Contents').name('Bag contents').listen()
      folder.add({ draw() { deck.draw(1); quests.advance('collect', 'draw-cards') } }, 'draw').name('Draw 1 card')
      folder.add({ play() {
        if (!deck.hand.length) { ctx.toast('Hand empty'); return }
        deck.play(deck.hand[0].id, true); ctx.toast(`Played ${deck.hand[0]?.name ?? ''}`)
      } }, 'play').name('Play first card')
      folder.add({ reshuffle() { deck.reshuffle(); ctx.toast('Reshuffled') } }, 'reshuffle').name('Reshuffle')
      folder.add(_state, 'Hand').name('Hand').listen()
      folder.add(_state, 'DrawPile').name('Draw pile').listen()
      folder.add({ rollLoot() {
        const drops = loot.roll(3)
        ctx.toast(`Loot: ${drops.join(', ')}`)
        quests.advance('collect', 'roll-loot')
      } }, 'rollLoot').name('Roll loot (×3)')
      folder.add(_state, 'Quest').name('Quest progress').listen()
      folder.add({ back: () => ctx.scenes.go('menu') }, 'back').name('← Back to menu')
    },
    exit() {
      ctx.zoom.unfreeze()
      _active = false
      ctx.scene.remove(group)
      folder?.destroy(); folder = null
    },
  }
}
