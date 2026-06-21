// Named GSAP preset tweens — composable entrance/exit/emphasis animations
// that don't require a cutscene director. Import and call directly.
//
//   await tweens.popIn(mesh)
//   await tweens.flyIn(mesh, { from: new THREE.Vector3(0, 10, 0) })
//   await tweens.sequence(
//     () => tweens.fadeIn(panel),
//     () => tweens.slideIn(panel, 'left'),
//   )

import gsap from 'gsap';
import * as THREE from 'three';

// ── Internal helper ────────────────────────────────────────────────────────

function prom(tween: gsap.core.Tween | gsap.core.Timeline): Promise<void> {
  return new Promise(res => tween.then(() => res()))
}

// ── Types ──────────────────────────────────────────────────────────────────

export interface FlyInOpts {
  from?:     THREE.Vector3Like
  duration?: number
  ease?:     string
}

export interface ShakeOpts {
  duration?:   number
  intensity?:  number
  /** Axes to shake. Default 'xy'. */
  axes?:       'xy' | 'x' | 'y' | 'xyz'
}

export interface StaggerOpts {
  duration?: number
  stagger?:  number
  ease?:     string
  vars?:     gsap.TweenVars
}

export interface PulseOpts {
  /** Peak scale multiplier. Default 1.15. */
  scale?:    number
  duration?: number   // seconds per half-cycle; default 0.5
  ease?:     string   // default 'sine.inOut'
}

/** Handle returned by looping animations (pulse, orbit). Call stop() to end. */
export interface LoopHandle {
  stop(): void
}

// ── Preset tweens ──────────────────────────────────────────────────────────

/** Fade a Three.js material in (opacity 0 → 1). Enables transparent on material. */
export function fadeIn(obj: THREE.Object3D, duration = 0.4): Promise<void> {
  const mats = _mats(obj)
  mats.forEach(m => { m.transparent = true; m.opacity = 0 })
  return prom(gsap.to(mats, { opacity: 1, duration, ease: 'power2.out' }))
}

export function fadeOut(obj: THREE.Object3D, duration = 0.4): Promise<void> {
  const mats = _mats(obj)
  mats.forEach(m => { m.transparent = true })
  return prom(gsap.to(mats, { opacity: 0, duration, ease: 'power2.in' }))
}

/** Scale 0 → 1.1 → 1 (satisfying pop-in for pickups, UI, etc.). */
export function popIn(obj: THREE.Object3D, duration = 0.35): Promise<void> {
  obj.scale.setScalar(0)
  return prom(gsap.to(obj.scale, {
    x: 1, y: 1, z: 1, duration,
    ease: 'back.out(1.7)',
  }))
}

export function popOut(obj: THREE.Object3D, duration = 0.25): Promise<void> {
  return prom(gsap.to(obj.scale, {
    x: 0, y: 0, z: 0, duration,
    ease: 'back.in(1.7)',
  }))
}

/** Fly in from an offset position. Default: drops from 4 units above. */
export function flyIn(obj: THREE.Object3D, opts: FlyInOpts = {}): Promise<void> {
  const { from, duration = 0.5, ease = 'power3.out' } = opts
  const dest = obj.position.clone()
  if (from) {
    obj.position.copy(from as THREE.Vector3)
  } else {
    obj.position.y += 4
  }
  return prom(gsap.to(obj.position, {
    x: dest.x, y: dest.y, z: dest.z, duration, ease,
  }))
}

export function flyOut(obj: THREE.Object3D, to?: THREE.Vector3Like, duration = 0.4): Promise<void> {
  const target = to ?? { x: obj.position.x, y: obj.position.y + 4, z: obj.position.z }
  return prom(gsap.to(obj.position, { x: target.x, y: target.y, z: target.z, duration, ease: 'power2.in' }))
}

/** Slide a DOM element in from a direction (for HUD panels, etc.). */
export function slideIn(el: HTMLElement, from: 'left' | 'right' | 'top' | 'bottom' = 'bottom', duration = 0.35): Promise<void> {
  const offsets = { left: { x: -80, y: 0 }, right: { x: 80, y: 0 }, top: { x: 0, y: -60 }, bottom: { x: 0, y: 60 } }
  const { x, y } = offsets[from]
  gsap.set(el, { x, y, opacity: 0 })
  return prom(gsap.to(el, { x: 0, y: 0, opacity: 1, duration, ease: 'power2.out' }))
}

