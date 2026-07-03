import * as THREE from 'three'

// Real video playback — full-motion video (FMV) cutscenes and in-world video
// screens. Two independent pieces sharing one idea: point an HTML5 `<video>`
// at a source (a URL to a real file — .mp4/.webm — or a live `MediaStream`,
// e.g. `canvas.captureStream()` or a webcam) and either show it full-screen
// or map it onto geometry.
//
//   const fmv = createVideoPlayer()               // full-screen overlay
//   await fmv.play('assets/video/intro.mp4')       // resolves 'ended' | 'skipped' | 'error'
//
//   const screen = createVideoTexture('assets/video/loop.mp4', { loop: true })
//   monitorMesh.material.map = screen.texture       // updates itself every frame, zero glue code
//
// Composes with `cutscene.ts` for free — `createDirector` spreads its `extras`
// straight onto `cx`, so `createDirector({ camera, dialogue, video: fmv })`
// makes `await cx.video.play(url)` work inside a cutscene script with no
// changes to cutscene.ts.
export interface VideoPlayerOpts {
  /** Where to mount the overlay. Default: document.body. */
  container?: Element
  /** CSS object-fit for the video element. 'contain' = classic letterboxed FMV. Default 'contain'. */
  fit?: 'contain' | 'cover'
  /** Allow Esc / Space / click to end playback early. Default true. */
  skippable?: boolean
  /** Seconds before a skip is honoured (stops an instant-reflex skip). Default 0.5. */
  skipDelay?: number
  /** Skip-hint text, shown once armed. */
  skipHint?: string
}

export interface VideoPlayOpts {
  /** Default false — real footage usually has audio. Browsers may still force
   *  a muted retry if autoplay-with-sound is blocked; see the Gotchas note. */
  muted?: boolean
  loop?: boolean
  poster?: string
}

export type VideoPlayResult = 'ended' | 'skipped' | 'error'

export interface VideoPlayer {
  /** Play a URL (a real video file) or a MediaStream. Resolves when the clip
   *  ends, is skipped, or errors — never rejects, so `await` is always safe. */
  play(source: string | MediaStream, opts?: VideoPlayOpts): Promise<VideoPlayResult>
  /** End the current clip early, as if the player skipped it. No-op if idle. */
  skip(): void
  /** Alias for skip() — use from app code (e.g. scene exit) where "stop" reads clearer. */
  stop(): void
  /** If a muted-autoplay fallback kicked in, restore audio (call from a click/tap). */
  unmute(): void
  readonly playing: boolean
  readonly el: HTMLVideoElement
  dispose(): void
}

const OVERLAY_STYLE_ID = 'engine-video-overlay-styles'

function injectOverlayStyles() {
  if (document.getElementById(OVERLAY_STYLE_ID)) return
  const s = document.createElement('style')
  s.id = OVERLAY_STYLE_ID
  s.textContent = `
    .vp-overlay {
      position: fixed; inset: 0; z-index: 9500; background: #000;
      display: flex; align-items: center; justify-content: center;
      opacity: 0; pointer-events: none; transition: opacity 0.25s ease;
    }
    .vp-overlay.vp-visible { opacity: 1; pointer-events: auto; }
    .vp-video { width: 100%; height: 100%; }
    .vp-skip {
      position: absolute; right: 18px; bottom: 16px; font-size: 12px;
      letter-spacing: 0.06em; color: rgba(255,255,255,0.55); opacity: 0;
      transition: opacity 0.3s ease; pointer-events: none;
    }
    .vp-unmute {
      position: absolute; left: 50%; bottom: 60px; transform: translateX(-50%);
      background: rgba(0,0,0,0.7); border: 1px solid rgba(255,255,255,0.25);
      border-radius: 5px; padding: 8px 14px; font-size: 13px; color: #e8e8e8;
      cursor: pointer;
    }
  `
  document.head.appendChild(s)
}

