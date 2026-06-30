// 3dtactic — headless simulation harness. Builds the *real* game logic with a stub
// scene (no WebGL) and a synchronous scheduler, then plays full matches with the AI
// policy. Used for batch balance runs (Node via tools/sim.mjs, or the browser sim
// page). Reuses createGrid + applyArenaBlocking + createGame so sims can never drift
// from the shipped rules.

import { createGrid } from '../../src/engine/grid.js'
import { parseArena, applyArenaBlocking, TILE_DEFS, type Unit, type HeroClass } from '../board.js'
import { createGame, TUNE, type Game } from '../game.js'
import { playTurn, type PolicyMode } from './policy.js'
import type { Cell } from '../../src/engine/index.js'

// ── seeded RNG (mulberry32) — reproducible scenarios ──────────────────────────
export function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6D2B79F5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ── per-game metrics ──────────────────────────────────────────────────────────
export interface GameResult {
  outcome: 'win' | 'loss' | 'timeout'
  turns: number
  hpLeft: number
  foeCount: number
  dmgDealt: number
  dmgTaken: number
  enemyHits: number
  kills: number
  pitKills: number
  finishers: number
  charges: number
  strikes: number
  dashes: number
  pierces: number
  heroMoves: number
  dmgByKind: Record<string, number>
}

function freshMetrics() {
  return {
    dmgDealt: 0, dmgTaken: 0, enemyHits: 0, kills: 0, pitKills: 0,
    finishers: 0, charges: 0, strikes: 0, dashes: 0, pierces: 0, heroMoves: 0,
    dmgByKind: {} as Record<string, number>,
  }
}

// ── stub mesh so units satisfy the (view-only) mesh field ─────────────────────
const stubMesh = () => ({ visible: true } as any)
function mkUnit(id: string, team: 'player' | 'enemy'): Unit {
  return { id, team, col: 0, row: 0, hp: 0, maxHp: 0, mesh: stubMesh(), alive: true }
}

export function createHarness() {
  const arena = parseArena()
  const stubScene = { add() {}, remove() {} } as any
  const grid = createGrid(stubScene, { cols: arena.cols, rows: arena.rows, cellSize: 1 })
  applyArenaBlocking(grid, arena)

  const player = mkUnit('player', 'player')
  const enemies = [0, 1, 2, 3, 4, 5].map(i => mkUnit(`enemy${i}`, 'enemy'))

  let M = freshMetrics()
  const fx = {
    onLog() {}, onState() {}, onPhase() {}, onStrike() { M.strikes++ },
    onMove(u: Unit, _p: Cell[], cb: () => void) { if (u.team === 'player') M.heroMoves++; cb() },
    onDamage(u: Unit, amt: number, kind: string) {
      if (u.team === 'player') { M.dmgTaken += amt; if (kind === 'enemy') M.enemyHits++ }
      else { M.dmgDealt += amt; M.dmgByKind[kind] = (M.dmgByKind[kind] ?? 0) + amt }
    },
    onKill(u: Unit, cause: string) { if (u.team === 'enemy') { M.kills++; if (cause === 'pit') M.pitKills++ } },
    onDash(_a: Unit, _f: Cell, _t: Cell, hits: Unit[]) { M.dashes++; M.pierces += hits.length },
    onFinisher() { M.finishers++ },
    onStyleCharge() { M.charges++ },
    onEnemyAct() {},
  }
  const game: Game = createGame(grid, arena, fx, { schedule: fn => fn() })
  game.setPlayer(player)
  game.addUnit(player)
  enemies.forEach(e => game.addUnit(e))

  // random distinct non-blocked cells in the far half (rows ≥ 3).
  // `foes` fixes the count (stress tests); otherwise 3–4.
  function scenario(rng: () => number, foes?: number): Cell[] {
    const n = foes ?? (3 + (rng() < 0.5 ? 0 : 1))
    const cells: Cell[] = []
    let tries = 0
    while (cells.length < n && tries++ < 300) {
      const col = Math.floor(rng() * arena.cols)
      const row = 3 + Math.floor(rng() * (arena.rows - 3))
      if (TILE_DEFS[arena.tileAt(col, row)].blocks) continue
      if (col === arena.playerStart.col && row === arena.playerStart.row) continue
      if (cells.some(c => c.col === col && c.row === row)) continue
      cells.push({ col, row })
    }
    return cells
  }

  function runGame(heroClass: HeroClass, enemyCells: Cell[], mode: PolicyMode = 'skilled', maxTurns = 40): GameResult {
    M = freshMetrics()
    game.setClass(heroClass)
    game.reset({ enemyCells })
    let turns = 0
    while (game.phase === 'player' && turns < maxTurns) { turns++; playTurn(game, arena, mode) }
    const outcome = game.phase === 'won' ? 'win' : game.phase === 'lost' ? 'loss' : 'timeout'
    return { outcome, turns, hpLeft: player.alive ? player.hp : 0, foeCount: enemyCells.length, ...M }
  }

  return { arena, scenario, runGame }
}

// ── batch + aggregation ───────────────────────────────────────────────────────
export interface ClassStats {
  n: number
  winRate: number; lossRate: number; timeoutRate: number
  avgTurns: number; avgHpLeftOnWin: number; avgDmgTaken: number
  avgFinishers: number; avgKills: number; pitKillShare: number
  avgStrikes: number; avgDashes: number; avgPierces: number; avgMoves: number
  dmgMix: Record<string, number>   // fraction of damage by source
}

