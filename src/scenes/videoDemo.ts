import * as THREE from 'three'
import { createVideoPlayer, createVideoTexture } from '../engine/index.js'
import type { VideoPlayer, VideoTextureHandle } from '../engine/video.js'
import type { DemoCtx } from './types.js'

const OFFSET_X = 2700

export function createVideoScene(ctx: DemoCtx) {
  const group = new THREE.Group()
  group.position.set(OFFSET_X, 0, 0)
  let folder: any = null
  let _active = false

  // Floor + a monitor "prop" the in-world video texture gets mapped onto.
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(12, 12),
    new THREE.MeshStandardMaterial({ color: 0x1a1d2e, roughness: 0.95 }),
  )
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true
  group.add(floor)

  const standMat = new THREE.MeshStandardMaterial({ color: 0x30364a, roughness: 0.7 })
  const stand = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.1, 0.3), standMat)
  stand.position.set(0, 0.55, 0)
  group.add(stand)

  const bezel = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.5, 0.12), standMat)
  bezel.position.set(0, 1.85, 0)
  group.add(bezel)

  const screenGeo = new THREE.PlaneGeometry(2.2, 1.24)
  const screenMat = new THREE.MeshBasicMaterial({ color: 0x000000 })   // .map set once the texture is ready
  const screen = new THREE.Mesh(screenGeo, screenMat)
  screen.position.set(0, 1.85, 0.07)
  group.add(screen)

  // ── Procedural "footage" — an animated canvas redrawn every frame and
  // captured live via canvas.captureStream(). No video asset needed for the
  // demo; a real project points createVideoTexture/createVideoPlayer at an
  // actual .mp4/.webm URL instead (see the FMV button below for that path). ──
  const canvas = document.createElement('canvas')
  canvas.width = 480; canvas.height = 270
  const cctx = canvas.getContext('2d')!
  let _canvasStream: MediaStream | null = null
  let _screenVideo: VideoTextureHandle | null = null

  function drawFrame(t: number) {
    const w = canvas.width, h = canvas.height
    const hue = (t * 20) % 360
    cctx.fillStyle = `hsl(${hue}, 45%, 18%)`
    cctx.fillRect(0, 0, w, h)
    cctx.fillStyle = `hsl(${(hue + 40) % 360}, 70%, 60%)`
    const bx = w / 2 + Math.sin(t * 1.4) * (w / 2 - 40)
    const by = h / 2 + Math.cos(t * 1.1) * (h / 2 - 40)
    cctx.beginPath(); cctx.arc(bx, by, 26, 0, Math.PI * 2); cctx.fill()
    cctx.fillStyle = 'rgba(255,255,255,0.9)'
    cctx.font = 'bold 22px monospace'
    cctx.fillText('DEMO FOOTAGE', 16, 34)
    cctx.font = '14px monospace'
    cctx.fillText(t.toFixed(1) + 's', 16, h - 16)
  }

  // ── FMV overlay: full-screen letterboxed playback with Esc/click skip. ─────
  const fmv: VideoPlayer = createVideoPlayer({ skipDelay: 0.4 })
  let _clipUrl: string | null = null   // memoized after the first recording
  let _recording = false

  async function recordClip(seconds = 2.5): Promise<string> {
    if (_clipUrl) return _clipUrl
    const stream = canvas.captureStream(30)
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' })
    const chunks: BlobPart[] = []
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }
    const done = new Promise<void>((res) => { recorder.onstop = () => res() })
    recorder.start()
    await new Promise((res) => setTimeout(res, seconds * 1000))
    recorder.stop()
    await done
    _clipUrl = URL.createObjectURL(new Blob(chunks, { type: 'video/webm' }))
    return _clipUrl
  }

  async function playCutscene() {
    if (_recording || fmv.playing) return
    _recording = true
    ctx.toast('Recording a short clip from the demo footage…')
    const url = await recordClip()
    _recording = false
    ctx.toast('Playing FMV cutscene — Esc or click to skip')
    const result = await fmv.play(url, { muted: false })
    ctx.toast(`Cutscene ${result}`)
  }

  let _t = 0

  return {
    async enter() {
      ctx.scene.add(group)
      _active = true
      _t = 0

      ctx.zoom.setDemo(OFFSET_X, 1.85, 3.6, OFFSET_X, 1.6, 0)

      // Created once, lazily, on first visit — re-entering the demo reuses the
      // same <video>/texture instead of leaking a fresh one every time.
      if (!_screenVideo) {
        _canvasStream = canvas.captureStream(30)
        _screenVideo = createVideoTexture(_canvasStream, { muted: true, loop: true })
        screenMat.map = _screenVideo.texture
        screenMat.color.set(0xffffff)
        screenMat.needsUpdate = true
      }

      folder = ctx.gui.addFolder('Video / FMV')
      folder.add({ play: () => playCutscene() }, 'play').name('▶ Play FMV cutscene')
      folder.add({ skip: () => fmv.skip() }, 'skip').name('Skip current clip')
      folder.add({ unmute: () => fmv.unmute() }, 'unmute').name('🔊 Unmute (if blocked)')
      folder.add({ back: () => ctx.scenes.go('menu') }, 'back').name('← Back to menu')
    },
    update(_time: number, dt: number) {
      if (!_active) return
      _t += dt
      drawFrame(_t)   // canvas.captureStream() picks up whatever was last drawn — redraw every frame
    },
    exit() {
      ctx.zoom.unfreeze()
      _active = false
      fmv.stop()
      ctx.scene.remove(group)
      folder?.destroy(); folder = null
    },
    dispose() {
      fmv.dispose()
      _screenVideo?.dispose()
      if (_clipUrl) URL.revokeObjectURL(_clipUrl)
    },
  }
}
