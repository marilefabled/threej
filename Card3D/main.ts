import * as THREE from 'three'
import { createTimers } from '../src/engine/timer.js'
import { createShake } from '../src/engine/shake.js'
import { createDeck } from '../src/engine/deck.js'
import { createStatBlock } from '../src/engine/stats.js'
import { createGameState } from '../src/engine/gameState.js'
import { createParticles } from '../src/engine/particles.js'
import { createDebugOverlay } from '../src/engine/debugOverlay.js'
import { createRegistry } from '../src/engine/registry.js'

// ── Card data (loaded via registry — same pattern as JSON files) ──────────
interface CardDef {
  name: string; icon: string; type: 'attack' | 'defend' | 'heal'
  value: number; cost: number; desc: string; color: number
}

const CARD_DATA: Record<string, CardDef> = {
  strike:   { name: 'Strike',   icon: '⚔️',  type: 'attack', value: 6,  cost: 1, desc: 'Deal 6 damage',    color: 0xef4444 },
  fireball: { name: 'Fireball', icon: '🔥',  type: 'attack', value: 9,  cost: 2, desc: 'Deal 9 damage',    color: 0xf97316 },
  slash:    { name: 'Slash',    icon: '🗡️',  type: 'attack', value: 4,  cost: 1, desc: 'Deal 4 damage',    color: 0xa855f7 },
  block:    { name: 'Block',    icon: '🛡️',  type: 'defend', value: 5,  cost: 1, desc: 'Gain 5 block',     color: 0x3b82f6 },
  barrier:  { name: 'Barrier',  icon: '✨',   type: 'defend', value: 8,  cost: 2, desc: 'Gain 8 block',     color: 0x6366f1 },
  heal:     { name: 'Heal',     icon: '💚',  type: 'heal',   value: 7,  cost: 1, desc: 'Restore 7 HP',     color: 0x22c55e },
}

const cards = createRegistry<CardDef>('cards')
cards.loadAll(CARD_DATA)

// ── Renderer + scene ──────────────────────────────────────────────────────
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false })
renderer.setSize(window.innerWidth, window.innerHeight)
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.1
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFSoftShadowMap
document.body.prepend(renderer.domElement)

const scene = new THREE.Scene()
scene.background = new THREE.Color(0x0a0a18)
scene.fog = new THREE.FogExp2(0x0a0a18, 0.04)

const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 100)
camera.position.set(0, 5.5, 8)
camera.lookAt(0, 0.5, 0)

window.addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(innerWidth, innerHeight)
})

// ── Lighting ──────────────────────────────────────────────────────────────
const ambient = new THREE.AmbientLight(0x4466aa, 0.6)
scene.add(ambient)

const sun = new THREE.DirectionalLight(0xffeedd, 1.8)
sun.position.set(4, 8, 3)
sun.castShadow = true
sun.shadow.mapSize.set(1024, 1024)
sun.shadow.camera.near = 1; sun.shadow.camera.far = 20
sun.shadow.camera.left = -6; sun.shadow.camera.right = 6
sun.shadow.camera.top = 6; sun.shadow.camera.bottom = -6
scene.add(sun)

const rim = new THREE.PointLight(0x6366f1, 2, 15)
rim.position.set(-3, 4, -2)
scene.add(rim)

const warmRim = new THREE.PointLight(0xf97316, 1.2, 12)
warmRim.position.set(3, 3, 2)
scene.add(warmRim)

// ── Arena floor ───────────────────────────────────────────────────────────
const floorGeo = new THREE.PlaneGeometry(14, 10)
const floorMat = new THREE.MeshStandardMaterial({ color: 0x141428, roughness: 0.85, metalness: 0.1 })
const floor = new THREE.Mesh(floorGeo, floorMat)
floor.rotation.x = -Math.PI / 2
floor.receiveShadow = true
scene.add(floor)

