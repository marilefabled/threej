import * as THREE from 'three'
import { createInput, createFirstPersonCamera, createParticles, createProjectileSystem, createRaycaster } from '../engine/index.js'
import type { DemoCtx } from './types.js'

const OFFSET_X = 2400
const ARENA = 20                 // half-extent of the (2*ARENA)² arena
const WALK_SPEED = 4.6
const SPRINT_SPEED = 8.4
const CAP_RADIUS = 0.35
const CAP_HALF = 0.55
const EYE_HEIGHT = 1.55
const SPAWN = { x: 0, z: ARENA - 2 }

// Static geometry, expressed once as {visual box, matching collider} pairs —
// local to the group, offset by OFFSET_X when the collider is created in enter().
const STRUCTURES = [
  // floor
  { hx: ARENA + 1, hy: 0.25, hz: ARENA + 1, x: 0, y: -0.25, z: 0, color: 0x223047 },
  // perimeter walls
  { hx: ARENA + 1, hy: 2.2, hz: 0.3, x: 0, y: 2.2, z: -ARENA - 0.3, color: 0x1a2233 },
  { hx: ARENA + 1, hy: 2.2, hz: 0.3, x: 0, y: 2.2, z: ARENA + 0.3, color: 0x1a2233 },
  { hx: 0.3, hy: 2.2, hz: ARENA + 1, x: ARENA + 0.3, y: 2.2, z: 0, color: 0x1a2233 },
  { hx: 0.3, hy: 2.2, hz: ARENA + 1, x: -ARENA - 0.3, y: 2.2, z: 0, color: 0x1a2233 },
  // crates to break line of sight / explore around
  { hx: 1, hy: 1, hz: 1, x: -8, y: 1, z: -5, color: 0x445566 },
  { hx: 1.2, hy: 1, hz: 1.2, x: 6, y: 1, z: 3, color: 0x445566 },
  { hx: 1, hy: 1, hz: 1, x: 0, y: 1, z: 9, color: 0x445566 },
  { hx: 0.8, hy: 0.8, hz: 0.8, x: -5, y: 0.8, z: 11, color: 0x445566 },
  { hx: 1.1, hy: 1, hz: 1.1, x: 11, y: 1, z: -9, color: 0x445566 },
  // jump-up platform (top at y=1.1, within the ~1.2m jump height)
  { hx: 2, hy: 0.55, hz: 2, x: -11, y: 0.55, z: 9, color: 0x38506e },
]

const TARGET_SPOTS = [
  { x: -6, y: 2.2, z: -10 },
  { x: 5, y: 3.0, z: -6 },
  { x: 10, y: 2.0, z: 4 },
  { x: -10, y: 3.6, z: 2 },
  { x: 2, y: 4.0, z: 12 },
  { x: -3, y: 2.6, z: -14 },
]

const DRONES = [
  { z: -16, y: 3.2, from: -13, to: 13, dir: 1 },
  { z: 14, y: 2.8, from: 13, to: -13, dir: -1 },
]

function randomSpot(taken: THREE.Vector3, avoid: THREE.Vector3) {
  taken.set((Math.random() - 0.5) * (ARENA * 1.6), 2 + Math.random() * 2.5, (Math.random() - 0.5) * (ARENA * 1.6))
  if (taken.distanceTo(avoid) < 4) taken.z += 6   // don't respawn right on the player
  return taken
}

