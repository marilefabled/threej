import * as THREE from 'three'
import {
  createNoise, createMapMarkerLayer,
  pulse as tweenPulse, orbit as tweenOrbit, countUp as tweenCountUp,
} from '../engine/index.js'
import type { DemoCtx } from './types.js'

const OFFSET_X = 2100
const SEGS = 40, SIZE = 28

export function createWorldScene(ctx: DemoCtx) {
  const group = new THREE.Group()
  group.position.set(OFFSET_X, 0, 0)
  let folder: any = null
  let frameOff: (() => void) | null = null
  let _active = false
  let _pulseHandle: any = null
  let _orbitHandle: any = null

  // Noise engine
  const noise = createNoise(7)

  // Terrain mesh
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEGS, SEGS)
  geo.rotateX(-Math.PI / 2)
  const terrainMesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ color: 0x336644, roughness: 0.85, wireframe: false })
  )
  terrainMesh.receiveShadow = true; terrainMesh.castShadow = true
  group.add(terrainMesh)

  const params = { seed: 7, octaves: 5, amplitude: 4.5, frequency: 0.2 }

  function applyNoise() {
    noise.seed(params.seed)
    const pos = geo.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i)
      const h = noise.fbm(x * params.frequency, z * params.frequency, { octaves: params.octaves }) * params.amplitude
      pos.setY(i, h)
      // Tint lower terrain darker
    }
    pos.needsUpdate = true
    geo.computeVertexNormals()
    updateTrees()
  }

  // Trees (cylinders on high spots)
  const treeTrunks: THREE.Mesh[] = []
  const treeTops: THREE.Mesh[] = []
  const treeGroup = new THREE.Group(); group.add(treeGroup)

  function updateTrees() {
    treeGroup.clear(); treeTrunks.length = 0; treeTops.length = 0
    const pos = geo.attributes.position as THREE.BufferAttribute
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a2e0c, roughness: 0.9 })
    const topMat   = new THREE.MeshStandardMaterial({ color: 0x2d5e2a, roughness: 0.8, emissive: 0x1a3018, emissiveIntensity: 0.05 })

    for (let i = 0; i < pos.count; i += 3) {
      const h = pos.getY(i)
      if (h < 2.2 || Math.random() > 0.04) continue
      const x = pos.getX(i), z = pos.getZ(i)
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.9, 6), trunkMat)
      trunk.position.set(x, h + 0.45, z); trunk.castShadow = true; treeGroup.add(trunk)
      const top = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.2, 7), topMat)
      top.position.set(x, h + 1.4, z); top.castShadow = true; treeGroup.add(top)
      treeTrunks.push(trunk); treeTops.push(top)
    }
  }

  // Floating "sun" sphere
  const sun = new THREE.Mesh(
    new THREE.SphereGeometry(1.2, 20, 16),
    new THREE.MeshStandardMaterial({ color: 0xffcc44, emissive: 0xffaa00, emissiveIntensity: 1.5, roughness: 0.2 })
  )
  sun.position.set(0, 12, -4); group.add(sun)

  // Map markers
  const markers = createMapMarkerLayer(ctx.minimap)

  // Score counter for countUp tween demo
  const scoreState = { score: 0 }
  const scoreLabel = ctx.hud.text({
    anchor: 'top-right', x: 20, y: 80,
    style: 'font:14px monospace;color:#ffcc44;background:rgba(0,0,0,.55);padding:4px 12px;border-radius:4px',
  })

  let _waterLevel = 0.8  // water plane threshold

  // Water plane
  const waterMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(SIZE + 2, SIZE + 2),
    new THREE.MeshStandardMaterial({ color: 0x1a3a6f, transparent: true, opacity: 0.65, roughness: 0.1 })
  )
  waterMesh.rotation.x = -Math.PI / 2; waterMesh.position.y = _waterLevel; group.add(waterMesh)

  applyNoise()

  return {
    enter() {
      ctx.scene.add(group)
      _active = true

      ctx.camera.position.set(OFFSET_X, 14, 14)
      ctx.zoom.freeze()
      ctx.camera.lookAt(OFFSET_X, 2, 0)

      // Add some markers
      markers.addAt('waypoint', OFFSET_X + 3,  3, 'Peak A')
      markers.addAt('waypoint', OFFSET_X - 5,  5, 'Peak B')
      markers.addAt('item',     OFFSET_X,      8, 'Cave')

      scoreLabel.show()

      folder = ctx.gui.addFolder('World & FX Demo')

      const tParams = folder.addFolder('Noise Terrain')
      tParams.add(params, 'seed', 0, 99, 1).name('Seed').onChange(applyNoise)
      tParams.add(params, 'octaves', 1, 8, 1).name('Octaves').onChange(applyNoise)
      tParams.add(params, 'amplitude', 1, 10, 0.1).name('Amplitude').onChange(applyNoise)
      tParams.add(params, 'frequency', 0.02, 0.6, 0.01).name('Frequency').onChange(applyNoise)
      tParams.add({ wireframe() {
        const m = terrainMesh.material as THREE.MeshStandardMaterial
        m.wireframe = !m.wireframe
      } }, 'wireframe').name('Toggle wireframe')

      const tweensF = folder.addFolder('Tweens')
      tweensF.add({ pulsTrees() {
        if (_pulseHandle) { _pulseHandle.stop(); _pulseHandle = null; ctx.toast('Pulse stopped') }
        else if (treeTops.length) {
          _pulseHandle = tweenPulse(treeTops[0], { scale: 1.3, duration: 0.7 })
          ctx.toast('Pulsing tallest tree — click to stop')
        }
      } }, 'pulsTrees').name('Pulse tree (toggle)')
      tweensF.add({ orbitSun() {
        if (_orbitHandle) { _orbitHandle.stop(); _orbitHandle = null; ctx.toast('Orbit stopped') }
        else {
          _orbitHandle = tweenOrbit(sun, { x: 0, y: 12, z: 0 }, 8, 0.6)
          ctx.toast('Sun orbiting — click to stop')
        }
      } }, 'orbitSun').name('Orbit sun (toggle)')
      tweensF.add({ countScore() {
        scoreState.score = 0
        scoreLabel.set('Score: 0')
        tweenCountUp(scoreState, 'score', 0, 99999, 2).then(() => ctx.toast('CountUp done!'))
      } }, 'countScore').name('CountUp score 0→99999')

      const markersF = folder.addFolder('Map Markers')
      markersF.add({ addEnemy() { markers.addAt('enemy', OFFSET_X + (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20, 'Enemy'); ctx.toast('Enemy marker added') } }, 'addEnemy').name('Add enemy marker')
      markersF.add({ clearAll() { markers.removeAll(); ctx.toast('Markers cleared') } }, 'clearAll').name('Clear all')

      folder.add({ sample() {
        const x = (Math.random() - 0.5) * SIZE, z = (Math.random() - 0.5) * SIZE
        const v = noise.fbm(x * params.frequency, z * params.frequency, { octaves: params.octaves }) * params.amplitude
        ctx.toast(`Height at (${x.toFixed(1)}, ${z.toFixed(1)}) = ${v.toFixed(2)}`)
      } }, 'sample').name('Sample random point')
      folder.add({ back: () => ctx.scenes.go('menu') }, 'back').name('← Back to menu')

      frameOff = ctx.loop.onFrame((t: number, _dt: number) => {
        if (!_active) return
        scoreLabel.set(`Score: ${Math.round(scoreState.score)}`)
        // Gentle water shimmer
        waterMesh.position.y = _waterLevel + Math.sin(t * 1.2) * 0.05
      })
    },
    exit() {
      ctx.zoom.unfreeze()
      _active = false
      _pulseHandle?.stop(); _pulseHandle = null
      _orbitHandle?.stop(); _orbitHandle = null
      markers.removeAll()
      scoreLabel.hide()
      ctx.scene.remove(group)
      folder?.destroy(); folder = null
      frameOff?.(); frameOff = null
    },
  }
}