// Grid lines
const gridMat = new THREE.LineBasicMaterial({ color: 0x2a2a4e, transparent: true, opacity: 0.4 })
for (let i = -7; i <= 7; i++) {
  const pts = [new THREE.Vector3(i, 0.01, -5), new THREE.Vector3(i, 0.01, 5)]
  scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), gridMat))
}
for (let i = -5; i <= 5; i++) {
  const pts = [new THREE.Vector3(-7, 0.01, i), new THREE.Vector3(7, 0.01, i)]
  scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), gridMat))
}

// ── Build a unit mesh ─────────────────────────────────────────────────────
function buildUnit(color: number, accent: number) {
  const group = new THREE.Group()

  // Body
  const bodyGeo = new THREE.BoxGeometry(0.7, 1.0, 0.5)
  const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.3 })
  const body = new THREE.Mesh(bodyGeo, bodyMat)
  body.position.y = 1.0
  body.castShadow = true
  group.add(body)

  // Head
  const headGeo = new THREE.BoxGeometry(0.5, 0.5, 0.5)
  const headMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.3, metalness: 0.4 })
  const head = new THREE.Mesh(headGeo, headMat)
  head.position.y = 1.85
  head.castShadow = true
  group.add(head)

  // Eyes (emissive dots)
  const eyeGeo = new THREE.BoxGeometry(0.08, 0.08, 0.06)
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 1 })
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat)
  eyeL.position.set(-0.12, 1.9, 0.25)
  group.add(eyeL)
  const eyeR = eyeL.clone()
  eyeR.position.x = 0.12
  group.add(eyeR)

  // Arms
  const armGeo = new THREE.BoxGeometry(0.2, 0.7, 0.25)
  const armMat = new THREE.MeshStandardMaterial({ color, roughness: 0.5 })
  const armL = new THREE.Mesh(armGeo, armMat)
  armL.position.set(-0.55, 1.0, 0)
  armL.castShadow = true
  group.add(armL)
  const armR = armL.clone()
  armR.position.x = 0.55
  group.add(armR)

  // Legs
  const legGeo = new THREE.BoxGeometry(0.25, 0.5, 0.3)
  const legMat = new THREE.MeshStandardMaterial({ color: 0x1a1a2e, roughness: 0.7 })
  const legL = new THREE.Mesh(legGeo, legMat)
  legL.position.set(-0.18, 0.25, 0)
  legL.castShadow = true
  group.add(legL)
  const legR = legL.clone()
  legR.position.x = 0.18
  group.add(legR)

  return { group, body, head, armL, armR, legL, legR }
}

const player = buildUnit(0x3b82f6, 0x60a5fa)
player.group.position.set(-2.5, 0, 0)
player.group.rotation.y = 0.4
scene.add(player.group)

const enemy = buildUnit(0xef4444, 0xfca5a5)
enemy.group.position.set(2.5, 0, 0)
enemy.group.rotation.y = -0.4
scene.add(enemy.group)

// ── Engine systems ────────────────────────────────────────────────────────
const timer = createTimers()
const shake = createShake(camera, { maxOffset: 0.15, maxRoll: 0.04, traumaDecay: 1.6 })
const gameState = createGameState('player_turn')
const debug = createDebugOverlay(renderer)
const vfx = createParticles(scene, { max: 400, gravity: new THREE.Vector3(0, -3, 0), drag: 0.4 })

// ── Stats ─────────────────────────────────────────────────────────────────
const playerStats = createStatBlock({ hp: { base: 60, max: 60 }, block: { base: 0, max: 99 } })
const enemyStats  = createStatBlock({ hp: { base: 50, max: 50 }, block: { base: 0, max: 99 } })

const MAX_ENERGY = 3
let energy = MAX_ENERGY
let turnCount = 0

// ── Deck ──────────────────────────────────────────────────────────────────
const startingDeck = [
  'strike', 'strike', 'strike',
  'slash', 'slash',
  'fireball',
  'block', 'block',
  'barrier',
  'heal', 'heal',
]

const TIER_ROMAN = ['', 'I', 'II', 'III'] as const
const MAX_TIER = 3

interface GameCard { id: string; cardId: string; tier: number }
let uidCounter = 0
function makeCard(cardId: string, tier = 1): GameCard {
  return { id: `${cardId}_${tier}_${uidCounter++}`, cardId, tier }
}

