import * as THREE from 'three'
import { createGrid, createFogOfWar, createWaypointFollower, createMapMarkerLayer } from '../engine/index.js'
import type { DemoCtx } from './types.js'

const OFFSET_X = 1200
const COLS = 14, ROWS = 14, CELL = 1.1
const EXIT_COL = 12, EXIT_ROW = 12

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
    new THREE.MeshStandardMaterial({ color: 0x14142a, roughness: 0.9 })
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

  // Exit tile — glowing green marker at EXIT_COL, EXIT_ROW
  const exitMat = new THREE.MeshStandardMaterial({
    color: 0x00ff88, emissive: 0x00ff88, emissiveIntensity: 1.5,
    transparent: true, opacity: 0.75,
  })
  const exitTile = new THREE.Mesh(new THREE.BoxGeometry(CELL * 0.88, 0.07, CELL * 0.88), exitMat)
  exitTile.position.set(EXIT_COL * CELL, 0.05, EXIT_ROW * CELL)
  group.add(exitTile)

  // Patrol enemies
  const enemyMat = new THREE.MeshStandardMaterial({ color: 0xff3333, emissive: 0xff2200, emissiveIntensity: 0.6 })
  const enemyGeo = new THREE.SphereGeometry(0.28, 10, 8)

  const enemyMeshA = new THREE.Mesh(enemyGeo, enemyMat); enemyMeshA.castShadow = true; group.add(enemyMeshA)
  const enemyMeshB = new THREE.Mesh(enemyGeo, enemyMat); enemyMeshB.castShadow = true; group.add(enemyMeshB)

  const wp = (c: number, r: number) => ({ x: c * CELL, y: 0.4, z: r * CELL })
  const enemyFollowerA = createWaypointFollower(
    [wp(0,2), wp(3,2), wp(3,6), wp(0,6)], { speed: 2, loop: true }
  )
  const enemyFollowerB = createWaypointFollower(
    [wp(8,2), wp(11,2), wp(11,6), wp(8,6), wp(8,2)], { speed: 2.5, loop: true }
  )

  // Minimap layer
  const markers = createMapMarkerLayer(ctx.minimap)

  // Shared path + follower
  let follower: ReturnType<typeof createWaypointFollower> | null = null
  const startCell = { col: 0, row: 0 }
  let goalMarker: ReturnType<typeof markers.addAt> | null = null
  let _exitGoal = false
  let _won = false

  function setGoal(col: number, row: number) {
    const path = grid.findPath(startCell, { col, row }, { diagonal: false })
    if (!path || path.length < 2) { ctx.toast('No path found'); return }
    _exitGoal = col === EXIT_COL && row === EXIT_ROW
    _won = false
    grid.clearHighlights()
    grid.highlight([startCell], 0xffcc00, 0.8)
    grid.highlight([{ col, row }], _exitGoal ? 0x00ff88 : 0xff6644, 0.8)
    grid.highlight(path.slice(1, -1), 0x44aaff, 0.4)

    const waypoints = path.map(c => ({ x: c.col * CELL, y: 0.4, z: c.row * CELL }))
    follower?.pause()
    follower = createWaypointFollower(waypoints, { speed: 4, loop: false })
    goalMarker?.remove()
    goalMarker = markers.addAt('quest', OFFSET_X - (COLS * CELL) / 2 + col * CELL, row * CELL, 'Goal')

    ctx.toast(_exitGoal ? 'Heading for the exit! Watch for guards…' : `Path: ${path.length - 1} cells`)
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

  // ── Stone Dungeon Environment ─────────────────────────────────────────────

  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x252535, roughness: 0.95, metalness: 0.05 })

  // 1. Room outer walls
  const gridW = COLS * CELL   // 15.4
  const gridH = ROWS * CELL   // 15.4
  const cx = gridW / 2 - CELL / 2  // x-center of walls
  const cz = gridH / 2 - CELL / 2  // z-center of walls

  // North wall
  const northWall = new THREE.Mesh(new THREE.BoxGeometry(gridW + 3, 3, 0.5), stoneMat)
  northWall.position.set(cx, 1.5, -1.0)
  northWall.castShadow = true
  northWall.receiveShadow = true
  group.add(northWall)

  // South wall
  const southWall = new THREE.Mesh(new THREE.BoxGeometry(gridW + 3, 3, 0.5), stoneMat)
  southWall.position.set(cx, 1.5, gridH + 0.5)
  southWall.castShadow = true
  southWall.receiveShadow = true
  group.add(southWall)

  // West wall
  const westWall = new THREE.Mesh(new THREE.BoxGeometry(0.5, 3, gridH + 3), stoneMat)
  westWall.position.set(-1.0, 1.5, cz)
  westWall.castShadow = true
  westWall.receiveShadow = true
  group.add(westWall)

  // East wall
  const eastWall = new THREE.Mesh(new THREE.BoxGeometry(0.5, 3, gridH + 3), stoneMat)
  eastWall.position.set(gridW + 0.5, 1.5, cz)
  eastWall.castShadow = true
  eastWall.receiveShadow = true
  group.add(eastWall)

  // 2. Wall crenellations (top of north wall, 6 merlons spaced 2 apart)
  const merlonMat = new THREE.MeshStandardMaterial({ color: 0x252535, roughness: 0.95, metalness: 0.05 })
  for (let i = 0; i < 6; i++) {
    const merlon = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.7, 0.5), merlonMat)
    const merlonX = cx - 5 + i * 2
    merlon.position.set(merlonX, 3.35, -1.0)
    merlon.castShadow = true
    group.add(merlon)
  }

  // 3. Corner torches
  const torchPositions: [number, number, number][] = [
    [1,          0, 1         ],
    [gridW - 2,  0, 1         ],
    [1,          0, gridH - 2 ],
    [gridW - 2,  0, gridH - 2 ],
  ]

  const poleMat = new THREE.MeshStandardMaterial({ color: 0x3a2510, roughness: 0.9 })
  const flameMat = new THREE.MeshStandardMaterial({
    color: 0xff6600,
    emissive: new THREE.Color(0xff4400),
    emissiveIntensity: 1.2,
  })

  for (const [tx, ty, tz] of torchPositions) {
    // Pole
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.7, 6), poleMat)
    pole.position.set(tx, ty + 0.35, tz)
    pole.castShadow = true
    group.add(pole)

    // Flame
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.28, 6), flameMat)
    flame.position.set(tx, ty + 0.85, tz)
    group.add(flame)

    // Point light
    const light = new THREE.PointLight(0xff8833, 3.5, 9, 2)
    light.position.set(tx, ty + 0.9, tz)
    group.add(light)
  }

  // 4. Entrance arch (south wall gap)
  const archCX = gridW / 2  // 7.7
  const archZ = gridH + 0.55

  // Left pillar
  const leftPillar = new THREE.Mesh(new THREE.BoxGeometry(0.6, 3.5, 0.8), stoneMat)
  leftPillar.position.set(archCX - 1.5, 1.75, archZ)
  leftPillar.castShadow = true
  leftPillar.receiveShadow = true
  group.add(leftPillar)

  // Right pillar
  const rightPillar = new THREE.Mesh(new THREE.BoxGeometry(0.6, 3.5, 0.8), stoneMat)
  rightPillar.position.set(archCX + 1.5, 1.75, archZ)
  rightPillar.castShadow = true
  rightPillar.receiveShadow = true
  group.add(rightPillar)

  // Lintel
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.5, 0.8), stoneMat)
  lintel.position.set(archCX, 3.5, archZ)
  lintel.castShadow = true
  lintel.receiveShadow = true
  group.add(lintel)

  // ── End dungeon environment ───────────────────────────────────────────────

  return {
    enter() {
      ctx.scene.add(group)
      _active = true
      _exitGoal = false; _won = false
      grid.visible = true
      fog.visible = true
      fog.update(startCell)   // reveal starting position immediately
      walkerMesh.position.set(0, 0.4, 0)
      ctx.renderer.domElement.addEventListener('pointerdown', _onDown)
      ctx.renderer.domElement.addEventListener('pointerup', _onUp)

      ctx.zoom.setDemo(OFFSET_X, 18, 5, OFFSET_X, 0, 7)

      markers.add('waypoint', walkerMesh, 'Walker')

      folder = ctx.gui.addFolder('Navigation Demo')
      folder.add({ showFog() { fog.visible = !fog.visible; if (fog.visible) fog.update(startCell) } }, 'showFog').name('Toggle fog of war')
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

      frameOff = ctx.loop.onFrame((t: number, dt: number) => {
        if (!_active) return

        // Pulse the exit tile
        exitMat.emissiveIntensity = 1.2 + Math.sin(t * 3.5) * 0.6

        // Walker
        if (follower) {
          const moving = follower.update(dt)
          if (moving) {
            walkerMesh.position.set(follower.position.x, 0.4, follower.position.z)
          } else if (_exitGoal && !_won) {
            _won = true
            exitMat.emissiveIntensity = 4.0
            grid.highlight([{ col: EXIT_COL, row: EXIT_ROW }], 0xffdd00, 1.0)
            ctx.shake.addTrauma(0.5)
            ctx.toast('🏆 Escaped! Click Clear to reset')
          }
        }

        // Fog update
        const wCol = Math.round(walkerMesh.position.x / CELL)
        const wRow = Math.round(walkerMesh.position.z / CELL)
        if (fog.visible) fog.update({ col: wCol, row: wRow })

        // Patrol enemies — update position and hide when not visible to walker
        enemyFollowerA.update(dt)
        enemyMeshA.position.set(enemyFollowerA.position.x, 0.4, enemyFollowerA.position.z)
        enemyFollowerB.update(dt)
        enemyMeshB.position.set(enemyFollowerB.position.x, 0.4, enemyFollowerB.position.z)

        if (fog.visible) {
          const aCol = Math.round(enemyMeshA.position.x / CELL)
          const aRow = Math.round(enemyMeshA.position.z / CELL)
          enemyMeshA.visible = fog.isVisible(aCol, aRow)
          const bCol = Math.round(enemyMeshB.position.x / CELL)
          const bRow = Math.round(enemyMeshB.position.z / CELL)
          enemyMeshB.visible = fog.isVisible(bCol, bRow)
        } else {
          enemyMeshA.visible = true
          enemyMeshB.visible = true
        }
      })
    },
    exit() {
      ctx.zoom.unfreeze()
      _active = false
      grid.visible = false
      fog.visible = false
      enemyMeshA.visible = true; enemyMeshB.visible = true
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
