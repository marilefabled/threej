// 3dtactic — composition root (glue). Wires the engine (scene, grid, loop, shake,
// particles, timers, audio) to the content (board, units) and the rules (game).

import * as THREE from 'three'
import {
  createScene, addLighting, createGrid, createLoop, createShake,
  createParticles, createTimers, createAudio,
} from '../src/engine/index.js'
import type { Cell } from '../src/engine/index.js'
import {
  parseArena, buildBoard, makeHeroMesh, makeEnemyMesh, TILE_DEFS, EMBER_COLOR,
  type Unit, type TileType, type EnemyKind,
} from './board.js'
import { createGame, TUNE, type FxHooks, type GamePhase } from './game.js'
import { createRun, pickUpgradeAuto, type UpgradeDef, type RunHooks } from './run.js'
import { decide, perform, describe } from './sim/policy.js'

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

const loop  = createLoop(renderer)
const shake = createShake(camera, { maxOffset: 0.45, maxRoll: 0.05, traumaDecay: 1.4 })
const timer = createTimers()
const vfx   = createParticles(scene, { max: 500, gravity: -3, drag: 1.5 })
const audio = createAudio({ volume: 0.5 })
audio.tone('hit',    { freq: 220, type: 'noise', dur: 0.14, decay: 20 })
audio.tone('step',   { freq: 320, dur: 0.06 })
audio.tone('kill',   { freq: 90,  type: 'noise', dur: 0.3, decay: 12 })
audio.tone('hurt',   { freq: 160, type: 'square', dur: 0.12, decay: 14 })
audio.tone('reset',  { freq: 540, dur: 0.1 })
audio.tone('dash',   { freq: 440, type: 'noise', dur: 0.16, decay: 16 })
audio.tone('charge', { freq: 720, dur: 0.14 })
audio.tone('finish', { freq: 300, type: 'square', dur: 0.32, decay: 8 })

// ── Grid + board ──────────────────────────────────────────────────────────────
const arena = parseArena()
const CELL = 1.4
const grid = createGrid(scene, { cols: arena.cols, rows: arena.rows, cellSize: CELL, lineColor: 0x2a3a5a, lineOpacity: 0.5 })
const board = buildBoard(scene, grid, arena)

// ── Units — one hero; foes are mostly rushers with one ranged "zoner" ──────────
function place(mesh: THREE.Group, col: number, row: number) {
  const p = grid.cellToWorld(col, row); mesh.position.set(p.x, 0, p.z)
}

const playerMesh = makeHeroMesh()
scene.add(playerMesh)
const player: Unit = {
  id: 'player', team: 'player',
  col: arena.playerStart.col, row: arena.playerStart.row,
  hp: TUNE.playerHp, maxHp: TUNE.playerHp, mesh: playerMesh, alive: true,
}
place(playerMesh, player.col, player.row)

// pool of reusable foe slots — the wave/run controller assigns each slot's
// archetype (and swaps its mesh) at the start of every wave.
const enemies: Unit[] = arena.enemyStarts.map((c, i) => {
  const kind: EnemyKind = 'rusher'
  const m = makeEnemyMesh(kind); scene.add(m); place(m, c.col, c.row)
  const hp = TUNE.enemy[kind].hp
  return { id: `enemy${i}`, team: 'enemy' as const, kind, col: c.col, row: c.row, hp, maxHp: hp, mesh: m, alive: true }
})

function setEnemyKind(u: Unit, kind: EnemyKind) {
  if (u.kind === kind) return
  scene.remove(u.mesh)
  u.mesh = makeEnemyMesh(kind)
  scene.add(u.mesh)
  u.kind = kind
}