// Tier scaling: II ≈ 2.2×, III ≈ 4.5×
function scaledValue(def: CardDef, tier: number): number {
  const mult = [1, 1, 2.2, 4.5][tier] ?? 1
  return Math.round(def.value * mult)
}

// Future hook: enemy armorTier blocks cards below that tier (deal 0 dmg)
// function penetrates(card: GameCard, enemy: { armorTier?: number }): boolean {
//   return card.tier >= (enemy.armorTier ?? 1)
// }

const deck = createDeck<GameCard>(startingDeck.map(id => makeCard(id)))
deck.shuffle()

// ── Hold system ───────────────────────────────────────────────────────────
const MAX_HOLDS = 1
const heldIds = new Set<string>()
let bonusDraw = 0

// ── DOM refs ──────────────────────────────────────────────────────────────
const $hand        = document.getElementById('hand')!
const $energy      = document.getElementById('energy')!
const $apBonus     = document.getElementById('ap-bonus')!
const $banner      = document.getElementById('banner')!
const $endTurn     = document.getElementById('end-turn')!
const $deckInfo    = document.getElementById('deck-info')!
const $turnCounter = document.getElementById('turn-counter')!
const $enemyIntent = document.getElementById('enemy-intent')!
const $intentText  = document.getElementById('intent-text')!
const $hpPlayer    = document.getElementById('hp-player') as HTMLDivElement
const $hpPlayerText= document.getElementById('hp-player-text')!
const $hpEnemy     = document.getElementById('hp-enemy') as HTMLDivElement
const $hpEnemyText = document.getElementById('hp-enemy-text')!
const $blockPlayer = document.getElementById('block-player')!
const $blockEnemy  = document.getElementById('block-enemy')!
const $gameOver    = document.getElementById('game-over')!
const $goTitle     = document.getElementById('go-title')!
const $goSub       = document.getElementById('go-sub')!
const $goRestart   = document.getElementById('go-restart')!

// ── Floating damage / heal numbers ────────────────────────────────────────
function worldToScreen(pos: THREE.Vector3): { x: number; y: number } {
  const v = pos.clone().project(camera)
  return { x: (v.x + 1) / 2 * innerWidth, y: (-v.y + 1) / 2 * innerHeight }
}

function showFloatingNumber(worldPos: THREE.Vector3, text: string, color: string) {
  const { x, y } = worldToScreen(worldPos)
  const el = document.createElement('div')
  el.className = 'dmg-float'
  el.textContent = text
  el.style.color = color
  el.style.left = `${x - 20}px`
  el.style.top  = `${y - 40}px`
  document.body.appendChild(el)
  setTimeout(() => el.remove(), 950)
}

// ── HUD updates ───────────────────────────────────────────────────────────
function updateHUD() {
  // HP bars
  const php = playerStats.get('hp'), phMax = playerStats.getMax('hp')!
  const ehp = enemyStats.get('hp'),  ehMax = enemyStats.getMax('hp')!
  $hpPlayer.style.width = `${(php / phMax) * 100}%`
  $hpPlayerText.textContent = `${Math.ceil(php)} / ${phMax}`
  $hpEnemy.style.width = `${(ehp / ehMax) * 100}%`
  $hpEnemyText.textContent = `${Math.ceil(ehp)} / ${ehMax}`

  // Block badges
  const pb = playerStats.get('block'), eb = enemyStats.get('block')
  $blockPlayer.textContent = `🛡 ${pb}`
  $blockPlayer.classList.toggle('show', pb > 0)
  $blockEnemy.textContent = `🛡 ${eb}`
  $blockEnemy.classList.toggle('show', eb > 0)

  // Energy pips
  $energy.innerHTML = ''
  for (let i = 0; i < MAX_ENERGY; i++) {
    const pip = document.createElement('div')
    pip.className = 'energy-pip' + (i >= energy ? ' spent' : '')
    $energy.appendChild(pip)
  }
  const label = document.createElement('div')
  label.id = 'energy-label'
  label.textContent = `AP`
  $energy.appendChild(label)

  // Deck / discard count
  $deckInfo.innerHTML =
    `<span>DRAW</span> ${deck.drawPile.length} &nbsp; <span>DISC</span> ${deck.discardPile.length}`

  // Turn counter
  $turnCounter.textContent = `TURN ${turnCount}`
}

