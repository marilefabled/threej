import * as THREE from 'three'
import { createPlatformerController, createProjectileSystem, createInput } from '../engine/index.js'
import type { DemoCtx } from './types.js'

const OFFSET_X = 1800
const GROUND_Y = 0.25

export function createPlatformerScene(ctx: DemoCtx) {
  const group = new THREE.Group()
  group.position.set(OFFSET_X, 0, 0)
  let folder: any = null
  let frameOff: (() => void) | null = null
  let _active = false

  // Floor
  const floor = new THREE.Mesh(
    new THREE.BoxGeometry(24, 0.5, 4),
    new THREE.MeshStandardMaterial({ color: 0x334466, roughness: 0.8 })
  )
  floor.position.set(0, -0.25, 0); floor.receiveShadow = true; group.add(floor)

  // Platforms
  const platMat = new THREE.MeshStandardMaterial({ color: 0x446688, roughness: 0.7 })
  const platforms = [
    { x: -5, y: 2, w: 3.5 }, { x: 0, y: 3.5, w: 2.5 },
    { x: 4.5, y: 1.5, w: 3 }, { x: 8, y: 3, w: 2 },
    { x: -9, y: 1.5, w: 2.5 },
  ]
  platforms.forEach(p => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(p.w, 0.35, 3), platMat)
    m.position.set(p.x, p.y, 0); m.receiveShadow = true; m.castShadow = true
    group.add(m)
  })

  // Player (yellow cube)
  const playerMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.55, 0.65, 0.55),
    new THREE.MeshStandardMaterial({ color: 0xffe055, emissive: 0xffe055, emissiveIntensity: 0.15, roughness: 0.4 })
  )
  playerMesh.position.set(-8, GROUND_Y + 0.325, 0); playerMesh.castShadow = true; group.add(playerMesh)

  // Enemy (red cube, patrols)
  const enemyMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.55, 0.65, 0.55),
    new THREE.MeshStandardMaterial({ color: 0xff3333, emissive: 0xff3333, emissiveIntensity: 0.15, roughness: 0.4 })
  )
  enemyMesh.position.set(6, GROUND_Y + 0.325, 0); enemyMesh.castShadow = true; group.add(enemyMesh)
  let enemyDir = -1

  // Projectile system
  const bullets = createProjectileSystem(48)
  const bulletGeo = new THREE.SphereGeometry(0.1, 6, 5)
  const bulletMat = new THREE.MeshBasicMaterial({ color: 0xff6600 })
  const bulletMesh = new THREE.InstancedMesh(bulletGeo, bulletMat, 48)
  bulletMesh.count = 0; group.add(bulletMesh)

  // Player bullets (blue)
  const playerBullets = createProjectileSystem(32)
  const pBulletMesh = new THREE.InstancedMesh(
    bulletGeo, new THREE.MeshBasicMaterial({ color: 0x44aaff }), 32
  )
  pBulletMesh.count = 0; group.add(pBulletMesh)

  bullets.on('hit', (_p, _t) => ctx.toast('Hit!'))

  // Platformer controller
  const platCtrl = createPlatformerController({
    gravity: 28, jumpForce: 13, coyoteTime: 0.1,
    airJumps: 1, dashForce: 18, dashDuration: 0.12, dashCooldown: 0.7,
  })
  platCtrl.on('jump', () => ctx.toast('↑ Jump'))
  platCtrl.on('land', () => ctx.toast('↓ Land'))
  platCtrl.on('dash', () => ctx.toast('→ Dash!'))

  const input = createInput()
  const _mat = new THREE.Matrix4()
  let _enemyShootTimer = 0
  let _lives = 3

  // Ground check against all platforms + floor
  function groundY(px: number): number {
    for (const p of platforms) {
      if (Math.abs(px - p.x) < p.w / 2 + 0.28 && playerMesh.position.y <= p.y + 0.5) return p.y + 0.325
    }
    return GROUND_Y + 0.325
  }

  // HUD
  const livesLabel = ctx.hud.text({ anchor: 'bottom-right', x: 20, y: 90, className: 'hud-text', style: 'font:13px monospace;color:#ffe055;background:rgba(0,0,0,.5);padding:4px 10px;border-radius:4px' })
  const infoLabel  = ctx.hud.text({ anchor: 'top-center', y: 100, style: 'font:11px monospace;color:#aabbff;background:rgba(0,0,0,.5);padding:4px 10px;border-radius:4px' })

  function updateHUD() {
    livesLabel.set(`Lives: ${'♥'.repeat(_lives)}`)
    infoLabel.set(`WASD/Arrows: move | W/Up: jump | Shift: dash | Space: shoot | Jump in air: double-jump`)
  }

  return {
    enter() {
      ctx.scene.add(group)
      _active = true
      _lives = 3
      playerMesh.position.set(-8, GROUND_Y + 0.325, 0)
      platCtrl['_vel']?.set(0, 0, 0)

      // Side-on camera
      ctx.camera.position.set(OFFSET_X, 4, 14)
      ctx.controls.target.set(OFFSET_X, 2, 0)
      ctx.controls.update()

      livesLabel.show(); infoLabel.show(); updateHUD()

      folder = ctx.gui.addFolder('Platformer Demo')
      folder.add({ jump() { platCtrl.jump() } }, 'jump').name('Jump (or W/↑)')
      folder.add({ dash() { platCtrl.dash() } }, 'dash').name('Dash (or Shift)')
      folder.add({ fire() {
        const dir = { x: 1, y: 0, z: 0 }
        playerBullets.spawn(playerMesh.position, dir, { speed: 15, lifetime: 2, radius: 0.15 })
      } }, 'fire').name('Fire (or Space)')
      const _state = {
        get Grounded()  { return platCtrl.grounded ? 'yes' : 'no' },
        get AirJumps()  { return platCtrl.airJumpsLeft },
        get CanDash()   { return platCtrl.canDash ? 'yes' : 'no' },
      }
      folder.add(_state, 'Grounded').name('Grounded').listen()
      folder.add(_state, 'AirJumps').name('Air jumps left').listen()
      folder.add(_state, 'CanDash').name('Can dash').listen()
      folder.add({ back: () => ctx.scenes.go('menu') }, 'back').name('← Back to menu')

      frameOff = ctx.loop.onFrame((_t: number, dt: number) => {
        if (!_active) return

        // Player input
        const moveX = (input.held('ArrowRight') || input.held('KeyD') ? 1 : 0)
                    - (input.held('ArrowLeft')  || input.held('KeyA') ? 1 : 0)
        const gY = groundY(playerMesh.position.x)
        const grounded = playerMesh.position.y <= gY + 0.01

        if (input.consume('ArrowUp') || input.consume('KeyW') || input.consume('Space')) {
          if (!platCtrl.dashing) platCtrl.jump()
        }
        if (input.held('ShiftLeft') || input.held('ShiftRight')) {
          if (platCtrl.canDash) {
            ;(platCtrl as any)._vel?.set((moveX || 1) * (platCtrl as any)._dashForce, 0, 0)
            platCtrl.dash()
          }
        }
        if (input.consume('KeyF')) {
          playerBullets.spawn(playerMesh.position, { x: 1, y: 0, z: 0 }, { speed: 15, lifetime: 2, radius: 0.15 })
        }

        if (!platCtrl.dashing) platCtrl['_vel'] && (platCtrl['_vel'].x = moveX * 5)
        platCtrl.update(dt, grounded)
        playerMesh.position.x += (platCtrl as any).velocity?.x * dt ?? 0
        playerMesh.position.y += (platCtrl as any).velocity?.y * dt ?? 0
        if (playerMesh.position.y < gY) { playerMesh.position.y = gY; platCtrl.land() }
        if (Math.abs(playerMesh.position.x) > 11) playerMesh.position.x = Math.sign(playerMesh.position.x) * 11

        // Enemy patrol + shoot
        enemyMesh.position.x += enemyDir * 2.5 * dt
        if (Math.abs(enemyMesh.position.x) > 9) enemyDir *= -1
        _enemyShootTimer -= dt
        if (_enemyShootTimer <= 0) {
          _enemyShootTimer = 2.5
          const dx = playerMesh.position.x - enemyMesh.position.x
          const dy = playerMesh.position.y - enemyMesh.position.y
          const len = Math.sqrt(dx * dx + dy * dy) || 1
          bullets.spawn(enemyMesh.position, { x: dx / len, y: dy / len, z: 0 }, {
            speed: 7, lifetime: 3, radius: 0.15,
            tracking: { target: playerMesh, force: 2 },
          })
        }

        // Update projectiles
        bullets.update(dt)
        playerBullets.update(dt)

        // Sync bullet meshes
        const active = bullets.active()
        bulletMesh.count = active.length
        active.forEach((p, i) => { _mat.setPosition(p.position.x, p.position.y, p.position.z); bulletMesh.setMatrixAt(i, _mat) })
        bulletMesh.instanceMatrix.needsUpdate = true

        const pa = playerBullets.active()
        pBulletMesh.count = pa.length
        pa.forEach((p, i) => { _mat.setPosition(p.position.x, p.position.y, p.position.z); pBulletMesh.setMatrixAt(i, _mat) })
        pBulletMesh.instanceMatrix.needsUpdate = true

        // Hit player
        bullets.check([{ position: playerMesh.position, radius: 0.28 }])
      })

      bullets.on('hit', () => {
        _lives = Math.max(0, _lives - 1)
        updateHUD()
        if (_lives === 0) ctx.toast('☠ Game over — reset to try again')
        else ctx.toast(`Hit! Lives: ${_lives}`)
      })
    },
    exit() {
      _active = false
      livesLabel.hide(); infoLabel.hide()
      ctx.scene.remove(group)
      folder?.destroy(); folder = null
      frameOff?.(); frameOff = null
    },
  }
}