export function createVideoPlayer(opts: VideoPlayerOpts = {}): VideoPlayer {
  const container = opts.container ?? document.body
  const fit = opts.fit ?? 'contain'
  const skippable = opts.skippable ?? true
  const skipDelay = opts.skipDelay ?? 0.5
  const skipHint = opts.skipHint ?? 'Esc or click to skip'

  injectOverlayStyles()

  const overlay = document.createElement('div')
  overlay.className = 'vp-overlay'
  overlay.innerHTML = `
    <video class="vp-video" playsinline></video>
    <div class="vp-skip"></div>
    <div class="vp-unmute" hidden>🔇 Click for sound</div>
  `
  container.appendChild(overlay)

  const video    = overlay.querySelector('.vp-video')  as HTMLVideoElement
  const skipEl   = overlay.querySelector('.vp-skip')   as HTMLElement
  const unmuteEl = overlay.querySelector('.vp-unmute') as HTMLElement
  video.style.objectFit = fit

  let _playing   = false
  let _resolve: ((r: VideoPlayResult) => void) | null = null
  let _skipArmed = false
  let _skipTimer: ReturnType<typeof setTimeout> | null = null

  function onKey(e: KeyboardEvent) {
    if (!skippable || !_skipArmed) return
    if (e.key === 'Escape' || e.key === ' ') { e.preventDefault(); finish('skipped') }
  }
  function onClick() {
    if (!unmuteEl.hidden) { video.muted = false; unmuteEl.hidden = true; return }
    if (skippable && _skipArmed) finish('skipped')
  }

  function finish(result: VideoPlayResult) {
    if (!_playing) return
    _playing = false
    if (_skipTimer) { clearTimeout(_skipTimer); _skipTimer = null }
    video.pause()
    overlay.classList.remove('vp-visible')
    document.removeEventListener('keydown', onKey)
    overlay.removeEventListener('click', onClick)
    const r = _resolve; _resolve = null
    r?.(result)
  }

  function play(source: string | MediaStream, playOpts: VideoPlayOpts = {}): Promise<VideoPlayResult> {
    if (_playing) finish('skipped')   // one clip at a time — cut the previous short
    return new Promise<VideoPlayResult>((resolve) => {
      _resolve  = resolve
      _playing  = true
      _skipArmed = skipDelay <= 0
      unmuteEl.hidden = true
      skipEl.textContent = skippable ? skipHint : ''
      skipEl.style.opacity = _skipArmed ? '1' : '0'

      video.loop  = !!playOpts.loop
      video.muted = !!playOpts.muted
      if (playOpts.poster) video.poster = playOpts.poster
      if (typeof source === 'string') { video.srcObject = null; video.src = source }
      else { video.removeAttribute('src'); video.srcObject = source }
      video.currentTime = 0

      overlay.classList.add('vp-visible')
      video.addEventListener('ended', () => finish('ended'), { once: true })
      video.addEventListener('error', () => finish('error'), { once: true })
      document.addEventListener('keydown', onKey)
      overlay.addEventListener('click', onClick)

      if (skippable && skipDelay > 0) {
        _skipTimer = setTimeout(() => { _skipArmed = true; skipEl.style.opacity = '1' }, skipDelay * 1000)
      }

      // Autoplay-with-sound needs a user gesture in most browsers (see Gotchas
      // in ENGINE.md). If the browser rejects it, retry muted and let the
      // player tap the unmute affordance instead of the clip silently failing.
      video.play()?.catch(() => {
        video.muted = true
        unmuteEl.hidden = false
        video.play()?.catch(() => finish('error'))
      })
    })
  }

  function skip() { finish('skipped') }

  return {
    play, skip, stop: skip,
    unmute() { video.muted = false; unmuteEl.hidden = true },
    get playing() { return _playing },
    el: video,
    dispose() {
      finish('skipped')
      overlay.remove()
    },
  }
}

// ── In-world video texture ──────────────────────────────────────────────────
export interface VideoTextureOpts {
  loop?: boolean                    // default true — screens/monitors usually loop
  muted?: boolean                   // default true — no spatial-audio wiring here; opt in explicitly
  autoplay?: boolean                // default true
  colorSpace?: THREE.ColorSpace     // default THREE.SRGBColorSpace
}

export interface VideoTextureHandle {
  texture: THREE.VideoTexture
  video:   HTMLVideoElement
  play(): Promise<void> | void
  pause(): void
  /** If a muted-autoplay fallback kicked in, restore audio (call from a click/tap). */
  unmute(): void
  readonly playing: boolean
  /** True if this was asked to play unmuted but the browser blocked it and it
   *  auto-retried muted — same fallback createVideoPlayer does, but since an
   *  in-world screen has no built-in "click to unmute" overlay, the caller
   *  decides how to surface it (a GUI button, a HUD prompt, whatever fits). */
  readonly mutedFallback: boolean
  dispose(): void
}

// A THREE.VideoTexture re-samples the <video> element's current frame every
// render automatically (three.js checks `readyState` internally) — map it
// onto any material and it just plays, no per-frame update() call needed.
export function createVideoTexture(source: string | MediaStream, opts: VideoTextureOpts = {}): VideoTextureHandle {
  const video = document.createElement('video')
  video.crossOrigin = 'anonymous'
  video.loop = opts.loop ?? true
  video.muted = opts.muted ?? true
  video.playsInline = true
  if (typeof source === 'string') video.src = source
  else video.srcObject = source

  const texture = new THREE.VideoTexture(video)
  texture.colorSpace = opts.colorSpace ?? THREE.SRGBColorSpace
  texture.minFilter = THREE.LinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.generateMipmaps = false

  let _mutedFallback = false
  function attemptPlay() {
    return video.play()?.catch(() => {
      // Unmuted autoplay blocked outside a user gesture — retry muted (always
      // allowed) rather than silently failing to play at all.
      if (video.muted) return
      video.muted = true
      _mutedFallback = true
      video.play()?.catch(() => {})
    })
  }

  if (opts.autoplay ?? true) attemptPlay()

  return {
    texture, video,
    play()  { return attemptPlay() },
    pause() { video.pause() },
    unmute() { video.muted = false; _mutedFallback = false },
    get playing() { return !video.paused },
    get mutedFallback() { return _mutedFallback },
    dispose() {
      video.pause()
      video.removeAttribute('src')
      video.srcObject = null
      texture.dispose()
    },
  }
}
