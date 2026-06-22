import type * as THREE from 'three'

export interface DemoCtx {
  THREE:    typeof THREE
  scene:    THREE.Scene
  camera:   THREE.PerspectiveCamera
  renderer: THREE.WebGLRenderer
  loop:     any
  gui:      any
  minimap:  any
  hud:      any
  audio:    any
  scenes:   any
  events:   any
  timer:    any
  shake:    any
  controls: any
  physics:  any
  zoom:     { freeze(): void; unfreeze(): void; setDemo(px: number, py: number, pz: number, tx: number, ty: number, tz: number): void }
  toast:        (msg: string) => void
  gameState:    any
  transition:   any
  debugOverlay: any
}
