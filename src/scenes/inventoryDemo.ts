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
    new THREE.MeshStandardMaterial({ color: 0x141210, roughness: 0.9 })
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
      new THREE.MeshStandardMaterial({ color: ITEM_COLORS[id], roughness: 0.4, metalness: 0.3, emissive: ITEM_COLORS[id], emissiveIntensity: 0.4 })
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
    onComplete: () => {
      ctx.toast('🏆 Quest: Outfit the Hero complete!')
      ctx.shake.addTrauma(0.55)
      openChest()
      itemBlocks.forEach(b => ctx.timer.tween(0.6, p => {
        ;(b.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.4 + Math.sin(p * Math.PI) * 2.0
      }))
    },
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

  // ── Chest open / item pickup animations ────────────────────────────────
  let _chestOpen = false
  function openChest() {
    if (_chestOpen) return
    _chestOpen = true
    const ly0 = chestLid.position.y, ry0 = chestLid.rotation.x
    const ty0 = chestTrim2.position.y
    ctx.timer.tween(0.35, p => {
      chestLid.position.y  = ly0 + p * 0.55
      chestLid.rotation.x  = ry0 - p * 1.15
      chestTrim2.position.y = ty0 + p * 0.55
      chestTrim2.rotation.x = ry0 - p * 1.15
    })
  }
  function closeChest() {
    _chestOpen = false
    chestLid.position.y  = 0.79; chestLid.rotation.x  = 0
    chestTrim2.position.y = 0.67; chestTrim2.rotation.x = 0
  }

  function popItemBlock(i: number) {
    const block = itemBlocks[i]
    ctx.timer.tween(0.22, p => { block.scale.setScalar(1 + Math.sin(p * Math.PI) * 0.38) })
  }

  // ── Environment geometry ─────────────────────────────────────────────────

  const wallMat = new THREE.MeshStandardMaterial({ color: 0x1e1a10, roughness: 0.9 })

  // 1. Back wall
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(18, 6, 0.4), wallMat)
  backWall.position.set(0, 3, -5.5)
  backWall.castShadow = true; backWall.receiveShadow = true
  group.add(backWall)

  // 2. Side walls
  const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.4, 6, 14), wallMat)
  leftWall.position.set(-9, 3, -0.5)
  leftWall.castShadow = true; leftWall.receiveShadow = true
  group.add(leftWall)

  const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.4, 6, 14), wallMat)
  rightWall.position.set(9, 3, -0.5)
  rightWall.castShadow = true; rightWall.receiveShadow = true
  group.add(rightWall)

  // 3. Upper back shelves (decorative)
  const upperShelfMat = new THREE.MeshStandardMaterial({ color: 0x3a2510, roughness: 0.8 })

  const upperShelf1 = new THREE.Mesh(new THREE.BoxGeometry(16, 0.12, 0.8), upperShelfMat)
  upperShelf1.position.set(0, 5.2, -5.3)
  upperShelf1.castShadow = true
  group.add(upperShelf1)

  const upperShelf2 = new THREE.Mesh(new THREE.BoxGeometry(16, 0.12, 0.8), upperShelfMat)
  upperShelf2.position.set(0, 3.8, -5.3)
  upperShelf2.castShadow = true
  group.add(upperShelf2)

  // 4. Barrel
  const barrelMat = new THREE.MeshStandardMaterial({ color: 0x3a2510, roughness: 0.85 })
  const hoopMat   = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, metalness: 0.7 })

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.34, 0.95, 12), barrelMat)
  barrel.position.set(-6, 0.475, -3)
  barrel.castShadow = true
  group.add(barrel)

  const hoopHeights = [0.2, 0.5, 0.8]
  hoopHeights.forEach(y => {
    const hoop = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.06, 12), hoopMat)
    hoop.position.set(-6, y, -3)
    hoop.castShadow = true
    group.add(hoop)
  })

  // 5. Treasure chest
  const chestWoodMat  = new THREE.MeshStandardMaterial({ color: 0x3a2510, roughness: 0.8 })
  const chestTrimMat  = new THREE.MeshStandardMaterial({ color: 0x8a7020, metalness: 0.8, roughness: 0.3 })
  const chestLockMat  = new THREE.MeshStandardMaterial({ color: 0xb09030, metalness: 0.9 })

  const chestBody = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.65, 0.85), chestWoodMat)
  chestBody.position.set(-4, 0.325, -3.8)
  chestBody.castShadow = true
  group.add(chestBody)

  const chestLid = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.3, 0.85), chestWoodMat)
  chestLid.position.set(-4, 0.79, -3.8)
  chestLid.castShadow = true
  group.add(chestLid)

  const chestTrim1 = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.07, 0.9), chestTrimMat)
  chestTrim1.position.set(-4, 0.33, -3.8)
  group.add(chestTrim1)

  const chestTrim2 = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.07, 0.9), chestTrimMat)
  chestTrim2.position.set(-4, 0.67, -3.8)
  group.add(chestTrim2)

  const chestLock = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.12), chestLockMat)
  chestLock.position.set(-4, 0.68, -3.38)
  group.add(chestLock)

  // 6. Weapon rack
  const rackMat   = new THREE.MeshStandardMaterial({ color: 0x2a2a35, metalness: 0.6 })
  const swordMat  = new THREE.MeshStandardMaterial({ color: 0x7788aa, metalness: 0.85, roughness: 0.2 })

  const rackBar = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.1, 0.1), rackMat)
  rackBar.position.set(3.5, 2.5, -5.2)
  group.add(rackBar)

  const rackPost1 = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.5, 0.1), rackMat)
  rackPost1.position.set(2, 1.5, -5.2)
  group.add(rackPost1)

  const rackPost2 = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.5, 0.1), rackMat)
  rackPost2.position.set(5, 1.5, -5.2)
  group.add(rackPost2)

  const swordPositions = [
    { x: 2.8, y: 2.0 },
    { x: 3.5, y: 2.1 },
    { x: 4.2, y: 1.9 },
  ]
  swordPositions.forEach(({ x, y }) => {
    const sword = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.6, 0.04), swordMat)
    sword.position.set(x, y, -5.1)
    sword.castShadow = true
    group.add(sword)
  })

  // 7. Counter / display case
  const counterMat = new THREE.MeshStandardMaterial({ color: 0x2a1c0c, roughness: 0.8 })
  const glassMat   = new THREE.MeshStandardMaterial({
    color: 0x334455, transparent: true, opacity: 0.3, roughness: 0.1,
  })

  const counterFront = new THREE.Mesh(new THREE.BoxGeometry(8.5, 0.9, 0.25), counterMat)
  counterFront.position.set(0, 0.45, -0.3)
  counterFront.castShadow = true; counterFront.receiveShadow = true
  group.add(counterFront)

  const glassTop = new THREE.Mesh(new THREE.BoxGeometry(8.5, 0.04, 0.9), glassMat)
  glassTop.position.set(0, 0.92, -0.5)
  group.add(glassTop)

  // 8. Lighting
  const lightCenter = new THREE.PointLight(0xffaa55, 4.0, 16, 1.5)
  lightCenter.position.set(0, 5.5, -2)
  group.add(lightCenter)

  const lightLeft = new THREE.PointLight(0xff8833, 1.5, 12, 2)
  lightLeft.position.set(-6, 3.5, -1)
  group.add(lightLeft)

  const lightRight = new THREE.PointLight(0xffcc77, 1.2, 12, 2)
  lightRight.position.set(6, 3.5, -4)
  group.add(lightRight)

  // ────────────────────────────────────────────────────────────────────────

  return {
    enter() {
      ctx.scene.add(group)
      _active = true
      closeChest()

      ctx.zoom.setDemo(OFFSET_X, 6, 9, OFFSET_X, 1, -1)

      folder = ctx.gui.addFolder('Inventory Demo')
      IDS.forEach((id, i) => {
        folder.add({ pick() {
          const item = items.get(id)!
          const { overflow } = bag.add(item, id === 'gold' ? 10 : 1)
          if (overflow > 0) { ctx.toast('Bag full!'); return }
          popItemBlock(i)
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
        openChest()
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