export function createFpsScene(ctx: DemoCtx) {
  const group = new THREE.Group()
  group.position.set(OFFSET_X, 0, 0)
  let folder: any = null
  let frameOff: (() => void) | null = null
  let _active = false

  let input: any = null
  let fps: any = null
  let raycaster: any = null
  let clickHandler: ((e: MouseEvent) => void) | null = null
  let flashEl: HTMLDivElement | null = null

  let _char: any = null
  let _physBodies: any[] = []
  const _playerProxy = new THREE.Object3D()   // position-only proxy; drives the FP camera

  let _score = 0
  let _lives = 3
  let _iframes = 0

  ctx.audio.tone('fps-shoot', { freq: 480, dur: 0.05, type: 'square', decay: 30, volume: 0.3 })
  ctx.audio.tone('fps-hit', { freq: 880, dur: 0.09, decay: 18, volume: 0.4 })
  ctx.audio.tone('fps-hurt', { freq: 140, dur: 0.18, type: 'noise', decay: 16, volume: 0.5 })

  // ── HUD ───────────────────────────────────────────────────────────────────
  const crosshair = ctx.hud.text({ anchor: 'center', className: 'fps-crosshair' }); crosshair.hide()
  const scoreLabel = ctx.hud.text({ anchor: 'top-right', x: 20, y: 20, className: 'hud-text' }); scoreLabel.hide()
  const livesLabel = ctx.hud.text({ anchor: 'top-right', x: 20, y: 50, className: 'hud-text' }); livesLabel.hide()
  const promptLabel = ctx.hud.text({
    anchor: 'bottom-center', y: 170, className: 'fps-prompt', html: 'Click to enable mouselook',
  }); promptLabel.hide()
  const hintLabel = ctx.hud.text({
    anchor: 'bottom-center', y: 24, className: 'hud-text',
    html: 'WASD move &middot; Space jump &middot; Shift sprint &middot; Click to shoot',
  }); hintLabel.hide()

  // ── Static environment ───────────────────────────────────────────────────
  const boxGeo = new THREE.BoxGeometry(1, 1, 1)
  STRUCTURES.forEach(s => {
    const m = new THREE.Mesh(boxGeo, new THREE.MeshStandardMaterial({ color: s.color, roughness: 0.85 }))
    m.scale.set(s.hx * 2, s.hy * 2, s.hz * 2)
    m.position.set(s.x, s.y, s.z)
    m.receiveShadow = true; m.castShadow = true
    group.add(m)
  })

  const ceilingLight = new THREE.PointLight(0xaabbff, 2.2, 30, 1.4)
  ceilingLight.position.set(0, 9, 0)
  group.add(ceilingLight)

  // ── Targets (shoot for score) ────────────────────────────────────────────
  const targetGeo = new THREE.SphereGeometry(0.35, 16, 12)
  const targets = TARGET_SPOTS.map(p => {
    const m = new THREE.Mesh(targetGeo, new THREE.MeshStandardMaterial({
      color: 0x44ffaa, emissive: 0x22ff99, emissiveIntensity: 0.9, roughness: 0.3,
    }))
    m.position.set(p.x, p.y, p.z)
    group.add(m)
    return m
  })

  // ── Drones (patrol + take occasional pot-shots at the player) ───────────
  const droneMat = new THREE.MeshStandardMaterial({ color: 0xff4444, emissive: 0xff3333, emissiveIntensity: 0.5, roughness: 0.4 })
  const droneMeshes = DRONES.map(d => {
    const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.4, 0), droneMat.clone())
    m.position.set((d.from + d.to) / 2, d.y, d.z)
    group.add(m)
    return m
  })
  const droneState = DRONES.map(d => ({ dir: d.dir, shootTimer: 1.5 + Math.random() * 2 }))

  const enemyBullets = createProjectileSystem(24)
  const enemyBulletMesh = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.1, 6, 5), new THREE.MeshBasicMaterial({ color: 0xff6644 }), 24,
  )
  enemyBulletMesh.count = 0
  group.add(enemyBulletMesh)

  const vfx = createParticles(ctx.scene, { max: 250 })

  return {
    enter() {
      ctx.scene.add(group)
      _active = true
      ctx.zoom.freeze()          // this scene owns the camera outright (pointer-lock FPS view)
      ctx.controls.enabled = false

      _score = 0; _lives = 3; _iframes = 0
      targets.forEach((m, i) => m.position.set(TARGET_SPOTS[i].x, TARGET_SPOTS[i].y, TARGET_SPOTS[i].z))
      targets.forEach(m => m.visible = true)
      droneState.forEach((s, i) => { s.dir = DRONES[i].dir; s.shootTimer = 1.5 + Math.random() * 2 })

      input = createInput()
      fps = createFirstPersonCamera(ctx.camera, ctx.renderer.domElement, { eyeHeight: EYE_HEIGHT })
      fps.enable()
      raycaster = createRaycaster(ctx.camera, ctx.renderer)

      _physBodies = STRUCTURES.map(s => ctx.physics.addStaticBox(s.hx, s.hy, s.hz, OFFSET_X + s.x, s.y, s.z))
      _playerProxy.position.set(OFFSET_X + SPAWN.x, 0, SPAWN.z)
      _char = ctx.physics.addCharacter(_playerProxy, {
        radius: CAP_RADIUS, half: CAP_HALF, feetOffset: 0, jumpSpeed: 7.2, gravity: 22,
      })
      fps.yaw = 0; fps.pitch = 0
      fps.updateLook()
      fps.placeCamera(_playerProxy.position)
      ;(window as any).__fpsDebug = { fps, input, char: _char, proxy: _playerProxy, active: () => _active }

      // Screen-flash overlay for "you got hit" feedback (kept OUTSIDE hud.ts/shake —
      // this scene drives the camera transform itself every frame, later in the loop's
      // callback order than the global shake.update(), so any shake offset would just
      // get overwritten before the next render; a flash reads fine regardless of order).
      flashEl = document.createElement('div')
      flashEl.className = 'fps-hit-flash'
      document.body.appendChild(flashEl)

      clickHandler = (e: MouseEvent) => {
        if (!fps.locked) { fps.requestLock(); return }
        const hit = raycaster.pickNDC(0, 0, targets.filter(m => m.visible))
        if (hit) {
          const m = hit.object as THREE.Mesh
          m.visible = false
          _score++
          scoreLabel.set(`Targets: ${_score}`)
          const wp = new THREE.Vector3(); m.getWorldPosition(wp)
          vfx.burst(wp, 16, { color: 0x66ffbb, speed: 2.4, spread: 1.2, life: 0.5 })
          ctx.audio.play('fps-hit')
          ctx.timer.after(1.4 + Math.random() * 1.4, () => {
            const spot = TARGET_SPOTS[targets.indexOf(m as any)]
            m.position.set(spot.x + (Math.random() - 0.5) * 4, spot.y, spot.z + (Math.random() - 0.5) * 4)
            m.visible = true
          })
        } else {
          ctx.audio.play('fps-shoot')
        }
      }
      ctx.renderer.domElement.addEventListener('click', clickHandler)

      // ── HUD ──
      crosshair.show(); scoreLabel.show(); livesLabel.show(); promptLabel.show(); hintLabel.show()
      scoreLabel.set(`Targets: ${_score}`)
      updateLives()

      folder = ctx.gui.addFolder('FPS Exploration Demo')
      const sensState = { sensitivity: fps.sensitivity }
      folder.add(sensState, 'sensitivity', 0.0006, 0.006, 0.0001).name('Mouse sensitivity').onChange((v: number) => { fps.sensitivity = v })
      folder.add({ lock: () => fps.requestLock() }, 'lock').name('Enable mouselook (or click view)')
      folder.add({ recenter() {
        _char.teleport(OFFSET_X + SPAWN.x, SPAWN.z)
        fps.yaw = 0; fps.pitch = 0
      } }, 'recenter').name('Recenter player')
      folder.add({ back: () => ctx.scenes.go('menu') }, 'back').name('← Back to menu')

      const _mat = new THREE.Matrix4()
      frameOff = ctx.loop.onFrame((t: number, dt: number) => {
        ;(window as any).__fpsDebug.frameCount = ((window as any).__fpsDebug.frameCount || 0) + 1
        if (!_active) return

        fps.updateLook()

        const sprint = input.down('ShiftLeft') || input.down('ShiftRight')
        const speed = sprint ? SPRINT_SPEED : WALK_SPEED
        const a = input.axis()
        const dx = (fps.right.x * a.x - fps.forward.x * a.y) * speed * dt
        const dz = (fps.right.z * a.x - fps.forward.z * a.y) * speed * dt
        if (input.consume('Space')) _char.jump()
        _char.move(dx, dz, dt)
        fps.placeCamera(_playerProxy.position)

        crosshair.el.classList.toggle('locked', fps.locked)
        promptLabel.el.style.display = fps.locked ? 'none' : ''

        // Targets bob gently
        targets.forEach((m, i) => { if (m.visible) m.position.y = TARGET_SPOTS[i].y + Math.sin(t * 1.6 + i) * 0.15 })

        // Drones: patrol + occasional shot at the player
        droneMeshes.forEach((m, i) => {
          const d = DRONES[i], s = droneState[i]
          m.position.x += s.dir * 2 * dt
          if ((s.dir > 0 && m.position.x > Math.max(d.from, d.to)) || (s.dir < 0 && m.position.x < Math.min(d.from, d.to))) s.dir *= -1
          m.rotation.y += dt * 1.2

          s.shootTimer -= dt
          if (s.shootTimer <= 0) {
            s.shootTimer = 2.5 + Math.random() * 1.5
            const wp = new THREE.Vector3(); m.getWorldPosition(wp)
            const pp = new THREE.Vector3(); _playerProxy.getWorldPosition(pp); pp.y += EYE_HEIGHT * 0.6
            const dir = pp.clone().sub(wp).normalize()
            enemyBullets.spawn(wp, dir, { speed: 6, lifetime: 4, radius: 0.15, tracking: { target: { position: pp }, force: 1.2 } })
          }
        })

        enemyBullets.update(dt)
        const active = enemyBullets.active()
        enemyBulletMesh.count = active.length
        active.forEach((p, i) => { _mat.setPosition(p.position.x, p.position.y, p.position.z); enemyBulletMesh.setMatrixAt(i, _mat) })
        enemyBulletMesh.instanceMatrix.needsUpdate = true

        if (_iframes > 0) _iframes -= dt
        else {
          const pp = new THREE.Vector3(); _playerProxy.getWorldPosition(pp); pp.y += EYE_HEIGHT * 0.6
          enemyBullets.check([{ position: pp, radius: CAP_RADIUS + 0.15 }])
        }
      })

      enemyBullets.on('hit', () => {
        if (_iframes > 0) return
        _iframes = 1.0
        _lives = Math.max(0, _lives - 1)
        updateLives()
        ctx.audio.play('fps-hurt')
        flashHit()
        if (_lives === 0) {
          ctx.toast('☠ Down — respawning')
          _char.teleport(OFFSET_X + SPAWN.x, SPAWN.z)
          _lives = 3; _iframes = 1.5
          updateLives()
        } else {
          ctx.toast(`Hit! Lives: ${_lives}`)
        }
      })
    },
    exit() {
      ctx.zoom.unfreeze()
      ctx.controls.enabled = true
      _active = false

      fps?.dispose(); fps = null
      input?.dispose(); input = null
      if (clickHandler) { ctx.renderer.domElement.removeEventListener('click', clickHandler); clickHandler = null }
      flashEl?.remove(); flashEl = null

      if (_char) { _char.dispose(); _char = null }
      _physBodies.forEach(b => ctx.physics.remove(b)); _physBodies = []

      crosshair.hide(); scoreLabel.hide(); livesLabel.hide(); promptLabel.hide(); hintLabel.hide()
      ctx.scene.remove(group)
      folder?.destroy(); folder = null
      frameOff?.(); frameOff = null
    },
  }

  function updateLives() { livesLabel.set(`Lives: ${'♥'.repeat(Math.max(0, _lives))}`) }
  function flashHit() {
    if (!flashEl) return
    flashEl.style.opacity = '1'
    ctx.timer.tween(0.35, (p: number) => { if (flashEl) flashEl.style.opacity = String(1 - p) })
  }
}