// ── Merge logic ───────────────────────────────────────────────────────────
function findMergeTarget(card: GameCard): GameCard | undefined {
  return deck.hand.find(c => c !== card && c.cardId === card.cardId && c.tier === card.tier)
}

function doMerge(card: GameCard) {
  if (_animating || !gameState.is('player_turn')) return
  const target = findMergeTarget(card)
  if (!target || card.tier >= MAX_TIER) return

  const def = cards.require(card.cardId)
  const oldVal = scaledValue(def, card.tier)
  const newTier = card.tier + 1
  const newVal  = scaledValue(def, newTier)

  // Remove both source cards from held tracking
  heldIds.delete(card.id)
  heldIds.delete(target.id)

  deck.play(card.id, false)
  deck.play(target.id, false)
  const merged = makeCard(card.cardId, newTier)

  ;(deck.drawPile as GameCard[]).push(merged)
  deck.draw(1)

  // Particle burst above player
  const pos = player.group.position.clone(); pos.y += 2.4
  vfx.burst(pos, 24, { speed: 2.0, spread: 0.9, up: 1.4, life: 0.7, size: 0.15, color: 0xf59e0b })

  // Show merge result as floating number
  const screenPos = player.group.position.clone(); screenPos.y += 2.8
  showFloatingNumber(screenPos, `${def.name} ${TIER_ROMAN[newTier]}  ${oldVal}→${newVal}`, '#fcd34d')

  renderHand()
}

function toggleHold(card: GameCard) {
  if (heldIds.has(card.id)) {
    heldIds.delete(card.id)
  } else {
    if (heldIds.size >= MAX_HOLDS) return
    heldIds.add(card.id)
  }
  renderHand()
}

// ── Render hand of cards ──────────────────────────────────────────────────
function renderHand() {
  $hand.innerHTML = ''
  const isPlayerTurn = gameState.is('player_turn')
  const canHoldMore = heldIds.size < MAX_HOLDS

  for (const card of deck.hand) {
    const def   = cards.require(card.cardId)
    const val   = scaledValue(def, card.tier)
    const isHeld    = heldIds.has(card.id)
    const hasMerge  = card.tier < MAX_TIER && !!findMergeTarget(card)
    const tierClass = card.tier > 1 ? ` tier-${card.tier}` : ''
    const mergeClass = hasMerge ? ' mergeable' : ''
    const heldClass  = isHeld ? ' held' : ''
    const disabled   = !isPlayerTurn || energy < def.cost || _animating

    const descText = def.type === 'attack' ? `Deal ${val} dmg`
                   : def.type === 'defend' ? `Gain ${val} block`
                   : `Restore ${val} HP`

    const el = document.createElement('div')
    el.className = 'card' + tierClass + mergeClass + heldClass + (disabled ? ' disabled' : '')

    el.innerHTML = `
      ${isHeld ? '<span class="hold-badge">HELD</span>' : ''}
      <span class="tier-badge t${card.tier}">${TIER_ROMAN[card.tier]}</span>
      <div class="icon">${def.icon}</div>
      <div class="name">${def.name}</div>
      <div class="desc">${descText}</div>
      <div class="cost">⚡ ${def.cost}</div>
    `

    if (isPlayerTurn && !_animating) {
      if (hasMerge) {
        const btn = document.createElement('button')
        btn.className = 'merge-btn'
        btn.textContent = '⬆ MERGE'
        btn.addEventListener('click', e => { e.stopPropagation(); doMerge(card) })
        el.appendChild(btn)
      }
      if (!isHeld && canHoldMore || isHeld) {
        const hbtn = document.createElement('button')
        hbtn.className = 'hold-btn'
        hbtn.textContent = isHeld ? '📌 RELEASE' : '📌 HOLD'
        hbtn.addEventListener('click', e => { e.stopPropagation(); toggleHold(card) })
        el.appendChild(hbtn)
      }
    }

    el.addEventListener('click', () => { if (!disabled) playCard(card) })
    $hand.appendChild(el)
  }

  // AP bonus preview: show +draw bonus for leftover energy
  if (isPlayerTurn && energy > 0) {
    $apBonus.textContent = `⚡${energy} left → +${energy} card${energy > 1 ? 's' : ''} next turn`
    $apBonus.classList.add('show')
  } else {
    $apBonus.classList.remove('show')
  }

  updateHUD()
}

