import * as THREE from 'three'
import {
  createStatBlock, createStatusEffectSet, createAbilitySet, createTurnManager,
} from '../engine/index.js'
import type { StatusEffectDef } from '../engine/index.js'
import type { DemoCtx } from './types.js'

const OFFSET_X = 600

export function createCombatScene(ctx: DemoCtx) {
  const group = new THREE.Group()
  group.position.set(OFFSET_X, 0, 0)
  let folder: any = null
  let frameOff: (() => void) | null = null
  let _active = false

  // Floor
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(20, 20),
    new THREE.MeshStandardMaterial({ color: 0x1a0e00, roughness: 0.9 })
  )
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true
  group.add(floor)

  // --- ENVIRONMENT GEOMETRY & LIGHTING ---

  // 1. Raised central platform
  const platform = new THREE.Mesh(
    new THREE.CylinderGeometry(7, 7.5, 0.35, 8),
    new THREE.MeshStandardMaterial({ color: 0x280e00, roughness: 0.85, metalness: 0.15 })
  )
  platform.position.set(0, 0.175, 0)
  platform.receiveShadow = true
  group.add(platform)

  // 2. Four corner pillars
  const pillarPositions: [number, number][] = [[-7, -7], [-7, 7], [7, -7], [7, 7]]
  const pillarShaftMat = new THREE.MeshStandardMaterial({ color: 0x3a1a00, roughness: 0.95 })
  const pillarCapMat   = new THREE.MeshStandardMaterial({ color: 0x4a2200, roughness: 0.95 })
  for (const [px, pz] of pillarPositions) {
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.3, 0.38, 5.5, 8),
      pillarShaftMat
    )
    shaft.position.set(px, 2.75, pz)
    shaft.castShadow = true
    group.add(shaft)

    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 0.3, 0.4, 8),
      pillarCapMat
    )
    cap.position.set(px, 5.7, pz)
    cap.castShadow = true
    group.add(cap)
  }

  // 3. Team lighting
  const blueLight = new THREE.PointLight(0x2244ff, 5.0, 18, 1.5)
  blueLight.position.set(-8, 3, 0)
  group.add(blueLight)

  const redLight = new THREE.PointLight(0xff2211, 5.0, 18, 1.5)
  redLight.position.set(8, 3, 0)
  group.add(redLight)

  // 4. Gallery walls (perimeter audience suggestion)
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x1e0a00, roughness: 0.9 })

  // Front wall (positive Z)
  const wallFront = new THREE.Mesh(new THREE.BoxGeometry(18, 1.2, 0.5), wallMat)
  wallFront.position.set(0, 0.6, 9)
  wallFront.receiveShadow = true
  group.add(wallFront)

  // Back wall (negative Z)
  const wallBack = new THREE.Mesh(new THREE.BoxGeometry(18, 1.2, 0.5), wallMat)
  wallBack.position.set(0, 0.6, -9)
  wallBack.receiveShadow = true
  group.add(wallBack)

  // Left wall (negative X)
  const wallLeft = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.2, 18), wallMat)
  wallLeft.position.set(-9, 0.6, 0)
  wallLeft.receiveShadow = true
  group.add(wallLeft)

  // Right wall (positive X)
  const wallRight = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.2, 18), wallMat)
  wallRight.position.set(9, 0.6, 0)
  wallRight.receiveShadow = true
  group.add(wallRight)

  // 5. Dividing center line
  const centerLine = new THREE.Mesh(
    new THREE.BoxGeometry(0.06, 0.02, 12),
    new THREE.MeshStandardMaterial({ color: 0x333333, emissive: new THREE.Color(0x888888), emissiveIntensity: 0.3 })
  )
  centerLine.position.set(0, 0.36, 0)
  group.add(centerLine)

  // 6. Overhead ambient glow
  const overheadLight = new THREE.PointLight(0xffddaa, 5.0, 22)
  overheadLight.position.set(0, 8, 0)
  group.add(overheadLight)

  // --- END ENVIRONMENT ---

  // Player (blue cylinder) — raised to sit on platform (0.9 + 0.35)
  const playerMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.5, 0.5, 1.8, 16),
    new THREE.MeshStandardMaterial({ color: 0x111122, emissive: 0x3366ff, emissiveIntensity: 0.8, roughness: 0.4, metalness: 0.3 })
  )
  playerMesh.position.set(-3, 0.9 + 0.35, 0); playerMesh.castShadow = true
  group.add(playerMesh)

  // Enemy (red cylinder) — raised to sit on platform (0.9 + 0.35)
  const enemyMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.5, 0.5, 1.8, 16),
    new THREE.MeshStandardMaterial({ color: 0x221100, emissive: 0xff3322, emissiveIntensity: 0.8, roughness: 0.4, metalness: 0.3 })
  )
  enemyMesh.position.set(3, 0.9 + 0.35, 0); enemyMesh.castShadow = true
  group.add(enemyMesh)

  // Labels (floating text via HUD markers) — hidden until entered
  const playerLabel = ctx.hud.marker(new THREE.Vector3(OFFSET_X - 3, 2.4 + 0.35, 0), { html: 'Player', offsetY: 0 })
  const enemyLabel  = ctx.hud.marker(new THREE.Vector3(OFFSET_X + 3, 2.4 + 0.35, 0), { html: 'Enemy',  offsetY: 0 })
  playerLabel.hide(); enemyLabel.hide()

  // Floating damage numbers — 4-slot pool, world-anchored HUD markers
  const _dmgPool = Array.from({ length: 4 }, () => {
    const pos = new THREE.Vector3()
    const m = ctx.hud.marker(pos, { html: '', offsetY: 0 })
    m.hide()
    return { pos, m, free: true, baseY: 0 }
  })

  const _wp = new THREE.Vector3()
  function popDamage(mesh: THREE.Mesh, text: string, color: string) {
    const slot = _dmgPool.find(s => s.free)
    if (!slot) return
    mesh.getWorldPosition(_wp)
    slot.free = false
    slot.baseY = _wp.y + 1.5
    slot.pos.set(_wp.x, slot.baseY, _wp.z)
    slot.m.setTarget(slot.pos)
    slot.m.set(`<span style="color:${color};font-weight:bold;font-size:15px;text-shadow:0 1px 3px #000">${text}</span>`)
    slot.m.show()
    ctx.timer.tween(0.9, p => {
      slot.pos.y = slot.baseY + p * 1.4
      slot.m.setTarget(slot.pos)
    }, { onComplete: () => { slot.m.hide(); slot.free = true } })
  }

  // HP bars — hidden until the scene is entered
  const playerBar = ctx.hud.bar({ anchor: 'bottom-left', x: 20, y: 60, width: 180, label: 'Player HP', color: '#4466ff' })
  const enemyBar  = ctx.hud.bar({ anchor: 'bottom-right', x: 20, y: 60, width: 180, label: 'Enemy HP', color: '#ff4433' })
  const turnLabel = ctx.hud.text({ anchor: 'top-center', y: 100, style: 'font:12px monospace;color:#aabbff;background:rgba(0,0,0,.5);padding:4px 10px;border-radius:4px' })
  playerBar.hide(); enemyBar.hide(); turnLabel.hide()

  // Stat blocks
  const playerStats = createStatBlock({ hp: { base: 100, max: 100, regen: 0 }, mp: { base: 50, max: 50, regen: 0 }, atk: { base: 18 }, def: { base: 5 } })
  const enemyStats  = createStatBlock({ hp: { base: 80,  max: 80,  regen: 0 }, mp: { base: 20, max: 20, regen: 0 }, atk: { base: 12 }, def: { base: 3 } })

  // Status effects
  const fx = createStatusEffectSet()
  const BURN: StatusEffectDef  = { id: 'burn',   name: 'Burn',   duration: 5, maxStacks: 3, tickInterval: 1, onApply(s) { s.debuff('def', 'burn', 2) }, onRemove(s) { s.clearBuff('def', 'burn') }, onTick(s, k) { s.modify('hp', -2 * k) } }
  const SHIELD: StatusEffectDef = { id: 'shield', name: 'Shield', duration: 8, onApply(s) { s.buff('def', 'shield', 8) }, onRemove(s) { s.clearBuff('def', 'shield') } }
  const HASTE: StatusEffectDef  = { id: 'haste',  name: 'Haste',  duration: 6, onApply(s) { s.buff('atk', 'haste', 6) }, onRemove(s) { s.clearBuff('atk', 'haste') } }
  const STUN: StatusEffectDef   = { id: 'stun',   name: 'Stun',   duration: 2, onApply(s) { s.debuff('atk', 'stun', 999) }, onRemove(s) { s.clearBuff('atk', 'stun') } }

  fx.on('apply',  e => ctx.toast(`+ ${e.def.name}`))
  fx.on('expire', e => ctx.toast(`${e.def.name} expired`))

  // Abilities
  const abilities = createAbilitySet()
  abilities.add({ id: 'strike', name: 'Strike', cooldown: 1.5, use() { const dmg = Math.max(1, playerStats.get('atk') - enemyStats.get('def')); enemyStats.modify('hp', -dmg); popDamage(enemyMesh, `−${dmg}`, '#ff6655'); updateBars() } })
  abilities.add({ id: 'heal',   name: 'Heal',   cooldown: 8,   use() { playerStats.modify('hp', 35); popDamage(playerMesh, '+35', '#44ff88'); updateBars() } })
  abilities.add({ id: 'blast',  name: 'Blast',  cooldown: 4,   charges: 3, use() { enemyStats.modify('hp', -28); popDamage(enemyMesh, '−28 💥', '#ff3300'); updateBars() } })

  // Turn manager
  const turns = createTurnManager({
    actors: [{ id: 'player', team: 'heroes' }, { id: 'enemy', team: 'foes' }],
    phases: ['action', 'end'],
  })
  turns.on('turnStart', s => {
    turnLabel.show()
    turnLabel.set(`${s.actor.id.toUpperCase()} — ${s.phase}`)
    if (s.actor.id === 'enemy') ctx.timer.after(0.8, () => { enemyTurn(); turns.advance() })
  })
  turns.on('phaseChange', s => {
    turnLabel.set(`${s.actor.id.toUpperCase()} — ${s.phase}`)
    if (s.actor.id === 'enemy') ctx.timer.after(0.8, () => turns.advance())
  })

  function enemyTurn() {
    const dmg = Math.max(1, enemyStats.get('atk') - playerStats.get('def'))
    playerStats.modify('hp', -dmg)
    ctx.shake.addTrauma(0.3)
    popDamage(playerMesh, `−${dmg}`, '#ff4444')
    updateBars()
  }

  function updateBars() {
    playerBar.set(playerStats.get('hp') / playerStats.getMax('hp'))
    enemyBar.set(enemyStats.get('hp') / enemyStats.getMax('hp'))
  }

  // Flash mesh on damage
  playerStats.on('depleted', 'hp', () => { ctx.toast('☠ Player KO!'); playerMesh.visible = false })
  enemyStats.on('depleted', 'hp', () => { ctx.toast('🏆 Enemy KO!'); enemyMesh.visible = false })

  function _aura(mesh: THREE.Mesh, colorHex: number) {
    const mat = mesh.material as THREE.MeshStandardMaterial
    const orig = mat.emissiveIntensity
    mat.emissive.setHex(colorHex); mat.emissiveIntensity = 1
    ctx.timer.after(0.25, () => { mat.emissive.setHex(0x000000); mat.emissiveIntensity = orig })
  }

  return {
    enter() {
      ctx.scene.add(group)
      _active = true
      ctx.shake.reset()

      // Reset state
      playerStats.restore('hp'); playerStats.restore('mp')
      enemyStats.restore('hp'); enemyStats.restore('mp')
      playerMesh.visible = true; enemyMesh.visible = true
      playerLabel.show(); enemyLabel.show()
      playerBar.show(); enemyBar.show()
      updateBars()

      ctx.zoom.setDemo(OFFSET_X, 4, 12, OFFSET_X, 1.25, 0)

      folder = ctx.gui.addFolder('Combat Demo')
      folder.add({ strike() { abilities.use('strike') } }, 'strike').name('Strike (1.5s cd)')
      folder.add({ heal()   { abilities.use('heal')   } }, 'heal').name('Heal (8s cd)')
      folder.add({ blast()  { abilities.use('blast')  } }, 'blast').name('Blast ×3 charges (4s cd)')
      folder.add({ burn()   { fx.apply(BURN,   playerStats); _aura(playerMesh, 0xff3300) } }, 'burn').name('Apply Burn to player')
      folder.add({ shield() { fx.apply(SHIELD, playerStats); _aura(playerMesh, 0x3388ff) } }, 'shield').name('Apply Shield to player')
      folder.add({ haste()  { fx.apply(HASTE,  playerStats); _aura(playerMesh, 0xffff00) } }, 'haste').name('Apply Haste to player')
      folder.add({ stun()   { fx.apply(STUN,   enemyStats);  _aura(enemyMesh,  0x8844ff) } }, 'stun').name('Stun enemy')
      folder.add({ startTurns() { turns.start(); ctx.toast('Combat started!') } }, 'startTurns').name('Start turn combat')
      folder.add({ advance() { turns.advance() } }, 'advance').name('Player: End turn')
      folder.add({ reset() {
        turns.stop(); turnLabel.hide()
        playerStats.restore('hp'); playerStats.restore('mp')
        enemyStats.restore('hp'); enemyStats.restore('mp')
        fx.clear(playerStats); fx.clear(enemyStats)
        playerMesh.visible = true; enemyMesh.visible = true
        updateBars(); ctx.toast('Combat reset')
      } }, 'reset').name('Reset')
      folder.add({ back: () => ctx.scenes.go('menu') }, 'back').name('← Back to menu')

      frameOff = ctx.loop.onFrame((_t: number, dt: number) => {
        if (!_active) return
        abilities.update(dt)
        fx.update(dt)
      })
    },
    exit() {
      ctx.zoom.unfreeze()
      _active = false
      turns.stop()
      playerLabel.hide(); enemyLabel.hide()
      playerBar.hide(); enemyBar.hide(); turnLabel.hide()
      ctx.scene.remove(group)
      folder?.destroy(); folder = null
      frameOff?.(); frameOff = null
    },
  }
}