function aggregate(rs: GameResult[]): ClassStats {
  const n = rs.length
  const sum = (f: (r: GameResult) => number) => rs.reduce((a, r) => a + f(r), 0)
  const wins = rs.filter(r => r.outcome === 'win')
  const totalDmg = sum(r => r.dmgDealt) || 1
  const kindTotals: Record<string, number> = {}
  for (const r of rs) for (const k in r.dmgByKind) kindTotals[k] = (kindTotals[k] ?? 0) + r.dmgByKind[k]
  const dmgMix: Record<string, number> = {}
  for (const k in kindTotals) dmgMix[k] = +(kindTotals[k] / totalDmg).toFixed(3)
  return {
    n,
    winRate:  +(wins.length / n).toFixed(3),
    lossRate: +(rs.filter(r => r.outcome === 'loss').length / n).toFixed(3),
    timeoutRate: +(rs.filter(r => r.outcome === 'timeout').length / n).toFixed(3),
    avgTurns: +(sum(r => r.turns) / n).toFixed(2),
    avgHpLeftOnWin: wins.length ? +(wins.reduce((a, r) => a + r.hpLeft, 0) / wins.length).toFixed(1) : 0,
    avgDmgTaken: +(sum(r => r.dmgTaken) / n).toFixed(1),
    avgFinishers: +(sum(r => r.finishers) / n).toFixed(2),
    avgKills: +(sum(r => r.kills) / n).toFixed(2),
    pitKillShare: +(sum(r => r.pitKills) / (sum(r => r.kills) || 1)).toFixed(3),
    avgStrikes: +(sum(r => r.strikes) / n).toFixed(2),
    avgDashes: +(sum(r => r.dashes) / n).toFixed(2),
    avgPierces: +(sum(r => r.pierces) / n).toFixed(2),
    avgMoves: +(sum(r => r.heroMoves) / n).toFixed(2),
    dmgMix,
  }
}

const winRate = (rs: GameResult[]) => rs.filter(r => r.outcome === 'win').length / (rs.length || 1)

export interface ClassReport { skilled: ClassStats; naiveWin: number }
export interface BatchReport {
  games: number
  seed: number
  foes: string
  striker: ClassReport
  lancer: ClassReport
}

// Same scenarios are played by both classes AND both policies (skilled vs naive) →
// the skilled−naive win gap is the game's skill expression.
export function runBatch(games: number, seed = 1, foes?: number): BatchReport {
  const h = createHarness()
  const ss: GameResult[] = [], sn: GameResult[] = [], ls: GameResult[] = [], ln: GameResult[] = []
  for (let i = 0; i < games; i++) {
    const sc = h.scenario(mulberry32(seed + i * 2654435761), foes)
    ss.push(h.runGame('striker', sc, 'skilled'))
    sn.push(h.runGame('striker', sc, 'naive'))
    ls.push(h.runGame('lancer', sc, 'skilled'))
    ln.push(h.runGame('lancer', sc, 'naive'))
  }
  return {
    games, seed, foes: foes ? `${foes}` : '3–4',
    striker: { skilled: aggregate(ss), naiveWin: winRate(sn) },
    lancer: { skilled: aggregate(ls), naiveWin: winRate(ln) },
  }
}

// ── text report ───────────────────────────────────────────────────────────────
const pct = (x: number) => `${(x * 100).toFixed(1)}%`
export function formatReport(r: BatchReport): string {
  const rows: [string, (s: ClassStats) => string][] = [
    ['win rate',         s => pct(s.winRate)],
    ['loss rate',        s => pct(s.lossRate)],
    ['timeout rate',     s => pct(s.timeoutRate)],
    ['avg rounds',       s => s.avgTurns.toFixed(2)],
    ['avg HP left (win)', s => s.avgHpLeftOnWin.toFixed(1)],
    ['avg dmg taken',    s => s.avgDmgTaken.toFixed(1)],
    ['avg finishers',    s => s.avgFinishers.toFixed(2)],
    ['avg kills',        s => s.avgKills.toFixed(2)],
    ['pit-kill share',   s => pct(s.pitKillShare)],
    ['avg strikes',      s => s.avgStrikes.toFixed(2)],
    ['avg dashes',       s => s.avgDashes.toFixed(2)],
    ['avg pierces',      s => s.avgPierces.toFixed(2)],
    ['avg moves',        s => s.avgMoves.toFixed(2)],
  ]
  const w = 20
  const lines: string[] = []
  lines.push(`\n3dtactic balance — ${r.games} games/class, seed ${r.seed}, foes ${r.foes}\n`)
  lines.push(`${'metric'.padEnd(w)}${'STRIKER'.padStart(12)}${'LANCER'.padStart(12)}`)
  lines.push('─'.repeat(w + 24))
  for (const [label, f] of rows) lines.push(`${label.padEnd(w)}${f(r.striker).padStart(12)}${f(r.lancer).padStart(12)}`)
  const mix = (s: ClassStats) => Object.entries(s.dmgMix).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${pct(v)}`).join(', ')
  lines.push('')
  lines.push(`STRIKER dmg mix: ${mix(r.striker)}`)
  lines.push(`LANCER  dmg mix: ${mix(r.lancer)}`)
  return lines.join('\n')
}

// Node CLI entry (called by tools/sim.mjs): `node tools/sim.mjs [games] [seed]`
export function runCli(argv: string[]): void {
  const games = parseInt(argv[0] ?? '500', 10)
  const seed = parseInt(argv[1] ?? '1', 10)
  const foes = argv[2] ? parseInt(argv[2], 10) : undefined
  const report = runBatch(games, seed, foes)
  // eslint-disable-next-line no-console
  console.log(formatReport(report))
}
