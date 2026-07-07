import * as THREE from 'three';

// A reusable, game-agnostic sky rig for threej scenes.
//
// It gives a scene a gradient DOME (horizon -> zenith) instead of a flat
// background, an eased PALETTE that any caller can retarget over time (the
// live palette lerps toward the target each update, so transitions glide
// instead of snapping), optional distant HORIZON SILHOUETTES (mountains, a
// treeline band — dark unlit billboards seated at the dome edge), and
// COHERENT LIGHTING: if you hand it your scene's ambient + directional "sun"
// lights, every update it drives their color / intensity / direction from the
// active palette, so the world is lit by its own sky.
//
// It owns nothing game-specific: no clock, no day phases, no named palettes.
// The caller decides what a "morning" or a "dread" sky looks like and calls
// setPalette; this module just renders and eases it.
//
//   const sky = createSky(scene, { radius: 300, lights, horizon: [mountain, trees] })
//   sky.setPalette(morning)                  // eased target (default)
//   sky.setPalette(night, { lerp: 1 })       // snap instantly
//   loop.onFrame((t, dt) => sky.update(dt))  // eases + drives fog + lights

export interface SkyPalette {
  zenith: THREE.ColorRepresentation      // top of the dome
  horizon: THREE.ColorRepresentation     // horizon band (fog blends to this)
  ground?: THREE.ColorRepresentation     // below-horizon fill (defaults to a darkened horizon)
  sunColor: THREE.ColorRepresentation    // directional light tint
  sunIntensity: number
  ambientColor: THREE.ColorRepresentation
  ambientIntensity: number
  sunDirection?: THREE.Vector3           // where the sun sits (low at dusk, high at noon)
  fogColor?: THREE.ColorRepresentation   // defaults to horizon
}

export interface HorizonSilhouette {
  // A flat, unlit shape seated at the far dome edge, below the gradient. Points
  // are an x/height profile in the range x:[-1,1] (fraction of the band width),
  // y:[0,1] (fraction of maxHeight) — e.g. a mountain ridge or a treeline.
  profile: Array<[number, number]>
  color: THREE.ColorRepresentation        // usually tinted toward the horizon so it reads as distant haze
  /** Compass direction the shape faces, radians about +Y (0 = +Z). */
  direction?: number
  /** Angular half-width of the band, radians (how much horizon it spans). */
  spread?: number
  /** Peak height in world units. */
  maxHeight?: number
  /** Distance from origin as a fraction of the dome radius (default 0.92). */
  distance?: number
  /** Sink the base below y=0 so the foot never floats above terrain. */
  baseDrop?: number
}

export interface SkyOptions {
  radius?: number            // dome radius (keep < scene.far)
  lights?: { ambient: THREE.Light; sun: THREE.DirectionalLight }
  horizon?: HorizonSilhouette[]
  followCamera?: THREE.Camera   // dome re-centers on this camera's XZ each update
  /** Seconds-scale easing rate for palette transitions (higher = snappier). */
  ease?: number
}

export interface Sky {
  object: THREE.Object3D
  setPalette(p: SkyPalette, opts?: { lerp?: number }): void
  update(dt: number): void
  dispose(): void
}

// The mutable, per-channel palette the dome/lights actually read. Colors are
// THREE.Color so we can lerp them in place; the rest are plain numbers.
interface LivePalette {
  zenith: THREE.Color
  horizon: THREE.Color
  ground: THREE.Color
  sunColor: THREE.Color
  sunIntensity: number
  ambientColor: THREE.Color
  ambientIntensity: number
  sunDirection: THREE.Vector3
  fogColor: THREE.Color
}

function resolveGround(p: SkyPalette): THREE.Color {
  if (p.ground != null) return new THREE.Color(p.ground)
  // Default: the horizon, darkened — a believable below-horizon earth-glow.
  return new THREE.Color(p.horizon).multiplyScalar(0.35)
}

function toLive(p: SkyPalette): LivePalette {
  return {
    zenith: new THREE.Color(p.zenith),
    horizon: new THREE.Color(p.horizon),
    ground: resolveGround(p),
    sunColor: new THREE.Color(p.sunColor),
    sunIntensity: p.sunIntensity,
    ambientColor: new THREE.Color(p.ambientColor),
    ambientIntensity: p.ambientIntensity,
    sunDirection: (p.sunDirection ?? new THREE.Vector3(0.4, 0.9, 0.6)).clone().normalize(),
    fogColor: new THREE.Color(p.fogColor ?? p.horizon),
  }
}

const VERT = /* glsl */`
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

// Gradient by world-space height above the dome center: ground below the
// horizon, a smooth horizon->zenith blend above it. Smoothed bands keep the
// horizon line soft (no hard seam) so terrain fog melts into it.
const FRAG = /* glsl */`
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uGround;
  uniform float uCenterY;
  uniform float uRadius;
  varying vec3 vWorldPos;
  void main() {
    float h = (vWorldPos.y - uCenterY) / uRadius;   // -1..1 up the dome
    vec3 col;
    if (h < 0.0) {
      col = mix(uHorizon, uGround, smoothstep(0.0, -0.35, h));
    } else {
      col = mix(uHorizon, uZenith, smoothstep(0.0, 0.55, h));
    }
    gl_FragColor = vec4(col, 1.0);
  }
