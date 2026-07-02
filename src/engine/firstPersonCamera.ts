import * as THREE from 'three'

// Pointer-lock first-person camera. Captures the mouse (Pointer Lock API) and
// converts movement into yaw/pitch on the camera. Movement itself is left to the
// caller — read `forward`/`right` (planar, unit-length, yaw-only) each frame and
// feed a scaled delta into a character controller (engine/physics.js addCharacter,
// or your own kinematic mover). Same camera-ownership rule as followCamera.js:
// the caller should disable OrbitControls while this is enabled.
//
//   const fps = createFirstPersonCamera(camera, renderer.domElement, { eyeHeight: 1.6 })
//   fps.enable(); controls.enabled = false
//   renderer.domElement.addEventListener('click', fps.requestLock)
//
//   loop.onFrame((t, dt) => {
//     fps.updateLook()                                    // mouse deltas → yaw/pitch
//     const a = input.axis()
//     const dx = (fps.right.x * a.x - fps.forward.x * a.y) * speed * dt
//     const dz = (fps.right.z * a.x - fps.forward.z * a.y) * speed * dt
//     character.move(dx, dz, dt)                           // physics.js addCharacter
//     fps.placeCamera(character.mesh.position)              // camera = target + eyeHeight
//   })
export function createFirstPersonCamera(camera: any, domElement: any, {
  sensitivity = 0.0022,
  minPitch = -Math.PI / 2 + 0.05,
  maxPitch = Math.PI / 2 - 0.05,
  eyeHeight = 1.6,
}: any = {}) {
  let enabled = false
  let locked = false
  let yaw = 0
  let pitch = 0

  const euler = new THREE.Euler(0, 0, 0, 'YXZ')          // reused — no per-frame alloc
  const forward = new THREE.Vector3(0, 0, -1)
  const right = new THREE.Vector3(1, 0, 0)

  function onMouseMove(e: MouseEvent) {
    if (!locked) return
    yaw -= e.movementX * sensitivity
    pitch -= e.movementY * sensitivity
    pitch = Math.max(minPitch, Math.min(maxPitch, pitch))
  }
  function onLockChange() { locked = document.pointerLockElement === domElement }
  function onLockError() { locked = false }
  function requestLock() { if (enabled && !locked) domElement.requestPointerLock() }

  domElement.addEventListener('mousemove', onMouseMove)
  document.addEventListener('pointerlockchange', onLockChange)
  document.addEventListener('pointerlockerror', onLockError)

  // Recompute the camera's look quaternion plus the planar (yaw-only) forward/right
  // basis used for movement. Call once per frame before reading forward/right —
  // pitch intentionally does NOT tilt movement (you don't fly up by looking up).
  function updateLook() {
    euler.set(pitch, yaw, 0)
    camera.quaternion.setFromEuler(euler)
    const cy = Math.cos(yaw), sy = Math.sin(yaw)
    forward.set(-sy, 0, -cy)
    right.set(cy, 0, -sy)
  }

  // Position the camera at eye height above `pos` (a Vector3-like — usually the
  // character's feet position after a physics move() this frame).
  function placeCamera(pos: { x: number; y: number; z: number }) {
    camera.position.set(pos.x, pos.y + eyeHeight, pos.z)
  }

  function enable() { enabled = true }
  function disable() { enabled = false; if (locked) document.exitPointerLock() }
  function dispose() {
    disable()
    domElement.removeEventListener('mousemove', onMouseMove)
    document.removeEventListener('pointerlockchange', onLockChange)
    document.removeEventListener('pointerlockerror', onLockError)
  }

  return {
    enable, disable, dispose, requestLock, updateLook, placeCamera,
    get enabled() { return enabled }, get locked() { return locked },
    get yaw() { return yaw }, set yaw(v: number) { yaw = v },
    get pitch() { return pitch }, set pitch(v: number) { pitch = v },
    get sensitivity() { return sensitivity }, set sensitivity(v: number) { sensitivity = v },
    forward, right, eyeHeight,
  }
}