// ── Enemy tags — world-anchored kind label + HP bar over every foe ──────────────
// The single biggest "what's happening?" gap: no way to read a foe's HP or archetype
// at a glance. One persistent DOM tag per enemy slot, repositioned every frame.
const KIND_LABEL: Record<EnemyKind, string> = { rusher: 'RUSHER', zoner: 'ZONER', bruiser: 'BRUISER' }
const KIND_COLOR: Record<EnemyKind, string> = { rusher: '#ff6a4a', zoner: '#ff5fd4', bruiser: '#ffb13a' }
const tagsLayer = document.getElementById('enemy-tags')!
const enemyTags = enemies.map(() => {
  const wrap = document.createElement('div'); wrap.className = 'enemy-tag'
  wrap.innerHTML = `<span class="kind"></span><div class="bar-bg"><div class="bar-fill"></div></div>`
  tagsLayer.appendChild(wrap)
  return { wrap, kind: wrap.querySelector('.kind') as HTMLElement, fill: wrap.querySelector('.bar-fill') as HTMLElement }
})
function updateEnemyTags() {
  enemies.forEach((u, i) => {
    const tag = enemyTags[i]
    if (!started || !u.alive) { tag.wrap.style.display = 'none'; return }
    tag.wrap.style.display = 'flex'
    _tmp2.set(u.mesh.position.x, 2.05, u.mesh.position.z).project(camera)
    tag.wrap.style.left = `${(_tmp2.x * 0.5 + 0.5) * innerWidth}px`
    tag.wrap.style.top = `${(-_tmp2.y * 0.5 + 0.5) * innerHeight}px`
    const kind = u.kind ?? 'rusher'
    tag.kind.textContent = KIND_LABEL[kind]
    tag.kind.style.color = KIND_COLOR[kind]
    tag.fill.style.width = `${Math.max(0, (u.hp / u.maxHp) * 100)}%`
    tag.fill.style.background = KIND_COLOR[kind]
  })
}

// ── Movers (animate units along a path) ────────────────────────────────────────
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
  const speed = 8
  for (let m = movers.length - 1; m >= 0; m--) {
    const mv = movers[m]; const target = mv.pts[mv.i]; const pos = mv.unit.mesh.position
    _tmp.copy(target).sub(pos); const d = _tmp.length(); const step = speed * dt
    if (d <= step) {
      pos.copy(target); mv.i++
      if (mv.i >= mv.pts.length) { movers.splice(m, 1); animating.delete(mv.unit); mv.onArrive() }
    } else { _tmp.multiplyScalar(step / d); pos.add(_tmp); mv.unit.mesh.lookAt(target.x, 0, target.z) }
  }
}

// ── Floating numbers + flashes ──────────────────────────────────────────────────
const floatLayer = document.getElementById('floats')!
const _tmp2 = new THREE.Vector3()
function unitWorld(u: Unit): THREE.Vector3 { return new THREE.Vector3(u.mesh.position.x, 1.4, u.mesh.position.z) }
function cellWorld(c: Cell): THREE.Vector3 { const w = grid.cellToWorld(c.col, c.row); return new THREE.Vector3(w.x, 1, w.z) }

function popFloat(world: THREE.Vector3, text: string, color: string, big = false) {
  _tmp2.copy(world).project(camera)
  const el = document.createElement('div')
  el.className = 'dmg-float' + (big ? ' big' : '')
  el.textContent = text
  el.style.cssText = `left:${(_tmp2.x * 0.5 + 0.5) * innerWidth}px;top:${(-_tmp2.y * 0.5 + 0.5) * innerHeight}px;color:${color}`
  floatLayer.appendChild(el)
  setTimeout(() => el.remove(), 950)
}
function flash(u: Unit) {
  u.mesh.traverse(o => {
    const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial
    if (mat?.emissive) { const orig = mat.emissiveIntensity; mat.emissiveIntensity = 2.4; timer.after(0.16, () => { mat.emissiveIntensity = orig }) }
  })
}

// ── HUD refs ────────────────────────────────────────────────────────────────────
const el = (id: string) => document.getElementById(id)!
const hud = {
  flowBar: el('flow-bar'), flowVal: el('flow-val'),
  hpBar: el('hp-bar'), hpVal: el('hp-val'),
  styleBar: el('style-bar'), pips: el('pips'),
  chain: el('chain'), status: el('status'), log: el('log'),
  enemies: el('enemy-count'), endBtn: el('end-turn') as HTMLButtonElement,
  finBtn: el('finisher') as HTMLButtonElement, dashBtn: el('dash') as HTMLButtonElement,
  banner: el('banner'),
}

function flowColor(f: number) { return f > 66 ? '#33e0ff' : f > 33 ? '#ffcc33' : '#ff5544' }

