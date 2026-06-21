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
    new THREE.MeshStandardMaterial({ color: 0x0d0e18, roughness: 0.95 })
  )
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true
  group.add(floor)

  // NPC figure: body + head
  const npcBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.38, 0.38, 1.4, 16),
    new THREE.MeshStandardMaterial({ color: 0x2a5f8f, roughness: 0.5, metalness: 0.3 })
  )
  npcBody.position.set(0, 0.7, 0); npcBody.castShadow = true; group.add(npcBody)

  const npcHead = new THREE.Mesh(
    new THREE.SphereGeometry(0.3, 16, 12),
    new THREE.MeshStandardMaterial({ color: 0x3a7faf, roughness: 0.4, metalness: 0.2 })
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
    new THREE.MeshStandardMaterial({ color: 0x1a7a4a, roughness: 0.5 })
  )
  playerBody.position.set(0, 0.65, 3.5); playerBody.castShadow = true; group.add(playerBody)

  const playerHead = new THREE.Mesh(
    new THREE.SphereGeometry(0.26, 14, 10),
    new THREE.MeshStandardMaterial({ color: 0x2a9a5a, roughness: 0.4 })
  )
  playerHead.position.set(0, 1.55, 3.5); playerHead.castShadow = true; group.add(playerHead)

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
        text: 'I need answers, Unit 07. Three fuel cells are missing from Bay 9.',
        choices: [
          { label: 'I know nothing about that.', next: 'deny',   setFlag: 'denied' },
          { label: 'What time was this?',         next: 'alibi',  setFlag: 'asked-time' },
          { label: '[Stay silent.]',              next: 'silent', once: true },
        ],
      },
      {
        id: 'deny', speaker: 'Warden Hayes',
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
        text: '03:00 hours. Section 7 cameras flickered for eleven minutes. Your route passes Bay 9 at 03:04.',
        choices: [
          { label: 'I was running a diagnostic loop.',  next: 'diagnostic', setFlag: 'gave-alibi' },
          { label: 'Someone must have cloned my tag.', next: 'cloned-tag' },
        ],
      },
      {
        id: 'silent', speaker: 'Warden Hayes',
        text: 'Silence noted. That\'s a choice. It goes in the log either way.',
        next: 'continue',
      },
      {
        id: 'altered', speaker: 'Warden Hayes',
        text: (_, f) => f.has('gave-alibi')
          ? 'An altered cycle AND a diagnostic loop. You\'ve got your story straight, at least.'
          : 'Patrol routes don\'t change without authorisation on file. I checked.',
        next: 'continue',
      },
      {
        id: 'logs', speaker: 'Warden Hayes',
        text: 'You\'ll see them when I decide you need to. Not before.',
        next: 'continue',
      },
      {
        id: 'diagnostic', speaker: 'Warden Hayes',
        text: 'Diagnostic logs can be forged. But I\'ll pull the system records. If they match, we\'re done here.',
        next: 'continue',
      },
      {
        id: 'cloned-tag', speaker: 'Warden Hayes',
        text: 'Tag cloning requires facility-level access. Which narrows it down considerably.',
        next: 'continue',
      },
      {
        id: 'continue', speaker: 'Warden Hayes',
        text: (_, f) => f.has('claimed-alteration') || f.has('gave-alibi')
          ? 'This conversation isn\'t over. But it\'s a start. Dismissed.'
          : 'This conversation isn\'t over, Unit 07. Stay available.',
      },
    ],
  }

  runner.on('end', () => {
    ctx.toast('Conversation ended — click Talk to restart')
    ;(npcRing.material as THREE.MeshBasicMaterial).opacity = 0.45
  })
  runner.on('node', () => {
    ;(npcRing.material as THREE.MeshBasicMaterial).opacity = 0.9
  })

  let _ringPulse = 0

  return {
    enter() {
      ctx.scene.add(group)
      _active = true

      ctx.camera.position.set(OFFSET_X, 4, 8)
      ctx.zoom.freeze()
      ctx.camera.lookAt(OFFSET_X, 1, 2)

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