`

function buildSilhouette(s: HorizonSilhouette, radius: number): THREE.Mesh {
  const dir = s.direction ?? 0
  const spread = s.spread ?? 0.6
  const maxH = s.maxHeight ?? 40
  const dist = (s.distance ?? 0.92) * radius
  const baseDrop = s.baseDrop ?? 6

  // Build a filled strip: for each profile x, a point along an arc of the
  // horizon at the given distance, rising to profile-height. The ridge is
  // closed down to a base line (dropped below 0) so it reads as solid ground.
  const pts = s.profile
  const n = pts.length
  const positions: number[] = []
  const indices: number[] = []

  // Two rows of vertices: base (y=-baseDrop) and top (y = profileHeight).
  for (let i = 0; i < n; i++) {
    const [px, py] = pts[i]
    const ang = dir + px * spread
    const cx = Math.sin(ang) * dist
    const cz = Math.cos(ang) * dist
    // base vertex
    positions.push(cx, -baseDrop, cz)
    // top vertex
    positions.push(cx, py * maxH, cz)
  }
  for (let i = 0; i < n - 1; i++) {
    const b0 = i * 2, t0 = i * 2 + 1
    const b1 = (i + 1) * 2, t1 = (i + 1) * 2 + 1
    indices.push(b0, t0, t1)
    indices.push(b0, t1, b1)
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()

  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(s.color),
    side: THREE.DoubleSide,
    fog: false,
    depthWrite: false,
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.renderOrder = -900   // after the dome (-1000), before the world
  mesh.frustumCulled = false
  return mesh
}

export function createSky(scene: THREE.Scene, opts: SkyOptions = {}): Sky {
  const radius = opts.radius ?? 300
  const ease = opts.ease ?? 2.2
  const lights = opts.lights
  const follow = opts.followCamera

  const group = new THREE.Group()
  group.name = 'sky'

  // ---- The gradient dome ----------------------------------------------------
  const domeMat = new THREE.ShaderMaterial({
    uniforms: {
      uZenith: { value: new THREE.Color(0x223344) },
      uHorizon: { value: new THREE.Color(0x556677) },
      uGround: { value: new THREE.Color(0x111119) },
      uCenterY: { value: 0 },
      uRadius: { value: radius },
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
    depthTest: false,
  })
  const dome = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 24), domeMat)
  dome.renderOrder = -1000
  dome.frustumCulled = false
  group.add(dome)

  // ---- Horizon silhouettes --------------------------------------------------
  const silhouettes: THREE.Mesh[] = []
  for (const spec of opts.horizon ?? []) {
    const m = buildSilhouette(spec, radius)
    silhouettes.push(m)
    group.add(m)
  }

  scene.add(group)

  // ---- Palette state --------------------------------------------------------
  // A neutral dusk default so a caller that forgets to setPalette still renders
  // something plausible rather than black.
  const DEFAULT: SkyPalette = {
    zenith: 0x1a2540, horizon: 0x40506a, ground: 0x0c0e16,
    sunColor: 0xbfc8dd, sunIntensity: 2.4,
    ambientColor: 0x556688, ambientIntensity: 4.0,
    sunDirection: new THREE.Vector3(0.4, 0.7, 0.6),
  }
  const live = toLive(DEFAULT)
  let target = toLive(DEFAULT)

  function setPalette(p: SkyPalette, o?: { lerp?: number }) {
    target = toLive(p)
    const lerp = o?.lerp
    if (lerp != null && lerp >= 1) {
      // Snap: copy target straight into live.
      live.zenith.copy(target.zenith)
      live.horizon.copy(target.horizon)
      live.ground.copy(target.ground)
      live.sunColor.copy(target.sunColor)
      live.ambientColor.copy(target.ambientColor)
      live.fogColor.copy(target.fogColor)
      live.sunDirection.copy(target.sunDirection)
      live.sunIntensity = target.sunIntensity
      live.ambientIntensity = target.ambientIntensity
      writeFrame()
    }
  }

  const tmpSun = new THREE.Vector3()

  function writeFrame() {
    domeMat.uniforms.uZenith.value.copy(live.zenith)
    domeMat.uniforms.uHorizon.value.copy(live.horizon)
    domeMat.uniforms.uGround.value.copy(live.ground)

    if (scene.fog) (scene.fog as THREE.Fog | THREE.FogExp2).color.copy(live.fogColor)
    if (scene.background instanceof THREE.Color) scene.background.copy(live.horizon)

    if (lights) {
      lights.ambient.color.copy(live.ambientColor)
      lights.ambient.intensity = live.ambientIntensity
      lights.sun.color.copy(live.sunColor)
      lights.sun.intensity = live.sunIntensity
      // Place the sun along its direction at a fixed radius so shadows track it.
      tmpSun.copy(live.sunDirection).normalize().multiplyScalar(20)
      lights.sun.position.copy(tmpSun)
    }
  }

  function update(dt: number) {
    const a = 1 - Math.exp(-ease * Math.max(0, dt))
    live.zenith.lerp(target.zenith, a)
    live.horizon.lerp(target.horizon, a)
    live.ground.lerp(target.ground, a)
    live.sunColor.lerp(target.sunColor, a)
    live.ambientColor.lerp(target.ambientColor, a)
    live.fogColor.lerp(target.fogColor, a)
    live.sunDirection.lerp(target.sunDirection, a)
    live.sunIntensity += (target.sunIntensity - live.sunIntensity) * a
    live.ambientIntensity += (target.ambientIntensity - live.ambientIntensity) * a

    if (follow) {
      const cx = follow.position.x, cz = follow.position.z
      group.position.set(cx, 0, cz)
      domeMat.uniforms.uCenterY.value = follow.position.y * 0.0   // keep centered at y=0 world
    }

    writeFrame()
  }

  function dispose() {
    scene.remove(group)
    dome.geometry.dispose()
    domeMat.dispose()
    for (const m of silhouettes) {
      m.geometry.dispose()
      ;(m.material as THREE.Material).dispose()
    }
  }

  // Prime the first frame so a single render (no update yet) still shows sky.
  setPalette(DEFAULT, { lerp: 1 })

  return { object: group, setPalette, update, dispose }
}
