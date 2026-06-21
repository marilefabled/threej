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

  const state = { mode: 'wander' }
  let _active = false

  // Click-to-set-target: raycast against floor
  const raycaster = new THREE.Raycaster()
  const _mouse = new THREE.Vector2()
  function _onPointerUp(e: PointerEvent) {
    if (!_active) return
    _mouse.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1)
    raycaster.setFromCamera(_mouse, ctx.camera)
    const hits = raycaster.intersectObject(floor)
    if (!hits.length) return
    targetPos.copy(hits[0].point).sub(group.position)
    targetPos.y = 0
    targetRing.position.copy(targetPos).setY(0.04)
  }
  return {
    enter() {
      ctx.scene.add(group)
      _active = true
      ctx.renderer.domElement.addEventListener('pointerup', _onPointerUp)

      // Camera top-down
      ctx.camera.position.set(OFFSET_X, 12, 14)
      ctx.zoom.freeze()
      ctx.camera.lookAt(OFFSET_X, 0, 0)

      folder = ctx.gui.addFolder('Steering Demo')
      folder.add(state, 'mode', {
        'Wander': 'wander', 'Seek': 'seek', 'Flee': 'flee',
        'Arrive': 'arrive', 'Flock': 'flock',
      }).name('Behavior')
      folder.add({ random() {
        targetPos.set((Math.random() - 0.5) * 22, 0, (Math.random() - 0.5) * 22)
        targetRing.position.copy(targetPos).setY(0.04)
        ctx.toast('New target set')
      } }, 'random').name('Random target (or click floor)')
      folder.add({ resetAgents() {
        agents.forEach((a, i) => {
          const angle = (i / COUNT) * Math.PI * 2
          a.position.set(Math.cos(angle) * 5, 0, Math.sin(angle) * 5)
          ;(a as any).velocity?.set(0, 0, 0)
        })
        ctx.toast('Agents reset')
      } }, 'resetAgents').name('Reset positions')
      folder.add({ back: () => ctx.scenes.go('menu') }, 'back').name('← Back to menu')

      frameOff = ctx.loop.onFrame((_t: number, dt: number) => {
        if (!_active) return
        for (const a of agents) {
          if (state.mode === 'wander')  a.wander({ radius: 2, distance: 3, jitter: 0.4 })
          else if (state.mode === 'seek')   a.seek(targetPos)
          else if (state.mode === 'flee')   a.flee(evadePos, 8)
          else if (state.mode === 'arrive') a.arrive(targetPos, 3)
          else if (state.mode === 'flock')  a.flock(agents, { radius: 6, weights: { separate: 1.8, cohesion: 0.9, align: 0.7, wander: 0.25 } })
          a.update(dt)
          a.mesh.position.set(a.position.x, 0.35, a.position.z)
          // Rotate to face velocity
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
