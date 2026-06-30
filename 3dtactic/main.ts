// 3dtactic — composition root (glue). Wires the engine (scene, grid, loop,
// shake, particles, timers) to the content (board, units) and the rules (game).

import * as THREE from 'three'
import {
  createScene, addLighting, createGrid, createLoop, createShake,
  createParticles, createTimers, createAudio,
} from '../src/engine/index.js'
import type { Cell } from '../src/engine/index.js'
import {
  parseArena, buildBoard, makePlayerMesh, makeEnemyMesh, TILE_DEFS,
  type Unit, type TileType,
} from './board.js'
import { createGame, TUNE, type FxHooks, type GamePhase } from './game.js'

// ── Scene / engine scaffolding ───────────────────────────────────────────────
const { renderer, scene, camera, controls } = createScene({
  fov: 42,
  cameraPos: new THREE.Vector3(0, 12, -10.5),
  target: new THREE.Vector3(0, 0, 0),
  background: 0x07070f,
  fog: [26, 60],
})
controls.maxPolarAngle = Math.PI * 0.46
controls.minDistance = 8
controls.maxDistance = 26
addLighting(scene)

const loop   = createLoop(renderer)
const shake  = createShake(camera, { maxOffset: 0.45, maxRoll: 0.05, traumaDecay: 1.4 })
const timer  = createTimers()
const vfx    = createParticles(scene, { max: 400, gravity: -3, drag: 1.5 })
const audio  = createAudio({ volume: 0.5 })
audio.tone('hit',   { freq: 220, type: 'noise', dur: 0.14, decay: 20 })
audio.tone('step',  { freq: 320, dur: 0.06 })
audio.tone('kill',  { freq: 90,  type: 'noise', dur: 0.3, decay: 12 })
audio.tone('hurt',  { freq: 160, type: 'square', dur: 0.12, decay: 14 })
audio.tone('reset', { freq: 540, dur: 0.1 })

// ── Grid + board ──────────────────────────────────────────────────────────────
const arena = parseArena()
const CELL = 1.4
const grid = createGrid(scene, {
  cols: arena.cols, rows: arena.rows, cellSize: CELL,
  lineColor: 0x2a3a5a, lineOpacity: 0.5,
})
const board = buildBoard(scene, grid, arena)

// ── Units ────────────────────────────────────────────────────────────────────
function place(mesh: THREE.Group, col: number, row: number) {
  const p = grid.cellToWorld(col, row)
  mesh.position.set(p.x, 0, p.z)
}

const playerMesh = makePlayerMesh()
scene.add(playerMesh)
const player: Unit = {
  id: 'player', team: 'player',
  col: arena.playerStart.col, row: arena.playerStart.row,
  hp: TUNE.playerHp, maxHp: TUNE.playerHp, mesh: playerMesh, alive: true,
}
place(playerMesh, player.col, player.row)

const enemies: Unit[] = arena.enemyStarts.map((c, i) => {
  const m = makeEnemyMesh()
  scene.add(m)
  place(m, c.col, c.row)
  return { id: `enemy${i}`, team: 'enemy' as const, col: c.col, row: c.row, hp: TUNE.enemyHp, maxHp: TUNE.enemyHp, mesh: m, alive: true }
})

// ── Animation: movers along a path ─────────────────────────────────────────────
interface Mover { unit: Unit; pts: THREE.Vector3[]; i: number; onArrive: () => void }
const movers: Mover[] = []
const animating = new Set<Unit>()
const _tmp = new THREE.Vector3()

function startMove(unit: Unit, path: Cell[], onArrive: () => void) {
  const pts = path.map(c => { const w = grid.cellToWorld(c.col, c.row); return new THREE.Vector3(w.x, 0, w.z) })
  animating.add(unit)
  movers.push({ unit, pts, i: 1, onArrive })
}

function updateMovers(dt: number) {
  const speed = 7
  for (let m = movers.length - 1; m >= 0; m--) {
    const mv = movers[m]
    const target = mv.pts[mv.i]
    const pos = mv.unit.mesh.position
    _tmp.copy(target).sub(pos)
    const dist = _tmp.length()
    const stepLen = speed * dt
    if (dist <= stepLen) {
      pos.copy(target)
      mv.i++
      if (mv.i >= mv.pts.length) {
        movers.splice(m, 1)
        animating.delete(mv.unit)
        mv.onArrive()
      }
    } else {
      _tmp.multiplyScalar(stepLen / dist)
      pos.add(_tmp)
      mv.unit.mesh.lookAt(target.x, 0, target.z)
    }
  }
}