// ── Banner flash ──────────────────────────────────────────────────────────
function flash(text: string, duration = 0.8) {
  $banner.textContent = text
  $banner.classList.add('show')
  timer.after(duration, () => $banner.classList.remove('show'))
}

// ── Animations ────────────────────────────────────────────────────────────
const _wp = new THREE.Vector3()

function animStrike(unit: ReturnType<typeof buildUnit>, targetPos: THREE.Vector3, onHit: () => void) {
  const startX = unit.group.position.x
  const dir = Math.sign(targetPos.x - startX)
  // Lunge forward
  timer.tween(0.18, p => {
    unit.group.position.x = startX + dir * p * 1.4
    unit.armR.rotation.x = -p * 1.8
  }, {
    onComplete: () => {
      onHit()
      // Swing arm
      timer.tween(0.12, p => {
        unit.armR.rotation.x = -1.8 + p * 1.8
      })
      // Return
      timer.tween(0.3, p => {
        unit.group.position.x = startX + dir * 1.4 * (1 - p)
      })
    }
  })
}

function animFireball(unit: ReturnType<typeof buildUnit>, targetPos: THREE.Vector3, onHit: () => void) {
  // Raise arms
  timer.tween(0.25, p => {
    unit.armL.rotation.x = -p * 2.2
    unit.armR.rotation.x = -p * 2.2
    unit.body.position.y = 1.0 + p * 0.15
  }, {
    onComplete: () => {
      // Projectile as particle stream
      const origin = unit.group.position.clone()
      origin.y += 1.5
      const dir = targetPos.clone().sub(origin)
      const dist = dir.length()
      dir.normalize()
      const proj = origin.clone()
      let t = 0
      const speed = 12
      const interval = timer.every(0.016, () => {
        t += 0.016
        proj.addScaledVector(dir, speed * 0.016)
        vfx.burst(proj, 3, { speed: 0.4, spread: 0.3, up: 0.1, life: 0.3, size: 0.12, color: 0xf97316 })
        if (t * speed >= dist) {
          interval()
          onHit()
          vfx.burst(targetPos, 25, { speed: 2.5, spread: 1.2, up: 0.8, life: 0.5, size: 0.18, color: 0xf97316 })
        }
      })
      // Lower arms
      timer.tween(0.2, p => {
        unit.armL.rotation.x = -2.2 * (1 - p)
        unit.armR.rotation.x = -2.2 * (1 - p)
        unit.body.position.y = 1.15 - p * 0.15
      })
    }
  })
}

function animBlock(unit: ReturnType<typeof buildUnit>, _onDone: () => void) {
  // Crouch + arms up guard pose
  timer.tween(0.2, p => {
    unit.group.position.y = -p * 0.3
    unit.armL.rotation.x = -p * 1.5
    unit.armR.rotation.x = -p * 1.5
    unit.armL.rotation.z = p * 0.6
    unit.armR.rotation.z = -p * 0.6
  }, {
    onComplete: () => {
      // Shield flash particles
      const pos = unit.group.position.clone(); pos.y += 1.2
      vfx.burst(pos, 20, { speed: 1.5, spread: 1.0, up: 0.6, life: 0.6, size: 0.14, color: 0x818cf8 })
      _onDone()
      timer.tween(0.3, p => {
        unit.group.position.y = -0.3 * (1 - p)
        unit.armL.rotation.x = -1.5 * (1 - p)
        unit.armR.rotation.x = -1.5 * (1 - p)
        unit.armL.rotation.z = 0.6 * (1 - p)
        unit.armR.rotation.z = -0.6 * (1 - p)
      })
    }
  })
}

