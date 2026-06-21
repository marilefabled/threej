// Fog of War — grid-integrated visibility mask rendered as a transparent overlay.
// Tracks which cells are currently visible (line-of-sight from a viewer) and which
// have been explored (ever seen). Uses a custom shader so opacity varies per cell
// without creating one mesh per cell.
//
//   const fog = createFogOfWar(scene, grid, { sightRange: 5 })
//   fog.visible = true
//
//   loop.onFrame(() => {
//     fog.update(viewerCell)        // recomputes LoS from that cell each frame
//   })
//
//   if (fog.isVisible(enemy.col, enemy.row)) renderEnemy()

import * as THREE from 'three';
import type { Grid, Cell } from './grid.js';

export interface FogOfWarOpts {
  sightRange?:      number   // default 5 — max range of vision
  unseenOpacity?:   number   // default 0.88 — cells never visited
  exploredOpacity?: number   // default 0.45 — visited but not currently visible
  color?:           number   // fog colour (hex), default 0x000000 (black)
  y?:               number   // world-Y of the fog plane, default 0.05
}

export interface FogOfWar {
  /** Recompute visibility from viewerCell. Call once per frame (or on move). */
  update(viewer: Cell, range?: number): void
  /** Mark every cell as visible and explored. */
  revealAll(): void
  /** Mark all cells as not currently visible (explored state preserved). */
  hideAll(): void
  isVisible(col: number, row: number): boolean
  isExplored(col: number, row: number): boolean
  /** Show or hide the fog mesh. */
  visible: boolean
  dispose(): void
}

// ── Implementation ─────────────────────────────────────────────────────────

export function createFogOfWar(
  scene: THREE.Scene,
  grid:  Grid,
  opts:  FogOfWarOpts = {},
): FogOfWar {
  const { cols, rows, cellSize } = grid
  const total          = cols * rows
  const y              = opts.y              ?? 0.05
  const unseenAlpha    = opts.unseenOpacity  ?? 0.88
  const exploredAlpha  = opts.exploredOpacity ?? 0.45
  const defaultRange   = opts.sightRange     ?? 5

  // One quad (4 verts, 2 tris) per cell — shader reads per-vertex fogOpacity.
  const positions = new Float32Array(total * 4 * 3)
  const indexBuf: number[] = []
  const opacities = new Float32Array(total * 4)

  for (let col = 0; col < cols; col++) {
    for (let row = 0; row < rows; row++) {
      const i  = row * cols + col
      const v  = i * 4
      const cx = grid.origin.x + (col + 0.5) * cellSize
      const cz = grid.origin.z + (row + 0.5) * cellSize
      const h  = cellSize * 0.499   // slight inset avoids z-fighting with grid lines

      positions[v*3+ 0]=cx-h; positions[v*3+ 1]=y; positions[v*3+ 2]=cz-h
      positions[v*3+ 3]=cx+h; positions[v*3+ 4]=y; positions[v*3+ 5]=cz-h
      positions[v*3+ 6]=cx+h; positions[v*3+ 7]=y; positions[v*3+ 8]=cz+h
      positions[v*3+ 9]=cx-h; positions[v*3+10]=y; positions[v*3+11]=cz+h

      indexBuf.push(v,v+1,v+2, v,v+2,v+3)
      opacities[v]=opacities[v+1]=opacities[v+2]=opacities[v+3]=unseenAlpha
    }
  }

  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geom.setIndex(indexBuf)
  const opAttr = new THREE.BufferAttribute(opacities, 1)
  geom.setAttribute('fogOpacity', opAttr)

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite:  false,
    uniforms: { uColor: { value: new THREE.Color(opts.color ?? 0x000000) } },
    vertexShader: `
      attribute float fogOpacity;
      varying float vAlpha;
      void main() {
        vAlpha = fogOpacity;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      varying float vAlpha;
      void main() { gl_FragColor = vec4(uColor, vAlpha); }
    `,
  })

  const mesh = new THREE.Mesh(geom, mat)
  mesh.visible = false   // off by default — caller enables when ready
  scene.add(mesh)

  const visArr  = new Uint8Array(total)   // 1 = currently in LoS
  const explArr = new Uint8Array(total)   // 1 = ever seen

  function setCellAlpha(idx: number, alpha: number) {
    const v = idx * 4
    opacities[v]=opacities[v+1]=opacities[v+2]=opacities[v+3]=alpha
  }

  return {
    update(viewer, range = defaultRange) {
      // Clear current LoS (explored cells keep dim fog, unseen stay fully hidden)
      for (let i = 0; i < total; i++) {
        if (visArr[i]) { visArr[i] = 0; setCellAlpha(i, explArr[i] ? exploredAlpha : unseenAlpha) }
      }
      // The viewer always sees their own cell
      if (grid.inBounds(viewer.col, viewer.row)) {
        const si = viewer.row * cols + viewer.col
        visArr[si] = 1; explArr[si] = 1; setCellAlpha(si, 0)
      }
      // Recompute LoS for all cells in range (inRange excludes the origin cell)
      for (const cell of grid.inRange(viewer.col, viewer.row, range)) {
        if (grid.lineOfSight(viewer, cell)) {
          const i = cell.row * cols + cell.col
          visArr[i] = 1; explArr[i] = 1; setCellAlpha(i, 0)
        }
      }
      opAttr.needsUpdate = true
    },

    revealAll() {
      for (let i = 0; i < total; i++) { visArr[i]=1; explArr[i]=1; setCellAlpha(i, 0) }
      opAttr.needsUpdate = true
    },

    hideAll() {
      for (let i = 0; i < total; i++) { visArr[i]=0; setCellAlpha(i, explArr[i] ? exploredAlpha : unseenAlpha) }
      opAttr.needsUpdate = true
    },

    isVisible(col, row)  { return !!visArr[row * cols + col] },
    isExplored(col, row) { return !!explArr[row * cols + col] },

    get visible()  { return mesh.visible },
    set visible(v) { mesh.visible = v },

    dispose() { scene.remove(mesh); geom.dispose(); mat.dispose() },
  }
}