// ── Floating damage numbers (DOM) ───────────────────────────────────────────────
const floatLayer = document.getElementById('floats')!
function popFloat(world: THREE.Vector3, text: string, color: string) {
  _tmp.copy(world).project(camera)
  const x = (_tmp.x * 0.5 + 0.5) * window.innerWidth
  const y = (-_tmp.y * 0.5 + 0.5) * window.innerHeight
  const el = document.createElement('div')
  el.className = 'dmg-float'
  el.textContent = text
  el.style.cssText = `left:${x}px;top:${y}px;color:${color}`
  floatLayer.appendChild(el)
  setTimeout(() => el.remove(), 900)
}
function unitWorld(u: Unit): THREE.Vector3 {
  return _tmp2.set(u.mesh.position.x, 1.4, u.mesh.position.z).clone()
}
const _tmp2 = new THREE.Vector3()

function flash(u: Unit, color: number) {
  u.mesh.traverse(o => {
    const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial
    if (mat?.emissive) {
      const orig = mat.emissiveIntensity
      mat.emissiveIntensity = 2.2
      timer.after(0.18, () => { mat.emissiveIntensity = orig })
    }
  })
}

// ── HUD ─────────────────────────────────────────────────────────────────────
const el = (id: string) => document.getElementById(id)!
const hud = {
  flowBar: el('flow-bar'), flowVal: el('flow-val'),
  hpBar: el('hp-bar'), hpVal: el('hp-val'),
  chain: el('chain'), status: el('status'), log: el('log'),
  enemies: el('enemy-count'), endBtn: el('end-turn') as HTMLButtonElement,
  banner: el('banner'),
}

function flowColor(f: number): string {
  if (f > 66) return '#33e0ff'
  if (f > 33) return '#ffcc33'
  return '#ff5544'
}

function updateHud() {
  const f = game.flow
  hud.flowBar.style.width = `${f}%`
  hud.flowBar.style.background = flowColor(f)
  hud.flowVal.textContent = `${Math.round(f)}`
  const hpPct = (player.hp / player.maxHp) * 100
  hud.hpBar.style.width = `${hpPct}%`
  hud.hpVal.textContent = `${player.hp}/${player.maxHp}`
  hud.chain.textContent = game.chain > 0 ? `STRING ×${game.chain}` : ''
  const aliveEnemies = enemies.filter(e => e.alive).length
  hud.enemies.textContent = `FOES ${aliveEnemies}`
  hud.endBtn.disabled = game.phase !== 'player' || game.busy

  if (game.phase === 'player') {
    hud.status.textContent = game.armed
      ? '⚔ ARMED — strike a foe, or move'
      : '↪ SPENT — move to re-arm, or end turn'
    hud.status.style.color = game.armed ? '#9fe7ff' : '#ffcc88'
  } else if (game.phase === 'enemy') {
    hud.status.textContent = '… foes acting'
    hud.status.style.color = '#ff8888'
  }
}

function banner(text: string, color: string) {
  hud.banner.textContent = text
  hud.banner.style.color = color
  hud.banner.classList.add('show')
}

// ── Highlights ───────────────────────────────────────────────────────────────
function refresh() {
  grid.clearHighlights()
  grid.highlight([{ col: player.col, row: player.row }], 0x33ddff, 0.22)
  if (game.phase === 'player' && !game.busy) {
    const reach = game.reachable(player, TUNE.moveRange)
    const cells = [...reach.values()].map(p => p[p.length - 1])
    if (cells.length) grid.highlight(cells, 0x3366ff, 0.2)
    const tgts = game.strikeTargets()
    if (tgts.length) grid.highlight(tgts.map(u => ({ col: u.col, row: u.row })), 0xff3344, 0.5)
  }
  syncMeshes()
  updateHud()
}

function syncMeshes() {
  for (const u of [player, ...enemies]) {
    if (!u.alive) { u.mesh.visible = false; continue }
    if (animating.has(u)) continue
    const p = grid.cellToWorld(u.col, u.row)
    u.mesh.position.set(p.x, 0, p.z)
  }
}