export function slideOut(el: HTMLElement, to: 'left' | 'right' | 'top' | 'bottom' = 'bottom', duration = 0.3): Promise<void> {
  const offsets = { left: { x: -80, y: 0 }, right: { x: 80, y: 0 }, top: { x: 0, y: -60 }, bottom: { x: 0, y: 60 } }
  const { x, y } = offsets[to]
  return prom(gsap.to(el, { x, y, opacity: 0, duration, ease: 'power2.in' }))
}

/** Quick position jitter — screenshake-style emphasis on an object. */
export function shake(obj: THREE.Object3D, { duration = 0.4, intensity = 0.15, axes = 'xy' }: ShakeOpts = {}): Promise<void> {
  const origin = obj.position.clone()
  const tl = gsap.timeline({ onComplete: () => obj.position.copy(origin) })
  const steps = Math.round(duration / 0.05)
  for (let i = 0; i < steps; i++) {
    const t = duration / steps
    const d = intensity * (1 - i / steps)
    const props: any = {}
    if (axes.includes('x')) props.x = origin.x + (Math.random() - 0.5) * 2 * d
    if (axes.includes('y')) props.y = origin.y + (Math.random() - 0.5) * 2 * d
    if (axes.includes('z')) props.z = origin.z + (Math.random() - 0.5) * 2 * d
    tl.to(obj.position, { ...props, duration: t, ease: 'none' })
  }
  return prom(tl)
}

/** Tween any numeric property on a target object. */
export function tweenTo(
  target: object,
  vars: gsap.TweenVars,
  duration = 0.4,
  ease = 'power2.inOut',
): Promise<void> {
  return prom(gsap.to(target, { ...vars, duration, ease }))
}

/** Run tweens sequentially — each thunk returns a Promise. */
export async function runSequence(...fns: Array<() => Promise<void>>): Promise<void> {
  for (const fn of fns) await fn()
}

/** Run tweens concurrently. */
export function runParallel(...fns: Array<() => Promise<void>>): Promise<void> {
  return Promise.all(fns.map(fn => fn())).then(() => {})
}

/**
 * Stagger-animate a list of targets (DOM elements or 3D objects) with the same vars.
 * Useful for animating a list of HUD icons or a group of scene objects in sequence.
 */
export function stagger(
  targets: object[],
  { duration = 0.3, stagger: staggerTime = 0.08, ease = 'power2.out', vars = {} }: StaggerOpts = {},
): Promise<void> {
  return prom(gsap.to(targets, { ...vars, duration, ease, stagger: staggerTime }))
}

/**
 * Build a reusable GSAP timeline.
 * Use inside cutscene scripts or for looping ambient animations.
 */
export function createTimeline(opts: gsap.TimelineVars = {}) {
  const tl = gsap.timeline({ paused: true, ...opts })
  return {
    /** Append a tween to the timeline. */
    to(target: object, vars: gsap.TweenVars, position?: gsap.Position) {
      tl.to(target, vars, position); return this
    },
    set(target: object, vars: gsap.TweenVars, position?: gsap.Position) {
      tl.set(target, vars, position); return this
    },
    call(fn: () => void, position?: gsap.Position) {
      tl.call(fn, undefined, position); return this
    },
    wait(seconds: number) {
      tl.to({}, { duration: seconds }); return this
    },
    play()    { tl.play();    return this },
    pause()   { tl.pause();   return this },
    reverse() { tl.reverse(); return this },
    restart() { tl.restart(); return this },
    /** Await completion (resolves when the timeline finishes its last tween). */
    promise(): Promise<void> { return prom(tl) },
    get raw() { return tl },
  }
}

// ── Internal ───────────────────────────────────────────────────────────────

function _mats(obj: THREE.Object3D): THREE.Material[] {
  const out: THREE.Material[] = []
  obj.traverse(o => {
    if ((o as THREE.Mesh).isMesh) {
      const mat = (o as THREE.Mesh).material
      if (Array.isArray(mat)) out.push(...mat); else if (mat) out.push(mat)
    }
  })
  return out
}
