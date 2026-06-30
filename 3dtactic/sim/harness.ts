// 3dtactic — headless simulation harness. Builds the *real* game logic with a stub
// scene (no WebGL) and a synchronous scheduler, then plays full matches with the AI
// policy. Used for batch balance runs (Node via tools/sim.mjs, or the browser sim
// page). Reuses createGrid + applyArenaBlocking + createGame so sims can never drift
// from the shipped rules.

import { createGrid } from '../../src/engine/grid.js'
import { parseArena, applyArenaBlocking, randomEnemySpawns, type Unit } from '../board.js'
import { createGame, TUNE, type Game } from '../game.js'
import { createRun, pickUpgradeAuto, type UpgradeDef, type RunHooks } from '../run.js'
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

export interface Comp { zoners?: number; bruisers?: number }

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

  // `foes` fixes the count (stress tests); otherwise 3–4. Same generator the live game uses.
  function scenario(rng: () => number, foes?: number): Cell[] {
    return randomEnemySpawns(arena, foes ?? (3 + (rng() < 0.5 ? 0 : 1)), rng)
  }

  function runGame(enemyCells: Cell[], mode: PolicyMode = 'skilled', comp: Comp = {}, maxTurns = 40): GameResult {
    M = freshMetrics()
    const bruisers = comp.bruisers ?? 0, zoners = comp.zoners ?? 0
    enemies.forEach((e, i) => { e.kind = i < bruisers ? 'bruiser' : i < bruisers + zoners ? 'zoner' : 'rusher' })
    game.reset({ enemyCells })
    let turns = 0
    while (game.phase === 'player' && turns < maxTurns) { turns++; playTurn(game, arena, mode) }
    const outcome = game.phase === 'won' ? 'win' : game.phase === 'lost' ? 'loss' : 'timeout'
    return { outcome, turns, hpLeft: player.alive ? player.hp : 0, foeCount: enemyCells.length, ...M }
  }

  // ── Run loop (multi-wave + upgrade draft) ────────────────────────────────────
  // 'skilled' picks upgrades by a simple priority (heal when low, else damage/utility);
  // 'naive' picks randomly off the offered three — same gap-measuring idea as combat.
  const SKILL_PRIORITY = ['brutality', 'momentum', 'adrenaline', 'vitality', 'second-wind']
  function pickUpgrade(mode: PolicyMode, options: UpgradeDef[], rng: () => number): UpgradeDef {
    if (mode === 'naive') return options[Math.floor(rng() * options.length)]
    if (player.hp <= player.maxHp * 0.5) {
      const heal = options.find(o => o.id === 'second-wind') ?? options.find(o => o.id === 'vitality')
      if (heal) return heal
    }
    for (const id of SKILL_PRIORITY) { const m = options.find(o => o.id === id); if (m) return m }
    return options[0]
  }

  function runFullRun(mode: PolicyMode, seed: number, maxWaves = 30): { wavesCleared: number; diedOnWave: number; picks: string[] } {
    M = freshMetrics()
    const rng = mulberry32(seed)
    let cleared = 0, diedOnWave = 0, offered: UpgradeDef[] = []
    const hooks: RunHooks = {
      onWaveStart(w) { diedOnWave = w },
      onDraft(opts) { offered = opts },
      onUpgrade() { cleared++ },
      onRunOver() {},
    }
    const run = createRun(game, arena, enemies, (e, k) => { e.kind = k }, hooks, rng)
    run.start()

    for (let guard = 0; guard < maxWaves * 2 && run.phase !== 'over'; guard++) {
      let turns = 0
      while (game.phase === 'player' && turns < 40) { turns++; playTurn(game, arena, mode) }
      run.notifyPhase(game.phase)
      if (run.phase === 'draft') run.chooseUpgrade(pickUpgrade(mode, offered, rng))
      if (cleared >= maxWaves) break
    }
    return { wavesCleared: cleared, diedOnWave, picks: [...run.picked] }
  }

  return { arena, scenario, runGame, runFullRun }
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