function animHeal(unit: ReturnType<typeof buildUnit>, onDone: () => void) {
  const pos = unit.group.position.clone()
  // Glow + particles rise
  timer.tween(0.5, p => {
    unit.body.position.y = 1.0 + Math.sin(p * Math.PI) * 0.2
    ;(unit.body.material as THREE.MeshStandardMaterial).emissive.setHex(0x22c55e)
    ;(unit.body.material as THREE.MeshStandardMaterial).emissiveIntensity = Math.sin(p * Math.PI) * 1.5
  }, {
    onComplete: () => {
      ;(unit.body.material as THREE.MeshStandardMaterial).emissiveIntensity = 0
      onDone()
    }
  })
  // Rising particles over time
  let acc = 0
  const stream = timer.every(0.05, () => {
    acc += 0.05
    const p = pos.clone()
    p.y += 0.5 + acc * 1.5
    p.x += (Math.random() - 0.5) * 0.8
    p.z += (Math.random() - 0.5) * 0.8
    vfx.burst(p, 2, { speed: 0.3, spread: 0.2, up: 1.5, life: 0.5, size: 0.1, color: 0x22c55e })
    if (acc >= 0.45) stream()
  })
}

function animHit(unit: ReturnType<typeof buildUnit>) {
  const mat = unit.body.material as THREE.MeshStandardMaterial
  mat.emissive.setHex(0xff0000)
  mat.emissiveIntensity = 2
  timer.tween(0.3, p => { mat.emissiveIntensity = 2 * (1 - p) }, {
    onComplete: () => { mat.emissiveIntensity = 0 }
  })
}

// ── Damage resolution ─────────────────────────────────────────────────────
function dealDamage(
  target: ReturnType<typeof createStatBlock>,
  amount: number,
  worldPos?: THREE.Vector3,
): number {
  const block = target.get('block')
  let absorbed = 0
  if (block > 0) {
    absorbed = Math.min(block, amount)
    target.modify('block', -absorbed)
    amount -= absorbed
  }
  if (absorbed > 0 && worldPos) {
    const bpos = worldPos.clone(); bpos.y += 0.4
    showFloatingNumber(bpos, `🛡 ${absorbed}`, '#818cf8')
  }
  if (amount > 0) {
    target.modify('hp', -amount)
    if (worldPos) showFloatingNumber(worldPos, `-${amount}`, '#f87171')
  }
  return amount
}

function dealHeal(
  target: ReturnType<typeof createStatBlock>,
  amount: number,
  worldPos?: THREE.Vector3,
) {
  target.modify('hp', amount)
  if (worldPos) showFloatingNumber(worldPos, `+${amount}`, '#4ade80')
}

function dealBlock(
  target: ReturnType<typeof createStatBlock>,
  amount: number,
  worldPos?: THREE.Vector3,
) {
  target.modify('block', amount)
  if (worldPos) showFloatingNumber(worldPos, `🛡+${amount}`, '#a5b4fc')
}

// ── Play a card ───────────────────────────────────────────────────────────
let _animating = false

function setAnimating(v: boolean) {
  _animating = v
  $endTurn.classList.toggle('disabled', v || !gameState.is('player_turn'))
}

