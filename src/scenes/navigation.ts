import * as THREE from 'three'
import { createGrid, createFogOfWar, createWaypointFollower, createMapMarkerLayer } from '../engine/index.js'
import type { DemoCtx } from './types.js'

const OFFSET_X = 1200
const COLS = 14, ROWS = 14, CELL = 1.1

export function createNavigationScene(ctx: DemoCtx) {
  const group = new THREE.Group()
  group.position.set(OFFSET_X - (COLS * CELL) / 2, 0, -(ROWS * CELL) / 2)
  let folder: any = null
  let frameOff: (() => void) | null = null
  let _active = false

  // Grid
  const grid = createGrid(group as unknown as THREE.Scene, { cols: COLS, rows: ROWS, cellSize: CELL, y: 0.01 })

  // Fog of war
  const fog = createFogOfWar(group as unknown as THREE.Scene, grid, { sightRange: 4, y: 0.04 })
  fog.visible = false

  // Floor
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(COLS * CELL + 2, ROWS * CELL + 2),
    new THREE.MeshStandardMaterial({ color: 0x0c0c18, roughness: 0.9 })
  )
  floor.rotation.x = -Math.PI / 2
  floor.position.set((COLS * CELL) / 2 - CELL / 2, -0.01, (ROWS * CELL) / 2 - CELL / 2)
  floor.receiveShadow = true
  group.add(floor)

  // Obstacle walls (random)
  const walls: THREE.Mesh[] = []
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x334466, roughness: 0.7 })
  const BLOCKED: [number, number][] = [
    [4,2],[4,3],[4,4],[4,5],[4,6],
    [7,7],[7,8],[7,9],[7,10],
    [10,3],[10,4],[10,5],
    [2,9],[3,9],[3,10],
  ]
  for (const [col, row] of BLOCKED) {
    grid.setBlocked(col, row, true)
    const w = new THREE.Mesh(new THREE.BoxGeometry(CELL * 0.92, 1.2, CELL * 0.92), wallMat)
    w.position.set(col * CELL, 0.6, row * CELL)
    w.castShadow = true
    group.add(w)
    walls.push(w)
  }

  // Waypoint follower sphere
  const walkerMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.28, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0x44ffcc, emissive: 0x44ffcc, emissiveIntensity: 0.4 })
  )
  walkerMesh.position.set(0, 0.4, 0); walkerMesh.castShadow = true
  group.add(walkerMesh)

  // Minimap layer
  const markers = createMapMarkerLayer(ctx.minimap)

  // Shared path + follower
  let follower: ReturnType<typeof createWaypointFollower> | null = null
  const startCell = { col: 0, row: 0 }
  let goalMarker: ReturnType<typeof markers.addAt> | null = null

  function setGoal(col: number, row: number) {
    const path = grid.findPath(startCell, { col, row }, { diagonal: false })
    if (!path || path.length < 2) { ctx.toast('No path found'); return }
    grid.clearHighlights()
    grid.highlight([startCell], 0xffcc00, 0.8)
    grid.highlight([{ col, row }], 0xff6644, 0.8)
    grid.highlight(path.slice(1, -1), 0x44aaff, 0.4)

    const waypoints = path.map(c => ({ x: c.col * CELL, y: 0.4, z: c.row * CELL }))
    follower?.pause()
    follower = createWaypointFollower(waypoints, { speed: 4, loop: false })
    goalMarker?.remove()
    goalMarker = markers.addAt('quest', OFFSET_X - (COLS * CELL) / 2 + col * CELL, row * CELL, 'Goal')

    ctx.toast(`Path: ${path.length - 1} cells`)
  }

  // Click to pick grid cell
  const raycaster = new THREE.Raycaster()
  const _mouse = new THREE.Vector2()
  let _ptrDown = { x: 0, y: 0 }
  function _onDown(e: PointerEvent) { _ptrDown.x = e.clientX; _ptrDown.y = e.clientY }
  function _onUp(e: PointerEvent) {
    if (!_active) return
    if ((e.clientX - _ptrDown.x) ** 2 + (e.clientY - _ptrDown.y) ** 2 > 36) return
    _mouse.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1)
    raycaster.setFromCamera(_mouse, ctx.camera)
    const cell = grid.pick(e, ctx.camera, ctx.renderer)
    if (cell) setGoal(cell.col, cell.row)
  }
  return {
    enter() {
      ctx.scene.add(group)
      _active = true
      grid.visible = true
      ctx.renderer.domElement.addEventListener('pointerdown', _onDown)
      ctx.renderer.domElement.addEventListener('pointerup', _onUp)

      ctx.camera.position.set(OFFSET_X, 18, 5)
      ctx.zoom.freeze()
      ctx.camera.lookAt(OFFSET_X, 0, 7)

      markers.add('waypoint', walkerMesh, 'Walker')

      folder = ctx.gui.addFolder('Navigation Demo')
      folder.add({ showFog() { fog.visible = !fog.visible; fog.update({ col: startCell.col, row: startCell.row }) } }, 'showFog').name('Toggle fog of war')
      folder.add({ flowField() {
        const ff = grid.flowField(7, 7)
        ctx.toast(`Flow field: ${ff.size} cells`)
        grid.clearHighlights()
        grid.highlight([{ col: 7, row: 7 }], 0xffcc00, 0.9)
        ff.forEach((cell, _key) => { if (cell.col !== 7 || cell.row !== 7) grid.highlight([cell], 0x3366ff, 0.22) })
      } }, 'flowField').name('Show flow field (center)')
      folder.add({ range() {
        grid.clearHighlights()
        grid.highlight(grid.inRange(2, 2, 4, 'manhattan'), 0x44aaff, 0.25)
        grid.highlight(grid.inRange(2, 2, 4, 'chebyshev'), 0xff44ff, 0.15)
        grid.highlight([{ col: 2, row: 2 }], 0xffcc00, 0.8)
        ctx.toast('Blue=manhattan radius, Purple=chebyshev overlap')
      } }, 'range').name('Show range shapes')
      folder.add({ clearGrid() { grid.clearHighlights(); follower?.pause() } }, 'clearGrid').name('Clear highlights')
      folder.add({ tip: 'Click grid cells to pathfind!' }, 'tip').name('Tip: click grid →').disable()
      folder.add({ back: () => ctx.scenes.go('menu') }, 'back').name('← Back to menu')

      frameOff = ctx.loop.onFrame((_t: number, dt: number) => {
        if (!_active || !follower) return
        if (follower.update(dt)) walkerMesh.position.set(follower.position.x, 0.4, follower.position.z)
        if (fog.visible) fog.update({ col: Math.round(walkerMesh.position.x / CELL), row: Math.round(walkerMesh.position.z / CELL) })
      })
    },
    exit() {
      ctx.zoom.unfreeze()
      _active = false
      grid.visible = false
      fog.visible = false
      goalMarker?.remove()
      markers.removeAll()
      ctx.scene.remove(group)
      ctx.renderer.domElement.removeEventListener('pointerdown', _onDown)
      ctx.renderer.domElement.removeEventListener('pointerup', _onUp)
      folder?.destroy(); folder = null
      frameOff?.(); frameOff = null
    },
  }
}