export interface BatchReport {
  games: number; seed: number; foes: string; comp: string
  skilled: ClassStats; naiveWin: number
}

const compLabel = (c: Comp) => {
  const parts: string[] = []
  if (c.bruisers) parts.push(`${c.bruisers} bruiser`)
  if (c.zoners) parts.push(`${c.zoners} zoner`)
  return parts.length ? parts.join(', ') : 'all rushers'
}

// Each scenario is played by BOTH policies (skilled vs naive) → the skilled−naive
// win gap is the game's skill expression. `comp` = how many foes are special.
export function runBatch(games: number, seed = 1, foes?: number, comp: Comp = { zoners: 1 }): BatchReport {
  const h = createHarness()
  const skilled: GameResult[] = [], naive: GameResult[] = []
  for (let i = 0; i < games; i++) {
    const sc = h.scenario(mulberry32(seed + i * 2654435761), foes)
    skilled.push(h.runGame(sc, 'skilled', comp))
    naive.push(h.runGame(sc, 'naive', comp))
  }
  return { games, seed, foes: foes ? `${foes}` : '3–4', comp: compLabel(comp), skilled: aggregate(skilled), naiveWin: winRate(naive) }
}

// ── text report ───────────────────────────────────────────────────────────────
const pct = (x: number) => `${(x * 100).toFixed(1)}%`
export function formatReport(r: BatchReport): string {
  const s = r.skilled
  const rows: [string, string][] = [
    ['win — skilled',     pct(s.winRate)],
    ['win — naive',       pct(r.naiveWin)],
    ['▶ SKILL GAP',       `${((s.winRate - r.naiveWin) * 100).toFixed(1)} pts`],
    ['loss — skilled',    pct(s.lossRate)],
    ['timeout',           pct(s.timeoutRate)],
    ['avg rounds',        s.avgTurns.toFixed(2)],
    ['avg HP left (win)', s.avgHpLeftOnWin.toFixed(1)],
    ['avg dmg taken',     s.avgDmgTaken.toFixed(1)],
    ['avg finishers',     s.avgFinishers.toFixed(2)],
    ['avg dashes',        s.avgDashes.toFixed(2)],
    ['avg kills',         s.avgKills.toFixed(2)],
    ['pit-kill share',    pct(s.pitKillShare)],
  ]
  const w = 20
  const lines: string[] = []
  lines.push(`\n3dtactic balance — ${r.games} games/policy, seed ${r.seed}, foes ${r.foes} (${r.comp})\n`)
  lines.push(`${'metric'.padEnd(w)}${'VALUE'.padStart(12)}`)
  lines.push('─'.repeat(w + 12))
  for (const [label, v] of rows) lines.push(`${label.padEnd(w)}${v.padStart(12)}`)
  const mix = Object.entries(s.dmgMix).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${pct(v)}`).join(', ')
  lines.push(`\ndmg mix: ${mix}`)
  return lines.join('\n')
}

// ── parameter sweep — search for configs that maximise skill expression ──────────
export interface SweepRow {
  foes: number; dmg: number; move: number; zoners: number
  skilledWin: number; naiveWin: number; gap: number; dmgTaken: number; lossSkilled: number
}

export function runSweep(games: number, seed = 1): SweepRow[] {
  const FOES = [3, 4, 5], DMG = [8, 10], MOVE = [2, 3], ZON = [0, 1]
  const orig = { d: TUNE.enemy.rusher.dmg, m: TUNE.enemy.rusher.move }
  const rows: SweepRow[] = []
  for (const f of FOES) for (const d of DMG) for (const m of MOVE) for (const z of ZON) {
    TUNE.enemy.rusher.dmg = d; TUNE.enemy.rusher.move = m
    const h = createHarness()
    let sWin = 0, nWin = 0, sLoss = 0, dmg = 0
    for (let i = 0; i < games; i++) {
      const sc = h.scenario(mulberry32(seed + i * 2654435761), f)
      const rs = h.runGame(sc, 'skilled', { zoners: z }), rn = h.runGame(sc, 'naive', { zoners: z })
      if (rs.outcome === 'win') sWin++; if (rs.outcome === 'loss') sLoss++; dmg += rs.dmgTaken
      if (rn.outcome === 'win') nWin++
    }
    rows.push({ foes: f, dmg: d, move: m, zoners: z, skilledWin: sWin / games, naiveWin: nWin / games, gap: (sWin - nWin) / games, dmgTaken: dmg / games, lossSkilled: sLoss / games })
  }
  TUNE.enemy.rusher.dmg = orig.d; TUNE.enemy.rusher.move = orig.m
  return rows.sort((a, b) => b.gap - a.gap)
}

export function formatSweep(rows: SweepRow[], games: number, seed: number): string {
  const lines: string[] = []
  lines.push(`\n3dtactic tuning sweep — ${games} games/cell/policy, seed ${seed}`)
  lines.push(`sorted by SKILL GAP (skilled−naive). ★ = good game zone (skilled 60–88%, gap ≥ 25pts)\n`)
  lines.push(`  foes dmg move zon │  skilled    naive     GAP   loss   dmgTkn`)
  lines.push('  ' + '─'.repeat(60))
  for (const r of rows) {
    const good = r.skilledWin >= 0.60 && r.skilledWin <= 0.88 && r.gap >= 0.25
    lines.push(
      `  ${good ? '★' : ' '} ${r.foes}   ${String(r.dmg).padStart(2)}    ${r.move}   ${r.zoners}  │ ` +
      `${pct(r.skilledWin).padStart(7)}  ${pct(r.naiveWin).padStart(7)}  ${(r.gap * 100).toFixed(0).padStart(4)}pts  ` +
      `${pct(r.lossSkilled).padStart(5)}  ${r.dmgTaken.toFixed(1).padStart(5)}`)
  }
  return lines.join('\n')
}

// ── rule-variant comparison — measure the effect of a rules change ───────────────
export interface VariantRow { name: string; skilled: number; naive: number; gap: number; loss: number; dmg: number; rounds: number; dashes: number; pit: number }

export function runVariants(games: number, seed = 1): VariantRow[] {
  const base = { mv: TUNE.moveRange, diag: TUNE.diagonalMelee }
  const variants: { name: string; apply: () => void }[] = [
    { name: 'baseline (move 3, diag)', apply: () => {} },
    { name: 'move −1 (range 2)',       apply: () => { TUNE.moveRange = 2 } },
    { name: 'no diagonal strikes',     apply: () => { TUNE.diagonalMelee = false } },
    { name: 'both (move 2, no diag)',  apply: () => { TUNE.moveRange = 2; TUNE.diagonalMelee = false } },
  ]
  const rows: VariantRow[] = []
  for (const v of variants) {
    TUNE.moveRange = base.mv; TUNE.diagonalMelee = base.diag
    v.apply()
    const r = runBatch(games, seed, 4, { zoners: 1 })   // shipped config: 4 foes incl. 1 zoner
    const s = r.skilled
    rows.push({ name: v.name, skilled: s.winRate, naive: r.naiveWin, gap: s.winRate - r.naiveWin, loss: s.lossRate, dmg: s.avgDmgTaken, rounds: s.avgTurns, dashes: s.avgDashes, pit: s.pitKillShare })
  }
  TUNE.moveRange = base.mv; TUNE.diagonalMelee = base.diag
  return rows
}

export function formatVariants(rows: VariantRow[], games: number, seed: number): string {
  const lines: string[] = []
  lines.push(`\n3dtactic rule variants — ${games} games/policy, seed ${seed}, 4 foes (1 zoner)\n`)
  lines.push(`${'variant'.padEnd(26)}  skilled   naive    GAP    loss  dmgTkn  rounds  dashes  pit%`)
  lines.push('─'.repeat(94))
  for (const r of rows) {
    lines.push(
      `${r.name.padEnd(26)}  ${pct(r.skilled).padStart(6)}  ${pct(r.naive).padStart(6)}  ${(r.gap * 100).toFixed(0).padStart(3)}pts  ` +
      `${pct(r.loss).padStart(5)}  ${r.dmg.toFixed(1).padStart(5)}  ${r.rounds.toFixed(2).padStart(5)}  ${r.dashes.toFixed(2).padStart(5)}  ${pct(r.pit).padStart(5)}`)
  }
  return lines.join('\n')
}

// ── run-loop batch — how deep does a skilled vs naive player get? ────────────────
export interface RunBatchReport {
  games: number; seed: number
  skilledAvgWaves: number; skilledMaxWaves: number; skilledMinWaves: number
  naiveAvgWaves: number;   naiveMaxWaves: number
}

export function runRunBatch(games: number, seed = 1): RunBatchReport {
  const h = createHarness()
  const skilled: number[] = [], naive: number[] = []
  for (let i = 0; i < games; i++) {
    skilled.push(h.runFullRun('skilled', seed + i * 2654435761).wavesCleared)
    naive.push(h.runFullRun('naive', seed + i * 2654435761 + 999983).wavesCleared)
  }
  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
  return {
    games, seed,
    skilledAvgWaves: +avg(skilled).toFixed(2), skilledMaxWaves: Math.max(...skilled), skilledMinWaves: Math.min(...skilled),
    naiveAvgWaves: +avg(naive).toFixed(2), naiveMaxWaves: Math.max(...naive),
  }
}

export function formatRunBatch(r: RunBatchReport): string {
  const lines: string[] = []
  lines.push(`\n3dtactic RUN LOOP — ${r.games} runs/policy, seed ${r.seed}\n`)
  lines.push(`waves cleared (skilled)   avg ${r.skilledAvgWaves.toFixed(2).padStart(5)}   min ${r.skilledMinWaves}   max ${r.skilledMaxWaves}`)
  lines.push(`waves cleared (naive)     avg ${r.naiveAvgWaves.toFixed(2).padStart(5)}`)
  lines.push(`▶ DEPTH GAP (skilled − naive): ${(r.skilledAvgWaves - r.naiveAvgWaves).toFixed(2)} waves`)
  return lines.join('\n')
}

// Node CLI: `node tools/sim.mjs [games] [seed] [foes] [zoners] [bruisers]` · `… sweep …` · `… variants …` · `… runs …`
export function runCli(argv: string[]): void {
  if (argv[0] === 'runs') {
    const games = parseInt(argv[1] ?? '300', 10)
    const seed = parseInt(argv[2] ?? '1', 10)
    // eslint-disable-next-line no-console
    console.log(formatRunBatch(runRunBatch(games, seed)))
    return
  }
  if (argv[0] === 'sweep') {
    const games = parseInt(argv[1] ?? '150', 10)
    const seed = parseInt(argv[2] ?? '1', 10)
    // eslint-disable-next-line no-console
    console.log(formatSweep(runSweep(games, seed), games, seed))
    return
  }
  if (argv[0] === 'variants') {
    const games = parseInt(argv[1] ?? '400', 10)
    const seed = parseInt(argv[2] ?? '1', 10)
    // eslint-disable-next-line no-console
    console.log(formatVariants(runVariants(games, seed), games, seed))
    return
  }
  const games = parseInt(argv[0] ?? '500', 10)
  const seed = parseInt(argv[1] ?? '1', 10)
  const foes = argv[2] ? parseInt(argv[2], 10) : undefined
  const zoners = argv[3] ? parseInt(argv[3], 10) : 1
  const bruisers = argv[4] ? parseInt(argv[4], 10) : 0
  // eslint-disable-next-line no-console
  console.log(formatReport(runBatch(games, seed, foes, { zoners, bruisers })))
}