function playCard(card: GameCard) {
  if (_animating || !gameState.is('player_turn')) return
  const def = cards.require(card.cardId)
  if (energy < def.cost) return

  const val = scaledValue(def, card.tier)
  energy -= def.cost
  deck.play(card.id, true)
  setAnimating(true)
  renderHand()

  const targetPos = enemy.group.position.clone()
  targetPos.y += 1

  function done() {
    setAnimating(false)
    updateHUD()
    renderHand()
    checkDeath()
  }

  // Safety: force-clear animation if callback chain breaks
  const safety = timer.after(3.0, () => { if (_animating) done() })

  const enemyHeadPos = enemy.group.position.clone(); enemyHeadPos.y += 2.2
  const playerHeadPos = player.group.position.clone(); playerHeadPos.y += 2.2

  if (def.type === 'attack') {
    const anim = val >= 8 ? animFireball : animStrike
    anim(player, targetPos, () => {
      dealDamage(enemyStats, val, enemyHeadPos)
      shake.addTrauma(0.3)
      animHit(enemy)
      vfx.burst(targetPos, 12, { speed: 1.8, spread: 0.8, up: 0.3, life: 0.4, size: 0.12, color: def.color })
      updateHUD()
      timer.after(0.35, () => { safety.cancel(); done() })
    })
  } else if (def.type === 'defend') {
    animBlock(player, () => {
      dealBlock(playerStats, val, playerHeadPos)
      updateHUD()
      timer.after(0.2, () => { safety.cancel(); done() })
    })
  } else {
    animHeal(player, () => {
      dealHeal(playerStats, val, playerHeadPos)
      updateHUD()
      timer.after(0.2, () => { safety.cancel(); done() })
    })
  }
}

// ── Enemy intent + turn ───────────────────────────────────────────────────
const ENEMY_MOVES = [
  { name: 'Claw',  type: 'attack' as const, value: 5, color: 0xef4444, icon: '⚔️' },
  { name: 'Bite',  type: 'attack' as const, value: 8, color: 0xdc2626, icon: '🦷' },
  { name: 'Guard', type: 'defend' as const, value: 4, color: 0x6366f1, icon: '🛡️' },
]
let enemyNextMove = ENEMY_MOVES[0]

function pickEnemyIntent() {
  enemyNextMove = ENEMY_MOVES[Math.floor(Math.random() * ENEMY_MOVES.length)]
  const label = enemyNextMove.type === 'attack'
    ? `${enemyNextMove.icon} ${enemyNextMove.name} · ${enemyNextMove.value} dmg`
    : `${enemyNextMove.icon} ${enemyNextMove.name} · +${enemyNextMove.value} block`
  $intentText.textContent = label
  $enemyIntent.classList.add('show')
}

function enemyTurn() {
  gameState.set('enemy_turn')
  setAnimating(true)
  $hand.classList.add('dimmed')
  $enemyIntent.classList.remove('show')
  flash('FOE\'S TURN')

  timer.after(0.4, () => {
    const move = enemyNextMove
    const targetPos = player.group.position.clone()
    targetPos.y += 1

    function done() {
      setAnimating(false)
      updateHUD()
      if (!checkDeath()) startPlayerTurn()
    }

    const safety = timer.after(3.0, () => { if (_animating) done() })

    const playerHeadPos = player.group.position.clone(); playerHeadPos.y += 2.2
    const enemyHeadPos  = enemy.group.position.clone();  enemyHeadPos.y += 2.2

    if (move.type === 'attack') {
      const anim = move.value >= 7 ? animFireball : animStrike
      anim(enemy, targetPos, () => {
        dealDamage(playerStats, move.value, playerHeadPos)
        shake.addTrauma(0.35)
        animHit(player)
        vfx.burst(targetPos, 10, { speed: 1.5, spread: 0.7, up: 0.3, life: 0.4, size: 0.11, color: move.color })
        flash(`${move.name}!`, 0.6)
        updateHUD()
        timer.after(0.5, () => { safety.cancel(); done() })
      })
    } else {
      animBlock(enemy, () => {
        dealBlock(enemyStats, move.value, enemyHeadPos)
        flash(`${move.name}!`, 0.6)
        updateHUD()
        timer.after(0.3, () => { safety.cancel(); done() })
      })
    }
  })
}

