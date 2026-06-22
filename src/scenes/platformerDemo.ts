import * as THREE from 'three'
import { createPlatformerController, createProjectileSystem, createInput } from '../engine/index.js'
import type { DemoCtx } from './types.js'

const OFFSET_X = 1800
const GROUND_Y = 0.25
// Rapier capsule dims for the player (must fit inside the 0.55×0.65×0.55 box)
const CAP_RADIUS = 0.22
const CAP_HALF   = 0.10
// Capsule center Y when resting on a y=0 surface (half + radius)
const CAP_CY0    = CAP_HALF + CAP_RADIUS               // = 0.32
// Visual mesh offset: box half-height (0.325) - capsule contact reach (0.32) = 0.005
const MESH_DY    = 0.325 - CAP_CY0                     // = 0.005

export function createPlatformerScene(ctx: DemoCtx) {
  const group = new THREE.Group()
  group.position.set(OFFSET_X, 0, 0)
  let folder: any = null
  let frameOff: (() => void) | null = null
  let _active = false

  // Rapier state — created/destroyed per enter/exit
  let _charBody:       any = null
  let _charCollider:   any = null
  let _charController: any = null
  let _physBodies:     any[] = []
  let _rapierGrounded  = true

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
    new THREE.MeshStandardMaterial({ color: 0xffe055, emissive: 0xffe055, emissiveIntensity: 0.35, roughness: 0.4 })
  )
  playerMesh.position.set(-8, GROUND_Y + 0.325, 0); playerMesh.castShadow = true; group.add(playerMesh)

  // Enemy (red cube, patrols)
  const enemyMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.55, 0.65, 0.55),
    new THREE.MeshStandardMaterial({ color: 0xff3333, emissive: 0xff3333, emissiveIntensity: 0.35, roughness: 0.4 })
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
  let _kills = 0
  let _enemyHP = 3
  let _iframes = 0          // player invincibility timer (seconds)
  let _enemyRespawnTimer = 0
  let _enemyAlive = true

  // Platform physical extents (matched to visual meshes, world-space)
  const platColliders = [
    // floor: BoxGeometry(24,0.5,4) at local (0,-0.25,0)
    { hx: 12, hy: 0.25, hz: 2, wx: OFFSET_X, wy: -0.25, wz: 0 },
    // platforms: BoxGeometry(w,0.35,3), grate adds 0.05 on top — use visual hy
    ...platforms.map(p => ({ hx: p.w / 2, hy: 0.175, hz: 1.5, wx: OFFSET_X + p.x, wy: p.y, wz: 0 })),
  ]

  // HUD
  const livesLabel = ctx.hud.text({ anchor: 'bottom-right', x: 20, y: 90, style: 'font:13px monospace;color:#ffe055;background:rgba(0,0,0,.5);padding:4px 10px;border-radius:4px' })
  const killsLabel = ctx.hud.text({ anchor: 'bottom-right', x: 20, y: 120, style: 'font:13px monospace;color:#44ff88;background:rgba(0,0,0,.5);padding:4px 10px;border-radius:4px' })
  const infoLabel  = ctx.hud.text({ anchor: 'top-center', y: 100, style: 'font:11px monospace;color:#aabbff;background:rgba(0,0,0,.5);padding:4px 10px;border-radius:4px' })
  livesLabel.hide(); killsLabel.hide(); infoLabel.hide()

  function updateHUD() {
    livesLabel.set(`Lives: ${'♥'.repeat(Math.max(0, _lives))}`)
    killsLabel.set(`Kills: ${_kills}`)
    infoLabel.set(`WASD/Arrows: move  |  W/Space: jump (double-jump in air)  |  Shift: dash  |  F: shoot`)
  }

  // ── VISUAL ENVIRONMENT ─────────────────────────────────────────────────────

  const wallMat = new THREE.MeshStandardMaterial({ color: 0x1c2234, roughness: 0.9 })

  // 1. Background wall
  const bgWall = new THREE.Mesh(new THREE.BoxGeometry(28, 18, 0.4), wallMat)
  bgWall.position.set(0, 6, -3.5)
  bgWall.receiveShadow = true
  group.add(bgWall)

  // 2. Side walls
  const sideWallGeo = new THREE.BoxGeometry(0.4, 18, 8)
  const leftWall = new THREE.Mesh(sideWallGeo, wallMat)
  leftWall.position.set(-13, 6, -1.5)
  leftWall.receiveShadow = true
  group.add(leftWall)
  const rightWall = new THREE.Mesh(sideWallGeo, wallMat)
  rightWall.position.set(13, 6, -1.5)
  rightWall.receiveShadow = true
  group.add(rightWall)

  // 3. Industrial wall details
  const detailMat = new THREE.MeshStandardMaterial({ color: 0x243045, metalness: 0.5, roughness: 0.6 })

  // Horizontal pipe strips at y = 2, 5, 8, 11
  const pipeHeights = [2, 5, 8, 11]
  pipeHeights.forEach(py => {
    const pipe = new THREE.Mesh(new THREE.BoxGeometry(28, 0.25, 0.2), detailMat)
    pipe.position.set(0, py, -3.3)
    group.add(pipe)
  })

  // Vertical I-beams at x = -9, 0, 9
  const beamXs = [-9, 0, 9]
  beamXs.forEach(bx => {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.3, 18, 0.2), detailMat)
    beam.position.set(bx, 6, -3.3)  // center at y=6 to span full wall height
    group.add(beam)
  })

  // 4. Lava pool
  const lavaMat = new THREE.MeshStandardMaterial({
    color: 0xff2200, emissive: 0xff4400, emissiveIntensity: 0.9, roughness: 0.3
  })
  const lavaPlane = new THREE.Mesh(new THREE.PlaneGeometry(26, 6), lavaMat)
  lavaPlane.rotation.x = -Math.PI / 2
  lavaPlane.position.set(0, -2.2, -1)
  group.add(lavaPlane)

  const lavaLight = new THREE.PointLight(0xff4400, 3.5, 18, 1.2)
  lavaLight.position.set(0, -1.0, 0)
  group.add(lavaLight)

  // Death zone lip
  const lipMat = new THREE.MeshStandardMaterial({
    color: 0x331100, emissive: 0x441100, emissiveIntensity: 0.3
  })
  const lip = new THREE.Mesh(new THREE.BoxGeometry(26, 0.3, 4), lipMat)
  lip.position.set(0, -0.6, -1)
  group.add(lip)

  // 5. Hazard warning stripes at each end of the ground floor
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0x332200, emissive: 0xff8800, emissiveIntensity: 0.15
  })
  const stripeGeo = new THREE.BoxGeometry(3.5, 0.02, 4)
  const stripeLeft = new THREE.Mesh(stripeGeo, stripeMat)
  stripeLeft.position.set(-10, 0.01, 0)
  group.add(stripeLeft)
  const stripeRight = new THREE.Mesh(stripeGeo, stripeMat)
  stripeRight.position.set(10, 0.01, 0)
  group.add(stripeRight)

  // 6. Industrial ceiling lights at x = -8, 0, 8
  const lampHousingMat = new THREE.MeshStandardMaterial({ color: 0x1a1a22 })
  const lampHousingGeo = new THREE.BoxGeometry(0.4, 0.3, 0.4)
  const wireGeo = new THREE.BoxGeometry(0.06, 1.5, 0.06)
  const ceilingLightXs = [-8, 0, 8]
  ceilingLightXs.forEach(lx => {
    const housing = new THREE.Mesh(lampHousingGeo, lampHousingMat)
    housing.position.set(lx, 8.5, -1)
    group.add(housing)

    const wire = new THREE.Mesh(wireGeo, lampHousingMat)
    wire.position.set(lx, 9.25, -1)
    group.add(wire)

    const ceilingLight = new THREE.PointLight(0xaabbff, 1.6, 14, 1.5)
    ceilingLight.position.set(lx, 8.2, -1)
    group.add(ceilingLight)
  })

  // 7. Grate overlay on each platform
  const grateMat = new THREE.MeshStandardMaterial({ color: 0x2a3a55, metalness: 0.6, roughness: 0.4 })
  platforms.forEach(p => {
    const grate = new THREE.Mesh(new THREE.BoxGeometry(p.w - 0.05, 0.05, 2.9), grateMat)
    grate.position.set(p.x, p.y + 0.18, 0)
    group.add(grate)
  })

  // ── END VISUAL ENVIRONMENT ─────────────────────────────────────────────────

  return {
    enter() {
      ctx.scene.add(group)
      _active = true
      _lives = 3
      playerMesh.position.set(-8, CAP_CY0 + MESH_DY, 0)  // local coords, feet at y=0
      platCtrl.velocity.set(0, 0, 0)
      platCtrl.land()

      // ── Rapier: static colliders for floor + platforms ──────────────────────
      const { world, RAPIER } = ctx.physics
      platColliders.forEach(d => {
        _physBodies.push(ctx.physics.addStaticBox(d.hx, d.hy, d.hz, d.wx, d.wy, d.wz))
      })

      // Capsule character (kinematic, driven by platCtrl velocity)
      _charController = world.createCharacterController(0.02)
      _charController.enableSnapToGround(0.3)
      _charController.setApplyImpulsesToDynamicBodies(true)

      _charBody = world.createRigidBody(
        RAPIER.RigidBodyDesc.kinematicPositionBased()
          .setTranslation(OFFSET_X - 8, CAP_CY0, 0)
      )
      _charCollider = world.createCollider(RAPIER.ColliderDesc.capsule(CAP_HALF, CAP_RADIUS), _charBody)
      _rapierGrounded = true
      // ────────────────────────────────────────────────────────────────────────

      _lives = 3; _kills = 0; _enemyHP = 3; _iframes = 0
      _enemyAlive = true; _enemyRespawnTimer = 0
      enemyMesh.visible = true
      enemyMesh.position.set(6, GROUND_Y + 0.325, 0)
      ctx.zoom.setDemo(OFFSET_X, 4, 14, OFFSET_X, 2, 0)
      livesLabel.show(); killsLabel.show(); infoLabel.show(); updateHUD()

      folder = ctx.gui.addFolder('Platformer Demo')
      folder.add({ jump() { platCtrl.jump() } }, 'jump').name('Jump (or W/↑)')
      folder.add({ dash() { platCtrl.dash() } }, 'dash').name('Dash (or Shift)')
      folder.add({ fire() {
        playerBullets.spawn(playerMesh.position, { x: 1, y: 0, z: 0 }, { speed: 15, lifetime: 2, radius: 0.15 })
      } }, 'fire').name('Fire (or F)')
      const _state = {
        get Grounded()  { return _rapierGrounded ? 'yes' : 'no' },
        get AirJumps()  { return platCtrl.airJumpsLeft },
        get CanDash()   { return platCtrl.canDash ? 'yes' : 'no' },
      }
      folder.add(_state, 'Grounded').name('Grounded').listen()
      folder.add(_state, 'AirJumps').name('Air jumps left').listen()
      folder.add(_state, 'CanDash').name('Can dash').listen()
      folder.add({ back: () => ctx.scenes.go('menu') }, 'back').name('← Back to menu')

      frameOff = ctx.loop.onFrame((t: number, dt: number) => {
        if (!_active) return

        // Lava pulse
        lavaMat.emissiveIntensity = 0.7 + Math.sin(t * 2.8) * 0.35

        // Invincibility flash
        if (_iframes > 0) {
          _iframes -= dt
          ;(playerMesh.material as THREE.MeshStandardMaterial).opacity = Math.sin(t * 20) * 0.5 + 0.5
          ;(playerMesh.material as THREE.MeshStandardMaterial).transparent = true
        } else {
          ;(playerMesh.material as THREE.MeshStandardMaterial).opacity = 1
          ;(playerMesh.material as THREE.MeshStandardMaterial).transparent = false
        }

        // Enemy respawn countdown
        if (!_enemyAlive) {
          _enemyRespawnTimer -= dt
          if (_enemyRespawnTimer <= 0) {
            _enemyAlive = true; _enemyHP = 3
            enemyMesh.visible = true
            enemyMesh.position.set(6, GROUND_Y + 0.325, 0)
            ;(enemyMesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.35
          }
        }

        // ── 1. Read input ────────────────────────────────────────────────────
        const moveX = (input.down('ArrowRight') || input.down('KeyD') ? 1 : 0)
                    - (input.down('ArrowLeft')  || input.down('KeyA') ? 1 : 0)
        if (input.consume('ArrowUp') || input.consume('KeyW') || input.consume('Space')) {
          if (!platCtrl.dashing) platCtrl.jump()
        }
        if (input.down('ShiftLeft') || input.down('ShiftRight')) {
          if (platCtrl.canDash) platCtrl.dash()
        }
        if (input.consume('KeyF')) {
          playerBullets.spawn(playerMesh.position, { x: 1, y: 0, z: 0 }, { speed: 15, lifetime: 2, radius: 0.15 })
        }

        // ── 2. Update platCtrl (gravity, coyote time, dash timer) ────────────
        if (!platCtrl.dashing) platCtrl.setVelocityX(moveX * 5)
        platCtrl.update(dt, _rapierGrounded)

        // ── 3. Feed velocity into Rapier character controller ────────────────
        const vel = platCtrl.velocity
        // Disable snap while ascending so jump isn't killed immediately
        if (vel.y > 0) _charController.disableSnapToGround()
        else           _charController.enableSnapToGround(0.3)

        const bt = _charBody.translation()
        // When not jumping, probe at least -0.05 downward so Rapier's movement-resolution
        // pass detects floor contact. Zero desired-y → no contact → computedGrounded() = false.
        const desiredY = vel.y > 0 ? vel.y * dt : Math.min(vel.y * dt, -0.05)
        _charController.computeColliderMovement(_charCollider, { x: vel.x * dt, y: desiredY, z: 0 })
        _rapierGrounded = _charController.computedGrounded()
        const mv = _charController.computedMovement()

        const nx = Math.max(OFFSET_X - 11, Math.min(OFFSET_X + 11, bt.x + mv.x))
        const ny = bt.y + mv.y
        _charBody.setNextKinematicTranslation({ x: nx, y: ny, z: 0 })

        // Sync visual mesh (capsule center → box center in group-local space)
        playerMesh.position.set(nx - OFFSET_X, ny + MESH_DY, 0)

        // Death / fall-off lava
        if (ny < -0.5) {
          _lives = Math.max(0, _lives - 1)
          ctx.shake.addTrauma(0.4)
          updateHUD()
          if (_lives === 0) ctx.toast('☠ Game over — reset')
          else ctx.toast(`Fell in lava! Lives: ${_lives}`)
          // Respawn
          _charBody.setNextKinematicTranslation({ x: OFFSET_X - 8, y: CAP_CY0, z: 0 })
          playerMesh.position.set(-8, CAP_CY0 + MESH_DY, 0)
          platCtrl.velocity.set(0, 0, 0)
          platCtrl.land()
          _rapierGrounded = true
        }

        // ── 4. Enemy patrol + shoot ──────────────────────────────────────────
        if (_enemyAlive) {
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
        }

        // ── 5. Projectiles ───────────────────────────────────────────────────
        bullets.update(dt)
        playerBullets.update(dt)

        const active = bullets.active()
        bulletMesh.count = active.length
        active.forEach((p, i) => { _mat.setPosition(p.position.x, p.position.y, p.position.z); bulletMesh.setMatrixAt(i, _mat) })
        bulletMesh.instanceMatrix.needsUpdate = true

        const pa = playerBullets.active()
        pBulletMesh.count = pa.length
        pa.forEach((p, i) => { _mat.setPosition(p.position.x, p.position.y, p.position.z); pBulletMesh.setMatrixAt(i, _mat) })
        pBulletMesh.instanceMatrix.needsUpdate = true

        // Enemy hit by player bullets
        if (_enemyAlive) {
          playerBullets.check([{ position: enemyMesh.position, radius: 0.32 }])
        }
        // Player hit by enemy bullets (skip during invincibility)
        if (_iframes <= 0) {
          bullets.check([{ position: playerMesh.position, radius: 0.28 }])
        }
      })

      bullets.on('hit', () => {
        if (_iframes > 0) return
        _lives = Math.max(0, _lives - 1)
        _iframes = 1.2
        ctx.shake.addTrauma(0.35)
        updateHUD()
        if (_lives === 0) ctx.toast('☠ Game over — press Reset')
        else ctx.toast(`Hit! Lives: ${_lives}`)
      })

      playerBullets.on('hit', () => {
        if (!_enemyAlive) return
        _enemyHP--
        ;(enemyMesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.5
        ctx.timer.tween(0.15, () => {}, { onComplete: () => {
          if (_enemyAlive) (enemyMesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.35
        } })
        if (_enemyHP <= 0) {
          _enemyAlive = false
          _kills++
          enemyMesh.visible = false
          _enemyRespawnTimer = 4.0
          ctx.shake.addTrauma(0.3)
          ctx.toast(`Enemy down! Kills: ${_kills} — respawns in 4 s`)
          updateHUD()
        }
      })
    },
    exit() {
      ctx.zoom.unfreeze()
      _active = false
      input.dispose()
      livesLabel.hide(); killsLabel.hide(); infoLabel.hide()

      // Clean up Rapier bodies
      if (_charBody) {
        ctx.physics.world.removeRigidBody(_charBody)
        ctx.physics.world.removeCharacterController(_charController)
        _charBody = null; _charCollider = null; _charController = null
      }
      _physBodies.forEach(b => ctx.physics.remove(b))
      _physBodies = []

      ctx.scene.remove(group)
      folder?.destroy(); folder = null
      frameOff?.(); frameOff = null
    },
  }
}