function updateHud() {
  const f = game.flow
  hud.flowBar.style.width = `${f}%`; hud.flowBar.style.background = flowColor(f); hud.flowVal.textContent = `${Math.round(f)}`
  const hpPct = (player.hp / player.maxHp) * 100
  hud.hpBar.style.width = `${hpPct}%`; hud.hpBar.style.background = hpPct > 33 ? '#4ade80' : '#ff5544'; hud.hpVal.textContent = `${player.hp}/${player.maxHp}`
  hud.styleBar.style.width = `${game.style}%`
  hud.pips.innerHTML = Array.from({ length: TUNE.finisherCap }, (_, i) => `<span class="pip${i < game.finishers ? ' on' : ''}">◆</span>`).join('')
  hud.chain.textContent = game.chain > 0 ? `STRING ×${game.chain}` : ''
  hud.enemies.textContent = `FOES ${enemies.filter(e => e.alive).length}`

  const idle = game.phase === 'player' && !game.busy
  const finReady = game.finisherReady()
  hud.finBtn.classList.toggle('ready', finReady)
  hud.finBtn.disabled = !finReady || !idle
  const dashReady = game.canDash()
  hud.dashBtn.classList.toggle('ready', dashReady)
  hud.dashBtn.disabled = !dashReady || !idle
  hud.dashBtn.textContent = dashReady ? '⟶ DASH  [D]' : `⟶ DASH  ${game.dashCd}`
  hud.endBtn.disabled = !idle

  if (game.phase === 'player') {
    const danger = game.threatAt(player.col, player.row) > 0
    if (danger) { hud.status.textContent = '⚠ DANGER — you are in a threatened tile, move off!'; hud.status.style.color = '#ff6a5a' }
    else {
      hud.status.textContent = !game.armed
        ? '↪ SPENT — move to re-arm, or end turn'
        : game.vaultLoaded ? '↟ VAULT LOADED — your next strike is free'
        : game.moved ? '⚔ ARMED — strike a foe, or end turn (moved)'
        : '⚔ ARMED — strike, move, or DASH'
      hud.status.style.color = game.armed ? '#9fe7ff' : '#ffcc88'
    }
  } else if (game.phase === 'enemy') { hud.status.textContent = '… foes acting'; hud.status.style.color = '#ff8888' }
}

function banner(text: string, color: string) { hud.banner.textContent = text; hud.banner.style.color = color; hud.banner.classList.add('show') }

// ── Ember visuals ────────────────────────────────────────────────────────────────
const emberMeshes = new Map<string, THREE.Mesh>()
const emberGeo = new THREE.BoxGeometry(CELL * 0.8, 0.05, CELL * 0.8)
const emberMat = new THREE.MeshStandardMaterial({ color: EMBER_COLOR, emissive: new THREE.Color(EMBER_COLOR), emissiveIntensity: 1.1, transparent: true, opacity: 0.9 })
function syncEmbers() {
  const want = new Set(game.emberCells().map(c => `${c.col}:${c.row}`))
  for (const [k, m] of emberMeshes) if (!want.has(k)) { scene.remove(m); emberMeshes.delete(k) }
  for (const c of game.emberCells()) {
    const k = `${c.col}:${c.row}`
    if (!emberMeshes.has(k)) {
      const m = new THREE.Mesh(emberGeo, emberMat); const p = grid.cellToWorld(c.col, c.row)
      m.position.set(p.x, 0.06, p.z); scene.add(m); emberMeshes.set(k, m)
    }
  }
}

// ── Highlights ───────────────────────────────────────────────────────────────────
function refresh() {
  grid.clearHighlights()
  if (started && game.phase === 'player') {
    // 1) telegraph (under everything)
    const t1: Cell[] = [], t2: Cell[] = []
    for (const [k, n] of game.threats()) { const [c, r] = k.split(':').map(Number); (n >= 2 ? t2 : t1).push({ col: c, row: r }) }
    if (t1.length) grid.highlight(t1, 0xff5a3c, 0.16)
    if (t2.length) grid.highlight(t2, 0xff2a1a, 0.36)
    // 2) your options — move tiles (blue), dash landings (violet, when ready), strike targets (red)
    if (!game.busy) {
      const mv = game.moveCells(); if (mv.length) grid.highlight(mv, 0x4a8bff, 0.28)
      if (game.canDash()) {
        const dests = game.dashOptions().filter(o => o.hits.length).map(o => o.dest)
        if (dests.length) grid.highlight(dests, 0x9b6bff, 0.4)
      }
      const tg = game.strikeTargets(); if (tg.length) grid.highlight(tg.map(u => ({ col: u.col, row: u.row })), 0xff3344, 0.55)
    }
    // 3) you
    grid.highlight([{ col: player.col, row: player.row }], 0x33ddff, 0.22)
  }
  syncEmbers(); syncMeshes(); updateHud()
}
function syncMeshes() {
  for (const u of [player, ...enemies]) {
    if (!u.alive) { u.mesh.visible = false; continue }
    u.mesh.visible = true
    if (animating.has(u)) continue
    const p = grid.cellToWorld(u.col, u.row); u.mesh.position.set(p.x, 0, p.z)
  }
}