// ── Turn flow ─────────────────────────────────────────────────────────────
function startPlayerTurn() {
  turnCount++
  energy = MAX_ENERGY
  playerStats.set('block', 0)

  // Held cards stay in hand; discard the rest, then draw to fill up to 4
  const handSnapshot = [...deck.hand]
  for (const c of handSnapshot) {
    if (!heldIds.has(c.id)) deck.discard(c.id)
  }
  // heldIds cards are still in deck.hand; draw fills remaining slots
  const heldCount = deck.hand.length
  const slots = Math.max(0, 4 - heldCount + bonusDraw)
  bonusDraw = 0
  if (deck.drawPile.length < slots) deck.reshuffle()
  deck.draw(Math.min(slots, deck.drawPile.length))

  gameState.set('player_turn')
  setAnimating(false)
  $hand.classList.remove('dimmed')
  pickEnemyIntent()
  flash(`TURN ${turnCount}`, 0.6)
  renderHand()
}

$endTurn.addEventListener('click', () => {
  if (!gameState.is('player_turn') || _animating) return
  $endTurn.classList.add('disabled')

  // Bank leftover AP as bonus draw cards (cap at 2)
  bonusDraw = Math.min(energy, 2)
  if (bonusDraw > 0) flash(`+${bonusDraw} draw bonus!`, 0.7)

  $hand.innerHTML = ''
  $apBonus.classList.remove('show')
  enemyTurn()
})

// ── Death check ───────────────────────────────────────────────────────────
function checkDeath(): boolean {
  if (enemyStats.get('hp') <= 0) {
    gameState.set('game_over')
    $goTitle.textContent = 'VICTORY'
    $goTitle.style.color = '#22d3ee'
    $goSub.textContent = `Won in ${turnCount} turns`
    $gameOver.classList.add('show')
    return true
  }
  if (playerStats.get('hp') <= 0) {
    gameState.set('game_over')
    $goTitle.textContent = 'DEFEATED'
    $goTitle.style.color = '#ef4444'
    $goSub.textContent = 'Better luck next time'
    $gameOver.classList.add('show')
    return true
  }
  return false
}

// ── Restart ───────────────────────────────────────────────────────────────
$goRestart.addEventListener('click', () => {
  $gameOver.classList.remove('show')
  playerStats.set('hp', playerStats.getMax('hp')!)
  playerStats.set('block', 0)
  enemyStats.set('hp', enemyStats.getMax('hp')!)
  enemyStats.set('block', 0)
  energy = MAX_ENERGY
  turnCount = 0
  bonusDraw = 0
  heldIds.clear()
  deck.reset()
  deck.shuffle()
  startPlayerTurn()
})

// ── Idle animations ───────────────────────────────────────────────────────
function idleBob(unit: ReturnType<typeof buildUnit>, t: number, offset: number) {
  if (_animating) return
  unit.body.position.y = 1.0 + Math.sin(t * 2 + offset) * 0.04
  unit.head.position.y = 1.85 + Math.sin(t * 2 + offset) * 0.04
  unit.armL.rotation.x = Math.sin(t * 1.5 + offset) * 0.15
  unit.armR.rotation.x = Math.sin(t * 1.5 + offset + 1) * 0.15
}

// ── Render loop ───────────────────────────────────────────────────────────
let prev = performance.now()

function frame() {
  requestAnimationFrame(frame)
  const now = performance.now()
  const dt = Math.min((now - prev) / 1000, 0.1)
  prev = now

  const t = now / 1000

  timer.update(dt)
  vfx.update(dt)
  shake.update(dt)
  debug.update(dt)

  // Idle bob
  idleBob(player, t, 0)
  idleBob(enemy, t, 2)

  // Subtle rim light pulse
  rim.intensity = 2 + Math.sin(t * 0.8) * 0.5

  renderer.render(scene, camera)
}

requestAnimationFrame(frame)

// ── Debug access ──────────────────────────────────────────────────────────
;(window as any).card3d = {
  get animating() { return _animating },
  get state() { return gameState.get() },
  get energy() { return energy },
  deck, playerStats, enemyStats, gameState, cards, timer, vfx, shake,
  playCard, renderHand, updateHUD, doMerge, findMergeTarget, scaledValue,
  toggleHold, heldIds, bonusDraw: () => bonusDraw,
}

// ── Kick off ──────────────────────────────────────────────────────────────
startPlayerTurn()