// ── Game wiring ─────────────────────────────────────────────────────────────
const fx: FxHooks = {
  onLog: msg => { if (msg) hud.log.textContent = msg },
  onDamage: (u, amt, kind) => {
    const color = kind === 'enemy' ? '#ff5544' : kind === 'spike' ? '#ff8833' : kind === 'collide' ? '#ffbb44' : '#ffffff'
    popFloat(unitWorld(u), `−${amt}`, color)
    flash(u, 0xffffff)
    if (u.team === 'player') { shake.addTrauma(0.4); audio.play('hurt') }
    else { shake.addTrauma(0.18); audio.play('hit') }
    vfx.burst(unitWorld(u), 10, { speed: 2.2, spread: 0.8, up: 0.6, life: 0.4, size: 0.14, color: kind === 'enemy' ? 0xff4444 : 0xffddaa })
  },
  onMove: (u, path, onArrive) => { audio.play('step'); startMove(u, path, onArrive) },
  onKill: (u, cause) => {
    audio.play('kill'); shake.addTrauma(0.55)
    popFloat(unitWorld(u), cause === 'pit' ? 'PIT!' : 'DOWN', '#ff3344')
    vfx.burst(unitWorld(u), 26, { speed: 3.2, spread: 1, up: 0.8, life: 0.6, size: 0.18, color: 0xff5533 })
    u.mesh.visible = false
  },
  onStrike: (a, t) => {
    audio.play('hit')
    const mid = _tmp2.copy(a.mesh.position).lerp(t.mesh.position, 0.5); mid.y = 1
    vfx.burst(mid.clone(), 8, { speed: 1.6, spread: 0.5, up: 0.3, life: 0.3, size: 0.12, color: 0x88ccff })
  },
  onFlow: () => updateHud(),
  onState: () => refresh(),
  onPhase: p => onPhase(p),
  onEnemyAct: (u, kind) => { if (kind === 'attack') flash(u, 0xffaa00) },
}

const game = createGame(grid, arena, fx)
game.setPlayer(player)
game.addUnit(player)
for (const e of enemies) game.addUnit(e)

function onPhase(p: GamePhase) {
  if (p === 'won') { banner('CLEARED', '#7fffd4'); hud.status.textContent = 'All foes down.' }
  else if (p === 'lost') { banner('YOU FELL', '#ff5544'); hud.status.textContent = 'Defeated.' }
  else if (p === 'enemy') { hud.banner.classList.remove('show') }
  else if (p === 'player') { audio.play('reset') }
  updateHud()
}

// ── Input ────────────────────────────────────────────────────────────────────
let downX = 0, downY = 0
renderer.domElement.addEventListener('pointerdown', e => { downX = e.clientX; downY = e.clientY })
renderer.domElement.addEventListener('pointerup', e => {
  if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return  // was an orbit drag
  if (game.phase !== 'player' || game.busy) return
  const cell = grid.pick(e, camera, renderer)
  if (!cell) return

  // strike if the clicked cell holds a strikeable enemy
  const enemy = game.strikeTargets().find(u => u.col === cell.col && u.row === cell.row)
  if (enemy) { game.strike(enemy); return }

  // otherwise try to move there
  game.moveTo(cell)
})

hud.endBtn.addEventListener('click', () => game.endTurn())

// restart
document.getElementById('restart')!.addEventListener('click', () => location.reload())

// ── Tile legend ────────────────────────────────────────────────────────────────
const legend = document.getElementById('legend')!
for (const t of ['conduit', 'spike', 'pillar', 'pit', 'slick'] as TileType[]) {
  const d = TILE_DEFS[t]
  const row = document.createElement('div')
  row.className = 'legend-row'
  row.innerHTML = `<span class="lg-glyph" style="color:#${d.color.toString(16).padStart(6, '0')}">${d.glyph}</span> <b>${d.label}</b> — ${d.desc}`
  legend.appendChild(row)
}

// ── Render loop ──────────────────────────────────────────────────────────────
loop.onFrame((t, dt) => {
  timer.update(dt)
  updateMovers(dt)
  ;(board.group.userData as any).pulse?.(t)
  controls.update()
  shake.update(dt)   // last, after controls
})
loop.setRender(() => renderer.render(scene, camera))
loop.start()

refresh()
updateHud()

// expose for debugging
;(window as any).tactic = { game, grid, arena }