// ── Game wiring ─────────────────────────────────────────────────────────────────
const fx: FxHooks = {
  onLog: msg => { if (msg) hud.log.textContent = msg },
  onDamage: (u, amt, kind) => {
    const color = kind === 'enemy' ? '#ff5544' : kind === 'spike' ? '#ff8833' : kind === 'ember' ? '#ff7a1a' : kind === 'collide' ? '#ffbb44' : kind === 'dash' ? '#c4b0ff' : '#ffffff'
    // icons tie the popup back to its tile-legend glyph, so "why did I take that?" reads at a glance
    const icon = kind === 'spike' ? '▲' : kind === 'ember' ? '◆' : kind === 'collide' ? '✕' : kind === 'dash' ? '⟶' : ''
    popFloat(unitWorld(u), `${icon ? icon + ' ' : ''}−${amt}`, color)
    flash(u)
    if (u.team === 'player') { shake.addTrauma(0.4); audio.play('hurt') } else { shake.addTrauma(0.16); audio.play('hit') }
    vfx.burst(unitWorld(u), 10, { speed: 2.2, spread: 0.8, up: 0.6, life: 0.4, size: 0.14, color: u.team === 'player' ? 0xff4444 : 0xffddaa })
  },
  onMove: (u, path, onArrive) => { if (u.team === 'player') audio.play('step'); startMove(u, path, onArrive) },
  onKill: (u, cause) => {
    audio.play('kill'); shake.addTrauma(0.55)
    popFloat(unitWorld(u), cause === 'pit' ? 'PIT!' : 'DOWN', '#ff3344', true)
    vfx.burst(unitWorld(u), 26, { speed: 3.2, spread: 1, up: 0.8, life: 0.6, size: 0.18, color: 0xff5533 })
    u.mesh.visible = false
  },
  onStrike: (a, t) => {
    audio.play('hit')
    const mid = new THREE.Vector3().copy(a.mesh.position).lerp(t.mesh.position, 0.5); mid.y = 1
    vfx.burst(mid, 8, { speed: 1.6, spread: 0.5, up: 0.3, life: 0.3, size: 0.12, color: 0x88ccff })
  },
  onDash: (a, from, to, hits) => {
    audio.play('dash'); shake.addTrauma(0.25)
    const f = cellWorld(from), t = cellWorld(to)
    for (let i = 0; i <= 6; i++) vfx.burst(f.clone().lerp(t, i / 6), 3, { speed: 1, spread: 0.4, up: 0.2, life: 0.3, size: 0.12, color: 0x9b8cff })
    for (const h of hits) popFloat(unitWorld(h), '✦', '#c4b0ff')
  },
  onFinisher: () => { audio.play('finish'); shake.addTrauma(0.7); banner('CLEAVE!', '#ffd56a'); timer.after(0.7, () => hud.banner.classList.remove('show')) },
  onStyleCharge: () => { audio.play('charge'); popFloat(unitWorld(player), 'FINISHER!', '#ffd56a', true) },
  onState: () => refresh(),
  onPhase: p => onPhase(p),
  onEnemyAct: (u, kind) => {
    if (kind === 'attack') { flash(u) }
    else if (kind === 'whiff') { popFloat(unitWorld(u), 'miss', '#8899bb'); vfx.burst(unitWorld(u), 5, { speed: 1, spread: 0.5, up: 0.3, life: 0.3, size: 0.1, color: 0x6677aa }) }
  },
}

const game = createGame(grid, arena, fx)
game.setPlayer(player)
game.addUnit(player)
for (const e of enemies) game.addUnit(e)

// ── Run loop — escalating waves + a pick-1-of-3 upgrade draft between them ──────
let started = false, auto = false
let autoAcc = 0, resultAcc = 0, draftAcc = 0
let autoPaused = false, autoSpeed = 1
let runsPlayed = 0, bestWave = 0, lastRunWave = 0
let currentDraftOptions: UpgradeDef[] = []
const SPEEDS = [0.5, 1, 2, 4]

