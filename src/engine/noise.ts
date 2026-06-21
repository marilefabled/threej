// Procedural noise — seeded Perlin noise (2D + 3D) and fractal Brownian motion
// (fBm / octave composition). Use for terrain height maps, texture generation,
// cloud / fog density, animation jitter, or any smooth randomness.
//
//   const n = createNoise(42)           // seeded for reproducibility
//   const h = n.fbm(x * 0.05, z * 0.05, { octaves: 6 })   // 0–1 height value
//
//   // Full terrain height map
//   const map = n.heightmap(64, 64, { octaves: 5, frequency: 0.03 })
//   for (let i = 0; i < map.length; i++) vertices[i * 3 + 1] = map[i] * 20

export interface FbmOpts {
  octaves?:     number   // layers of detail; default 6
  frequency?:   number   // base frequency (scale multiplier); default 1
  lacunarity?:  number   // frequency multiplier per octave; default 2.0
  gain?:        number   // amplitude multiplier per octave; default 0.5
}

export interface Noise {
  /** Raw Perlin 2D noise. Returns −1 to 1. */
  noise2(x: number, y: number): number
  /** Raw Perlin 3D noise. Returns −1 to 1. */
  noise3(x: number, y: number, z: number): number
  /** Fractal Brownian Motion (summed octaves). Returns 0 to 1. */
  fbm(x: number, y: number, opts?: FbmOpts): number
  fbm3(x: number, y: number, z: number, opts?: FbmOpts): number
  /**
   * Generate a `cols × rows` height map using fBm.
   * Each value is in the 0–1 range. Useful for terrain vertex displacement.
   */
  heightmap(cols: number, rows: number, opts?: FbmOpts & { scaleX?: number; scaleZ?: number }): Float32Array
  /** Re-seed — replaces the permutation table without creating a new object. */
  seed(s: number): void
}

// ── Mulberry32 PRNG ────────────────────────────────────────────────────────

function mulberry32(seed: number) {
  let s = seed | 0
  return () => {
    s |= 0; s = s + 0x6D2B79F5 | 0
    let t = Math.imul(s ^ s >>> 15, 1 | s)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 0xFFFFFFFF
  }
}

// ── Gradient tables ────────────────────────────────────────────────────────

const GRAD2 = [
  [ 1,  1], [-1,  1], [ 1, -1], [-1, -1],
  [ 1,  0], [-1,  0], [ 0,  1], [ 0, -1],
]

const GRAD3 = [
  [ 1, 1, 0], [-1, 1, 0], [ 1,-1, 0], [-1,-1, 0],
  [ 1, 0, 1], [-1, 0, 1], [ 1, 0,-1], [-1, 0,-1],
  [ 0, 1, 1], [ 0,-1, 1], [ 0, 1,-1], [ 0,-1,-1],
  [ 1, 1, 0], [ 0,-1, 1], [-1, 1, 0], [ 0,-1,-1],
]

// ── Implementation ─────────────────────────────────────────────────────────

export function createNoise(seed = 0): Noise {
  const perm = new Uint8Array(512)

  function buildPerm(s: number) {
    const rng = mulberry32(s)
    const p = new Uint8Array(256)
    for (let i = 0; i < 256; i++) p[i] = i
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1))
      ;[p[i], p[j]] = [p[j], p[i]]
    }
    for (let i = 0; i < 512; i++) perm[i] = p[i & 255]
  }

  buildPerm(seed)

  // Improved Perlin fade: 6t⁵ − 15t⁴ + 10t³
  function fade(t: number): number { return t * t * t * (t * (t * 6 - 15) + 10) }
  function lerp(a: number, b: number, t: number): number { return a + t * (b - a) }

  function grad2(h: number, x: number, y: number): number {
    const g = GRAD2[h & 7]; return g[0] * x + g[1] * y
  }

  function grad3(h: number, x: number, y: number, z: number): number {
    const g = GRAD3[h & 15]; return g[0] * x + g[1] * y + g[2] * z
  }

  const noise: Noise = {
    noise2(x, y) {
      const X = Math.floor(x) & 255, Y = Math.floor(y) & 255
      x -= Math.floor(x); y -= Math.floor(y)
      const u = fade(x), v = fade(y)
      const a  = perm[X  ] + Y, b  = perm[X+1] + Y
      return lerp(
        lerp(grad2(perm[a], x, y), grad2(perm[b], x-1, y), u),
        lerp(grad2(perm[a+1], x, y-1), grad2(perm[b+1], x-1, y-1), u),
        v,
      )
    },

    noise3(x, y, z) {
      const X = Math.floor(x) & 255, Y = Math.floor(y) & 255, Z = Math.floor(z) & 255
      x -= Math.floor(x); y -= Math.floor(y); z -= Math.floor(z)
      const u = fade(x), v = fade(y), w = fade(z)
      const A = perm[X]+Y, AA = perm[A]+Z, AB = perm[A+1]+Z
      const B = perm[X+1]+Y, BA = perm[B]+Z, BB = perm[B+1]+Z
      return lerp(
        lerp(lerp(grad3(perm[AA],x,y,z),   grad3(perm[BA],x-1,y,z),u),
             lerp(grad3(perm[AB],x,y-1,z), grad3(perm[BB],x-1,y-1,z),u),v),
        lerp(lerp(grad3(perm[AA+1],x,y,z-1),   grad3(perm[BA+1],x-1,y,z-1),u),
             lerp(grad3(perm[AB+1],x,y-1,z-1), grad3(perm[BB+1],x-1,y-1,z-1),u),v),
        w,
      )
    },

    fbm(x, y, opts = {}) {
      const { octaves = 6, frequency = 1, lacunarity = 2.0, gain = 0.5 } = opts
      let value = 0, amp = 0.5, freq = frequency, max = 0
      for (let i = 0; i < octaves; i++) {
        value += noise.noise2(x * freq, y * freq) * amp
        max   += amp; amp *= gain; freq *= lacunarity
      }
      return value / max * 0.5 + 0.5   // remap -1..1 → 0..1
    },

    fbm3(x, y, z, opts = {}) {
      const { octaves = 6, frequency = 1, lacunarity = 2.0, gain = 0.5 } = opts
      let value = 0, amp = 0.5, freq = frequency, max = 0
      for (let i = 0; i < octaves; i++) {
        value += noise.noise3(x * freq, y * freq, z * freq) * amp
        max   += amp; amp *= gain; freq *= lacunarity
      }
      return value / max * 0.5 + 0.5
    },

    heightmap(cols, rows, opts = {}) {
      const { scaleX = 1 / cols, scaleZ = 1 / rows, ...fbmOpts } = opts
      const out = new Float32Array(cols * rows)
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          out[r * cols + c] = noise.fbm(c * scaleX, r * scaleZ, fbmOpts)
        }
      }
      return out
    },

    seed(s) { buildPerm(s) },
  }

  return noise
}
