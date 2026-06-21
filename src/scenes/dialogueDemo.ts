import * as THREE from 'three'
import { createDialogueRunner, createDialogueBox, createPortraitStore } from '../engine/index.js'
import type { DialogueConversation } from '../engine/index.js'
import type { DemoCtx } from './types.js'

const OFFSET_X = 900

export function createDialogueScene(ctx: DemoCtx) {
  const group = new THREE.Group()
  group.position.set(OFFSET_X, 0, 0)
  let folder: any = null
  let _active = false

  // Floor
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 16),
    new THREE.MeshStandardMaterial({ color: 0x1a1d2e, roughness: 0.95 })
  )
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true
  group.add(floor)

  // NPC figure: body + head
  const npcBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.38, 0.38, 1.4, 16),
    new THREE.MeshStandardMaterial({ color: 0x3a7fbf, emissive: 0x2255aa, emissiveIntensity: 1.2, roughness: 0.5, metalness: 0.3 })
  )
  npcBody.position.set(0, 0.7, 0); npcBody.castShadow = true; group.add(npcBody)

  const npcHead = new THREE.Mesh(
    new THREE.SphereGeometry(0.3, 16, 12),
    new THREE.MeshStandardMaterial({ color: 0x4a9fcf, emissive: 0x2266bb, emissiveIntensity: 1.0, roughness: 0.4, metalness: 0.2 })
  )
  npcHead.position.set(0, 1.65, 0); npcHead.castShadow = true; group.add(npcHead)

  // Glowing interaction ring
  const npcRing = new THREE.Mesh(
    new THREE.RingGeometry(0.7, 0.9, 32),
    new THREE.MeshBasicMaterial({ color: 0x66ccff, side: THREE.DoubleSide, transparent: true, opacity: 0.45 })
  )
  npcRing.rotation.x = -Math.PI / 2; npcRing.position.y = 0.03; group.add(npcRing)

  // Player figure
  const playerBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.32, 1.3, 14),
    new THREE.MeshStandardMaterial({ color: 0x2aaa5a, emissive: 0x116633, emissiveIntensity: 1.1, roughness: 0.5 })
  )
  playerBody.position.set(0, 0.65, 3.5); playerBody.castShadow = true; group.add(playerBody)

  const playerHead = new THREE.Mesh(
    new THREE.SphereGeometry(0.26, 14, 10),
    new THREE.MeshStandardMaterial({ color: 0x3acc7a, emissive: 0x116633, emissiveIntensity: 0.9, roughness: 0.4 })
  )
  playerHead.position.set(0, 1.55, 3.5); playerHead.castShadow = true; group.add(playerHead)

  // Camera cut helpers — each "shot" is defined by eye pos + look target (world-space)
  function cut(shot: 'wide' | 'npc' | 'player' | 'over') {
    if      (shot === 'wide')   ctx.zoom.setDemo(OFFSET_X,     4.0,  8.0, OFFSET_X,      0.5, 0)
    else if (shot === 'npc')    ctx.zoom.setDemo(OFFSET_X + 2, 2.2,  5.5, OFFSET_X - 0.4, 1.5, 0)
    else if (shot === 'player') ctx.zoom.setDemo(OFFSET_X - 2, 2.0, -0.5, OFFSET_X + 0.3, 1.2, 3.5)
    else if (shot === 'over')   ctx.zoom.setDemo(OFFSET_X + 4, 3.5,  2.5, OFFSET_X,      0.8, 1.5)
  }

  // Dialogue system
  const runner   = createDialogueRunner<Record<string, never>>()
  const portraits = createPortraitStore()
  portraits.autoCanvas('Warden Hayes', '#2a5f8f', 'WH')
  portraits.autoCanvas('Unit-07', '#1a7a4a', 'U7')
  const box = createDialogueBox(runner, { typewriterSpeed: 40, portraits })

  const conv: DialogueConversation = {
    id: 'demo-01',
    start: 'open',
    nodes: [
      {
        id: 'open', speaker: 'Warden Hayes',
        onEnter: () => cut('wide'),
        text: 'I need answers, Unit 07. Three fuel cells are missing from Bay 9.',
        choices: [
          { label: 'I know nothing about that.', next: 'deny',   setFlag: 'denied' },
          { label: 'What time was this?',         next: 'alibi',  setFlag: 'asked-time' },
          { label: '[Stay silent.]',              next: 'silent', once: true },
        ],
      },
      {
        id: 'deny', speaker: 'Warden Hayes',
        onEnter: () => cut('npc'),
        text: (_, f) => f.has('asked-time')
          ? 'You asked about the time — then claim ignorance? That\'s suspicious, Unit.'
          : 'That\'s what they all say. We have camera anomalies during your patrol cycle.',
        choices: [
          { label: 'My cycle was altered last minute.', next: 'altered', setFlag: 'claimed-alteration' },
          { label: 'I want to see those logs.',         next: 'logs' },
        ],
      },
      {
        id: 'alibi', speaker: 'Warden Hayes',
        onEnter: () => cut('npc'),
        text: '03:00 hours. Section 7 cameras flickered for eleven minutes. Your route passes Bay 9 at 03:04.',
        choices: [
          { label: 'I was running a diagnostic loop.',  next: 'diagnostic', setFlag: 'gave-alibi' },
          { label: 'Someone must have cloned my tag.', next: 'cloned-tag' },
        ],
      },
      {
        id: 'silent', speaker: 'Warden Hayes',
        onEnter: () => cut('over'),
        text: 'Silence noted. That\'s a choice. It goes in the log either way.',
        next: 'continue',
      },
      {
        id: 'altered', speaker: 'Warden Hayes',
        onEnter: () => cut('npc'),
        text: (_, f) => f.has('gave-alibi')
          ? 'An altered cycle AND a diagnostic loop. You\'ve got your story straight, at least.'
          : 'Patrol routes don\'t change without authorisation on file. I checked.',
        next: 'continue',
      },
      {
        id: 'logs', speaker: 'Warden Hayes',
        onEnter: () => cut('player'),
        text: 'You\'ll see them when I decide you need to. Not before.',
        next: 'continue',
      },
      {
        id: 'diagnostic', speaker: 'Warden Hayes',
        onEnter: () => cut('npc'),
        text: 'Diagnostic logs can be forged. But I\'ll pull the system records. If they match, we\'re done here.',
        next: 'continue',
      },
      {
        id: 'cloned-tag', speaker: 'Warden Hayes',
        onEnter: () => cut('npc'),
        text: 'Tag cloning requires facility-level access. Which narrows it down considerably.',
        next: 'continue',
      },
      {
        id: 'continue', speaker: 'Warden Hayes',
        onEnter: () => cut('wide'),
        text: (_, f) => f.has('claimed-alteration') || f.has('gave-alibi')
          ? 'This conversation isn\'t over. But it\'s a start. Dismissed.'
          : 'This conversation isn\'t over, Unit 07. Stay available.',
      },
    ],
  }

  runner.on('end', () => {
    ctx.toast('Conversation ended — click Talk to restart')
    ;(npcRing.material as THREE.MeshBasicMaterial).opacity = 0.45
    cut('wide')
  })
  runner.on('node', () => {
    ;(npcRing.material as THREE.MeshBasicMaterial).opacity = 0.9
  })

  let _ringPulse = 0

  // ── Environment geometry ─────────────────────────────────────────────────

  const wallMat = new THREE.MeshStandardMaterial({ color: 0x2a3050, roughness: 0.95 })

  // 1. Back wall
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(14, 5, 0.4), wallMat)
  backWall.position.set(0, 2.5, -5.5)
  backWall.receiveShadow = true; backWall.castShadow = true
  group.add(backWall)

  // 2. Side walls
  const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.4, 5, 11), wallMat)
  leftWall.position.set(-7, 2.5, -1.5)
  leftWall.receiveShadow = true; leftWall.castShadow = true
  group.add(leftWall)

  const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.4, 5, 11), wallMat)
  rightWall.position.set(7, 2.5, -1.5)
  rightWall.receiveShadow = true; rightWall.castShadow = true
  group.add(rightWall)

  // 3. Ceiling (high enough that camera at y=4 is safely below it)
  const ceiling = new THREE.Mesh(new THREE.BoxGeometry(14.4, 0.3, 12), wallMat)
  ceiling.position.set(0, 5.15, -1.5)
  group.add(ceiling)

  // 4. Prison window
  const windowFrameMat = new THREE.MeshStandardMaterial({ color: 0x060810 })
  const windowFrame = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.2, 0.5), windowFrameMat)
  windowFrame.position.set(0, 3.4, -5.4)
  group.add(windowFrame)

  const barMat = new THREE.MeshStandardMaterial({ color: 0x2a3040, metalness: 0.7, roughness: 0.4 })
  const barXPositions = [-0.9, -0.3, 0.3, 0.9]
  for (const bx of barXPositions) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.8, 0.35), barMat)
    bar.position.set(bx, 3.4, -5.2)
    bar.castShadow = true
    group.add(bar)
  }

  const windowGlow = new THREE.Mesh(
    new THREE.BoxGeometry(2.6, 2, 0.05),
    new THREE.MeshStandardMaterial({ color: 0x1a2a3a, emissive: 0x1a3355, emissiveIntensity: 0.5 })
  )
  windowGlow.position.set(0, 3.4, -5.65)
  group.add(windowGlow)

  // 5. Interrogation table
  const tableMat = new THREE.MeshStandardMaterial({ color: 0x1c1410, roughness: 0.7, metalness: 0.2 })
  const tableTop = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.09, 1.0), tableMat)
  tableTop.position.set(0, 0.85, 1.6)
  tableTop.castShadow = true; tableTop.receiveShadow = true
  group.add(tableTop)

  const legOffsets = [-0.85, 0.85]
  for (const lx of legOffsets) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.85, 0.1), tableMat)
    leg.position.set(lx, 0.425, 1.6)
    leg.castShadow = true
    group.add(leg)
  }

  // 6. Overhead lamp
  const shadeMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, side: THREE.DoubleSide })
  const lampShade = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.5, 0.3, 8, 1, true), shadeMat)
  lampShade.position.set(0, 4.6, 0.8)
  group.add(lampShade)

  const wireMat = new THREE.MeshStandardMaterial({ color: 0x111111 })
  const lampWire = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.8, 0.04), wireMat)
  lampWire.position.set(0, 4.95, 0.8)
  group.add(lampWire)

  const lampLight = new THREE.PointLight(0xffdd99, 12, 16, 1.5)
  lampLight.position.set(0, 4.2, 0.8)
  group.add(lampLight)

  const fillLight = new THREE.PointLight(0x5577aa, 4.0, 22)
  fillLight.position.set(0, 3, 4)
  group.add(fillLight)

  // 7. Floor drain grate
  const grateMat = new THREE.MeshStandardMaterial({ color: 0x1a1a22, metalness: 0.6 })
  const drain = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.02, 12), grateMat)
  drain.position.set(3, 0.01, 3)
  group.add(drain)

  // ── End environment geometry ─────────────────────────────────────────────

  return {
    enter() {
      ctx.scene.add(group)
      _active = true

      ctx.zoom.setDemo(OFFSET_X, 4, 8, OFFSET_X, 0.5, 0)

      folder = ctx.gui.addFolder('Dialogue Demo')
      folder.add({ talk() { runner.start(conv, {}); ctx.toast('Conversation started') } }, 'talk').name('Talk to Warden Hayes')
      folder.add({ reset() { runner.end(); runner.setFlags([]) } }, 'reset').name('Reset (clear flags)')
      folder.add({ skip() { box.complete() } }, 'skip').name('Skip typewriter')
      folder.add({ back: () => ctx.scenes.go('menu') }, 'back').name('← Back to menu')
    },
    update(_t: number, dt: number) {
      if (!_active) return
      _ringPulse += dt * 2
      ;(npcRing.material as THREE.MeshBasicMaterial).opacity = 0.3 + Math.sin(_ringPulse) * 0.15
    },
    exit() {
      ctx.zoom.unfreeze()
      _active = false
      runner.end()
      ctx.scene.remove(group)
      folder?.destroy(); folder = null
    },
  }
}