const runHooks: RunHooks = {
  onWaveStart(w, comp) {
    hud.banner.classList.remove('show')
    el('auto-intent').textContent = ''
    el('wave-tag').textContent = `WAVE ${w}`
    hud.log.textContent = `Wave ${w} — ${comp.total} foes incoming.`
  },
  onDraft(options) {
    currentDraftOptions = options
    renderDraftCards(options)
    el('draft').classList.add('show')
    draftAcc = 0
  },
  onUpgrade(u) {
    el('draft').classList.remove('show')
    hud.log.textContent = `+ ${u.name} — ${u.desc}`
  },
  onRunOver(wave) {
    if (auto) { runsPlayed++; bestWave = Math.max(bestWave, wave - 1); syncAutoUI() }
    else lastRunWave = Math.max(0, wave - 1)
  },
}
const run = createRun(game, arena, enemies, setEnemyKind, runHooks)

function renderDraftCards(options: UpgradeDef[]) {
  const wrap = el('draft-cards')
  wrap.innerHTML = ''
  const autoPick = auto ? pickUpgradeAuto(options, game) : null
  options.forEach(u => {
    const card = document.createElement('div')
    card.className = 'draft-card' + (u === autoPick ? ' picked' : '')
    card.innerHTML = `<h3>${u.name}</h3><p>${u.desc}</p>`
    if (!auto) card.addEventListener('click', () => chooseUpgrade(u))
    wrap.appendChild(card)
  })
}
function chooseUpgrade(u: UpgradeDef) { run.chooseUpgrade(u) }

function onPhase(p: GamePhase) {
  if (p === 'won') {
    banner('WAVE CLEARED', '#7fffd4')
    hud.status.textContent = 'All foes down.'
    run.notifyPhase(p)
  } else if (p === 'lost') {
    run.notifyPhase(p)
    banner(`YOU FELL — Wave ${run.wave}`, '#ff5544')
    hud.status.textContent = 'Defeated.'
  } else if (p === 'enemy') { hud.banner.classList.remove('show') }
  else if (p === 'player' && started) { audio.play('reset') }
  updateHud()
}

// ── Input ────────────────────────────────────────────────────────────────────────
let downX = 0, downY = 0
function dashBest() {
  const opts = game.dashOptions().filter(o => o.hits.length).sort((a, b) => b.hits.length - a.hits.length)
  if (opts.length) game.dash(opts[0].dest)
}
renderer.domElement.addEventListener('pointerdown', e => { downX = e.clientX; downY = e.clientY })
renderer.domElement.addEventListener('pointerup', e => {
  if (!started || Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return
  if (game.phase !== 'player' || game.busy) return
  const cell = grid.pick(e, camera, renderer)
  if (!cell) return
  // priority: strike adjacent foe > dash through (violet) > move
  const enemy = game.strikeTargets().find(u => u.col === cell.col && u.row === cell.row)
  if (enemy) { game.strike(enemy); return }
  if (game.canDash() && game.dashOptions().some(o => o.hits.length && o.dest.col === cell.col && o.dest.row === cell.row)) { game.dash(cell); return }
  game.moveTo(cell)
})
hud.endBtn.addEventListener('click', () => game.endTurn())
hud.finBtn.addEventListener('click', () => game.useFinisher())
hud.dashBtn.addEventListener('click', () => dashBest())
addEventListener('keydown', e => {
  if (!started || game.phase !== 'player' || game.busy) return
  if (e.key === 'f' || e.key === 'F') game.useFinisher()
  if (e.key === 'd' || e.key === 'D') dashBest()
})

// ── Start / runs ──────────────────────────────────────────────────────────────────
function syncAutoUI() {
  el('auto-bar').style.display = auto ? 'flex' : 'none'
  el('buttons').style.display = auto ? 'none' : 'flex'
  el('auto-intent').style.display = auto ? 'block' : 'none'
  el('autoplay-tag').style.display = auto ? 'block' : 'none'
  ;(el('auto-play')).textContent = autoPaused ? '▶' : '⏸'
  el('auto-speed').textContent = `${autoSpeed}×`
  el('auto-tally').textContent = `RUNS ${runsPlayed} · BEST WAVE ${bestWave}`
}

function start(autoplay = false) {
  started = true; auto = autoplay
  autoPaused = false; autoSpeed = 1; autoAcc = resultAcc = draftAcc = 0
  runsPlayed = 0; bestWave = 0
  el('class-select').classList.remove('show')
  syncAutoUI()
  run.start()
}
el('pick-start').addEventListener('click', () => start(false))
el('pick-watch').addEventListener('click', () => start(true))
el('restart').addEventListener('click', () => {
  started = false; auto = false; syncAutoUI(); hud.banner.classList.remove('show'); el('draft').classList.remove('show')
  el('run-sub').textContent = lastRunWave > 0 ? `LAST RUN — REACHED WAVE ${lastRunWave + 1}` : 'CLOSE-QUARTERS TACTICS — SURVIVE THE WAVES'
  el('class-select').classList.add('show')
})

// autoplay controls
el('auto-play').addEventListener('click', () => { autoPaused = !autoPaused; syncAutoUI() })
function setSpeed(dir: number) { autoSpeed = SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, SPEEDS.indexOf(autoSpeed) + dir))]; syncAutoUI() }
el('auto-slower').addEventListener('click', () => setSpeed(-1))
el('auto-faster').addEventListener('click', () => setSpeed(1))
addEventListener('keydown', e => {
  if (!auto || !started) return
  if (e.code === 'Space') { e.preventDefault(); autoPaused = !autoPaused; syncAutoUI() }
  else if (e.key === '[' || e.key === ',') setSpeed(-1)
  else if (e.key === ']' || e.key === '.') setSpeed(1)
})

