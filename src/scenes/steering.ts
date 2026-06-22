import * as THREE from 'three'
import { createSteeringAgent } from '../engine/index.js'
import type { DemoCtx } from './types.js'

const OFFSET_X = 300

export function createSteeringScene(ctx: DemoCtx) {
  const group = new THREE.Group()
  group.position.set(OFFSET_X, 0, 0)
  let folder: any = null
  let frameOff: (() => void) | null = null

  // Floor
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(30, 30),
    new THREE.MeshStandardMaterial({ color: 0x101820, roughness: 0.9 })
  )
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  group.add(floor)
  group.add(new THREE.GridHelper(30, 30, 0x1a2840, 0x1a2840))

  // --- Visual Environment: AI Testing Grounds ---

  // 1. Perimeter arena walls (4 sides, height 1.5, thickness 0.4)
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x0d1525, roughness: 0.9, metalness: 0.2 })
  // North wall (Z = -15)
  const wallN = new THREE.Mesh(new THREE.BoxGeometry(30, 1.5, 0.4), wallMat)
  wallN.position.set(0, 0.75, -15)
  wallN.receiveShadow = true
  wallN.castShadow = true
  group.add(wallN)
  // South wall (Z = +15)
  const wallS = new THREE.Mesh(new THREE.BoxGeometry(30, 1.5, 0.4), wallMat)
  wallS.position.set(0, 0.75, 15)
  wallS.receiveShadow = true
  wallS.castShadow = true
  group.add(wallS)
  // East wall (X = +15)
  const wallE = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.5, 30), wallMat)
  wallE.position.set(15, 0.75, 0)
  wallE.receiveShadow = true
  wallE.castShadow = true
  group.add(wallE)
  // West wall (X = -15)
  const wallW = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.5, 30), wallMat)
  wallW.position.set(-15, 0.75, 0)
  wallW.receiveShadow = true
  wallW.castShadow = true
  group.add(wallW)

  // 2. Concentric floor ring inlays (radii 4, 8, 12; ring width 0.12)
  const ringMat = new THREE.MeshStandardMaterial({
    color: 0x0033aa,
    emissive: 0x0044ff,
    emissiveIntensity: 0.4,
    side: THREE.DoubleSide,
  })
  for (const r of [4, 8, 12]) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.06, r + 0.06, 64), ringMat)
    ring.rotation.x = -Math.PI / 2
    ring.position.y = 0.02
    group.add(ring)
  }

  // 3. 4 corner light towers (±13, ±13)
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x1a2a40, metalness: 0.8, roughness: 0.3 })
  const corners: [number, number][] = [
    [-13, -13], [13, -13], [13, 13], [-13, 13],
  ]
  for (const [cx, cz] of corners) {
    // Pole
    const pole = new THREE.Mesh(new THREE.BoxGeometry(0.18, 4, 0.18), poleMat)
    pole.position.set(cx, 2, cz)
    pole.castShadow = true
    group.add(pole)
    // Point light at top
    const light = new THREE.PointLight(0x4488ff, 1.8, 28, 1.5)
    light.position.set(cx, 4.2, cz)
    group.add(light)
  }

  // 4. Center target platform (small raised disc)
  const platform = new THREE.Mesh(
    new THREE.CylinderGeometry(0.8, 0.8, 0.06, 32),
    new THREE.MeshStandardMaterial({ color: 0x001133, emissive: 0x002266, emissiveIntensity: 0.6 })
  )
  platform.position.set(0, 0.03, 0)
  group.add(platform)

  // --- End Visual Environment ---

  // 12 agents with distinct colors
  const COLORS = [0x4488ff, 0xff4455, 0x44ff88, 0xffaa22, 0xff44ff,
                  0x44ffff, 0xff8844, 0x88ff44, 0xcc44ff, 0xff6688, 0x44ccff, 0xffcc44]
  type Agent = ReturnType<typeof createSteeringAgent> & { mesh: THREE.Mesh }
  const agents: Agent[] = []
  const COUNT = 12
  const geo = new THREE.SphereGeometry(0.35, 10, 7)

  for (let i = 0; i < COUNT; i++) {
    const a = createSteeringAgent({ maxSpeed: 3.5, maxForce: 9 }) as Agent
    const angle = (i / COUNT) * Math.PI * 2
    a.position.set(Math.cos(angle) * 5, 0, Math.sin(angle) * 5)
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      color: COLORS[i], roughness: 0.35, metalness: 0.25, emissive: COLORS[i], emissiveIntensity: 0.15,
    }))
    mesh.castShadow = true
    group.add(mesh)
    a.mesh = mesh
    agents.push(a)
  }

  // Target ring marker
  const targetPos = new THREE.Vector3(4, 0, 4)
  const targetRing = new THREE.Mesh(
    new THREE.RingGeometry(0.35, 0.55, 24),
    new THREE.MeshBasicMaterial({ color: 0xffdd00, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
  )
  targetRing.rotation.x = -Math.PI / 2
  targetRing.position.copy(targetPos).setY(0.04)
  group.add(targetRing)

  // Evade-from origin marker
  const evadePos = new THREE.Vector3(-4, 0, -4)
  const evadeRing = new THREE.Mesh(
    new THREE.RingGeometry(0.35, 0.55, 24),
    new THREE.MeshBasicMaterial({ color: 0xff3333, side: THREE.DoubleSide, transparent: true, opacity: 0.75 })
  )
  evadeRing.rotation.x = -Math.PI / 2
  evadeRing.position.copy(evadePos).setY(0.04)
  group.add(evadeRing)

  // Leader mesh — agent 0 is the leader in 'leader' mode (larger, gold)
  ;(agents[0].mesh.material as THREE.MeshStandardMaterial).color.setHex(0xffdd00)
  ;(agents[0].mesh.material as THREE.MeshStandardMaterial).emissive.setHex(0xffaa00)
  ;(agents[0].mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.5
  agents[0].mesh.scale.setScalar(1.5)

  const state = { mode: 'wander', speed: 3.5 }
  let _active = false
  const WALL = 13.5

  // Click-to-set-target: raycast against floor
  // Left-click → seek/arrive target (gold ring). Shift+left-click → flee origin (red ring).
  const raycaster = new THREE.Raycaster()
  const _mouse = new THREE.Vector2()
  function _onPointerUp(e: PointerEvent) {
    if (!_active) return
    _mouse.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1)
    raycaster.setFromCamera(_mouse, ctx.camera)
    const hits = raycaster.intersectObject(floor)
    if (!hits.length) return
    const pt = hits[0].point.sub(group.position)
    pt.y = 0
    if (e.shiftKey) {
      evadePos.copy(pt)
      evadeRing.position.copy(pt).setY(0.04)
      ctx.toast('Flee origin moved (shift+click)')
    } else {
      targetPos.copy(pt)
      targetRing.position.copy(pt).setY(0.04)
    }
  }

  return {
    enter() {
      ctx.scene.add(group)
      _active = true
      ctx.renderer.domElement.addEventListener('pointerup', _onPointerUp)

      ctx.zoom.setDemo(OFFSET_X, 16, 0, OFFSET_X, 0, 0)

      folder = ctx.gui.addFolder('Steering Demo')
      folder.add(state, 'mode', {
        'Wander': 'wander', 'Seek': 'seek', 'Flee': 'flee',
        'Arrive': 'arrive', 'Flock': 'flock', 'Leader follow': 'leader',
      }).name('Behavior').onChange((v: string) => {
        ctx.toast(v === 'leader'
          ? 'Gold agent leads — others pursue'
          : v === 'flee'
          ? 'Shift+click floor to move flee origin'
          : 'Click floor to set target')
      })
      folder.add(state, 'speed', 1, 9, 0.5).name('Speed').onChange((v: number) => {
        agents.forEach(a => { (a as any).maxSpeed = v })
      })
      folder.add({ random() {
        targetPos.set((Math.random() - 0.5) * 22, 0, (Math.random() - 0.5) * 22)
        targetRing.position.copy(targetPos).setY(0.04)
      } }, 'random').name('Random seek target')
      folder.add({ resetAgents() {
        agents.forEach((a, i) => {
          const angle = (i / COUNT) * Math.PI * 2
          a.position.set(Math.cos(angle) * 5, 0, Math.sin(angle) * 5)
          ;(a as any).velocity?.set(0, 0, 0)
        })
      } }, 'resetAgents').name('Reset positions')
      folder.add({ back: () => ctx.scenes.go('menu') }, 'back').name('← Back to menu')

      frameOff = ctx.loop.onFrame((_t: number, dt: number) => {
        if (!_active) return

        // Leader wanders freely; others pursue the leader's position
        const leaderPos = agents[0].position

        for (let i = 0; i < agents.length; i++) {
          const a = agents[i]
          if (state.mode === 'wander') {
            a.wander({ radius: 2, distance: 3, jitter: 0.4 })
          } else if (state.mode === 'seek') {
            a.seek(targetPos)
          } else if (state.mode === 'flee') {
            a.flee(evadePos, 8)
          } else if (state.mode === 'arrive') {
            a.arrive(targetPos, 3)
          } else if (state.mode === 'flock') {
            a.flock(agents, { radius: 6, weights: { separate: 1.8, cohesion: 0.9, align: 0.7, wander: 0.25 } })
          } else if (state.mode === 'leader') {
            if (i === 0) a.wander({ radius: 2.5, distance: 4, jitter: 0.5 })
            else         a.arrive(leaderPos, 1.5)
          }
          a.update(dt)

          // Hard-clamp inside arena walls
          a.position.x = Math.max(-WALL, Math.min(WALL, a.position.x))
          a.position.z = Math.max(-WALL, Math.min(WALL, a.position.z))

          a.mesh.position.set(a.position.x, 0.35, a.position.z)
          const v = (a as any).velocity
          if (v && (v.x * v.x + v.z * v.z) > 0.01) {
            a.mesh.rotation.y = Math.atan2(v.x, v.z)
          }
        }
      })
    },
    exit() {
      ctx.zoom.unfreeze()
      _active = false
      ctx.scene.remove(group)
      ctx.renderer.domElement.removeEventListener('pointerup', _onPointerUp)
      folder?.destroy(); folder = null
      frameOff?.(); frameOff = null
    },
  }
}
