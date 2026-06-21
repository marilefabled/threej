// Typed persistent game settings backed by localStorage (or any Storage-like backend).
// Watchers fire synchronously on set(); storage writes are try/catched so incognito
// mode doesn't throw. Keys whose stored type doesn't match the default are skipped
// on load (type coercion guard).
//
// Usage:
//   const settings = createSettings({
//     defaults: {
//       graphicsQuality: 'high' as GraphicsQuality,
//       masterVolume: 0.8,
//       showMinimap: true,
//       fov: 60,
//     }
//   })
//   settings.watch('masterVolume', v => audio.setVolume(v))
//   settings.watch('graphicsQuality', q => applyGraphicsQuality(q, { bloom, renderer, postfx }))
//   settings.set('graphicsQuality', 'low')
//   settings.reset()   // restore all defaults

export type SettingValue = string | number | boolean

export function createSettings<T extends Record<string, SettingValue>>(opts: {
  defaults: T
  key?: string
  storage?: Storage
}): {
  get<K extends keyof T>(name: K): T[K]
  set<K extends keyof T>(name: K, value: T[K]): void
  watch<K extends keyof T>(name: K, fn: (value: T[K]) => void): () => void
  reset(name?: keyof T): void
  all(): Readonly<T>
  defaults: Readonly<T>
} {
  const {
    defaults,
    key = 'threej:settings',
    storage = (typeof localStorage !== 'undefined' ? localStorage : null) as Storage | null,
  } = opts

  // Working copy — starts as a shallow clone of defaults
  const current = { ...defaults }

  // Watchers: key → Set of callbacks
  const watchers = new Map<string, Set<(v: SettingValue) => void>>()

  // Load persisted values, skipping any whose type no longer matches the default
  if (storage) {
    try {
      const raw = storage.getItem(key)
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, unknown>
        for (const k in defaults) {
          if (Object.prototype.hasOwnProperty.call(parsed, k)) {
            const stored = parsed[k]
            // type coercion guard: only accept if typeof matches default
            if (typeof stored === typeof defaults[k]) {
              (current as Record<string, SettingValue>)[k] = stored as SettingValue
            }
          }
        }
      }
    } catch {
      // corrupt or missing — silently keep defaults
    }
  }

  function _save() {
    if (!storage) return
    try {
      storage.setItem(key, JSON.stringify(current))
    } catch {
      // incognito / storage full — swallow silently
    }
  }

  function get<K extends keyof T>(name: K): T[K] {
    return current[name]
  }

  function set<K extends keyof T>(name: K, value: T[K]): void {
    (current as Record<keyof T, SettingValue>)[name] = value
    _save()
    const fns = watchers.get(name as string)
    if (fns) {
      for (const fn of fns) fn(value)
    }
  }

  function watch<K extends keyof T>(name: K, fn: (value: T[K]) => void): () => void {
    const k = name as string
    if (!watchers.has(k)) watchers.set(k, new Set())
    const typed = fn as (v: SettingValue) => void
    watchers.get(k)!.add(typed)
    return () => watchers.get(k)?.delete(typed)
  }

  function reset(name?: keyof T): void {
    if (name !== undefined) {
      set(name, defaults[name])
    } else {
      for (const k in defaults) {
        set(k as keyof T, defaults[k])
      }
    }
  }

  function all(): Readonly<T> {
    return { ...current } as Readonly<T>
  }

  return { get, set, watch, reset, all, defaults: defaults as Readonly<T> }
}

// ---------------------------------------------------------------------------
// Graphics quality presets
// ---------------------------------------------------------------------------

export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra'

// Applies one of four quality presets to the bloom pass, renderer pixel ratio,
// and post-FX (vignette / color grade) if they are provided. Any module may be
// omitted — only the ones present are updated.
//
//   applyGraphicsQuality('high', { bloom, renderer, postfx })
export function applyGraphicsQuality(
  quality: GraphicsQuality,
  modules: {
    bloom?: { bloomPass: { strength: number; radius: number; threshold: number } }
    renderer?: { setPixelRatio(n: number): void }
    postfx?: { vignette: { strength: number }; colorGrade: { saturation: number } }
  }
): void {
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio : 1

  type Preset = {
    strength: number
    radius: number
    threshold: number
    pixelRatio: number
    vignetteStrength: number
    saturation: number
  }

  const presets: Record<GraphicsQuality, Preset> = {
    low: {
      strength: 0,
      radius: 0.4,
      threshold: 1.5,
      pixelRatio: 1,
      vignetteStrength: 0,
      saturation: 0,
    },
    medium: {
      strength: 0.3,
      radius: 0.4,
      threshold: 1.5,
      pixelRatio: 1,
      vignetteStrength: 0.4,
      saturation: 0,
    },
    high: {
      strength: 0.5,
      radius: 0.4,
      threshold: 1.5,
      pixelRatio: Math.min(dpr, 2),
      vignetteStrength: 0.6,
      saturation: -0.05,
    },
    ultra: {
      strength: 0.8,
      radius: 0.5,
      threshold: 1.2,
      pixelRatio: dpr,
      vignetteStrength: 0.7,
      saturation: -0.1,
    },
  }

  const p = presets[quality]

  if (modules.bloom) {
    modules.bloom.bloomPass.strength = p.strength
    modules.bloom.bloomPass.radius = p.radius
    modules.bloom.bloomPass.threshold = p.threshold
  }

  if (modules.renderer) {
    modules.renderer.setPixelRatio(p.pixelRatio)
  }

  if (modules.postfx) {
    modules.postfx.vignette.strength = p.vignetteStrength
    modules.postfx.colorGrade.saturation = p.saturation
  }
}