// "Real sim" — drive the live, animated game with the AI policy so you can watch it,
// with readable pacing, pause, speed, intent captions, and a hold on the result board.
function autoStep(dt: number) {
  if (!auto || !started || autoPaused) return
  if (run.phase === 'over') {
    resultAcc += dt
    if (resultAcc > 2.8) { resultAcc = 0; run.start() }   // hold the final board, then a fresh run
    return
  }
  if (run.phase === 'draft') {
    draftAcc += dt
    if (draftAcc > 1.1 / autoSpeed) { draftAcc = 0; chooseUpgrade(pickUpgradeAuto(currentDraftOptions, game)) }
    return
  }
  if (game.busy || game.phase !== 'player') { autoAcc = 0; return }
  autoAcc += dt
  if (autoAcc < 0.6 / autoSpeed) return
  autoAcc = 0
  const a = decide(game, arena)
  el('auto-intent').textContent = describe(game, arena, a)
  if (a.type === 'end') game.endTurn(); else perform(game, a)
}

// URL: /3dtactic/?auto  boots straight into a watchable AI run
if (new URLSearchParams(location.search).has('auto')) start(true)

// ── Tile legend ────────────────────────────────────────────────────────────────────
const legend = el('legend')
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0')
for (const t of ['conduit', 'spike', 'pillar', 'pit', 'slick', 'vault', 'spring', 'hook'] as TileType[]) {
  const d = TILE_DEFS[t]; const row = document.createElement('div'); row.className = 'legend-row'
  row.innerHTML = `<span class="lg-glyph" style="color:${hex(d.color)}">${d.glyph}</span> <b>${d.label}</b> — ${d.desc}`
  legend.appendChild(row)
}
{
  const row = document.createElement('div'); row.className = 'legend-row'
  row.innerHTML = `<span class="lg-glyph" style="color:${hex(EMBER_COLOR)}">◆</span> <b>Ember</b> — spreading fire; burns whoever stands in it, then dies out.`
  legend.appendChild(row)
}

// ── Render loop ──────────────────────────────────────────────────────────────────
loop.onFrame((t, dt) => {
  timer.update(dt)
  autoStep(dt)
  updateMovers(dt)
  updateEnemyTags()
  board.pulse(t)
  emberMat.emissiveIntensity = 0.9 + Math.sin(t * 6) * 0.4
  // pulse the hero's ring when a finisher is banked
  const ring = player.mesh.children[1] as THREE.Mesh
  if (ring && started) ring.position.y = 1.05 + (game.finishers > 0 ? Math.sin(t * 8) * 0.06 : 0)
  controls.update()
  shake.update(dt)
})
loop.setRender(() => renderer.render(scene, camera))
loop.start()
refresh()
updateHud()

;(window as any).tactic = { game, grid, arena, player, enemies, run, start, refresh }
