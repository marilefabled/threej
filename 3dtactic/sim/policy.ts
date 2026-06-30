// 3dtactic — heuristic AI player policy. Pure logic, shared by the headless sim
// harness and the live "autoplay" mode. It reads the public game surface and
// decides ONE action at a time (so it works both synchronously in sims and
// step-by-step against the animated game), aiming to: kill foes, exploit hazards
// and finishers, and end each turn on a safe (un-telegraphed) tile.

import { TUNE, type Game } from '../game.js'
import type { ArenaData, Unit } from '../board.js'
import type { Cell } from '../../src/engine/index.js'

export type Action =
  | { type: 'strike'; target: Unit }
  | { type: 'move';   cell: Cell }
  | { type: 'dash';   cell: Cell }
  | { type: 'finisher' }
  | { type: 'end' }

const MIN_HIT = 5   // stop chaining once an attack would do less than this (and can't kill)

// ── small helpers ─────────────────────────────────────────────────────────────
const cheb = (a: Cell, b: Cell) => Math.max(Math.abs(a.col - b.col), Math.abs(a.row - b.row))
const manh = (a: Cell, b: Cell) => Math.abs(a.col - b.col) + Math.abs(a.row - b.row)
const meleeAdj = (a: Cell, b: Cell) => (TUNE.diagonalMelee ? cheb(a, b) : manh(a, b)) === 1
const foesOf = (g: Game) => g.units.filter(u => u.alive && u.team === 'enemy')
const nearestFoeDist = (c: Cell, fs: Unit[]) => fs.reduce((m, f) => Math.min(m, cheb(c, f)), Infinity)
const isEmber = (g: Game, c: Cell) => g.emberCells().some(e => e.col === c.col && e.row === c.row)

function strikeDmg(g: Game, arena: ArenaData): number {
  const mult = arena.tileAt(g.player.col, g.player.row) === 'conduit' ? TUNE.conduitMult : 1
  return Math.max(1, Math.round(TUNE.baseDamage * (g.flow / 100) * mult))
}
// damage of a strike taken AFTER moving onto `cell` (flow gets the move refund)
function strikeDmgAt(g: Game, arena: ArenaData, cell: Cell): number {
  const conduit = arena.tileAt(cell.col, cell.row) === 'conduit'
  const flow = Math.min(TUNE.flowMax, g.flow + (conduit ? TUNE.conduitRefund : TUNE.flowMoveRefund))
  return Math.max(1, Math.round(TUNE.baseDamage * (flow / 100) * (conduit ? TUNE.conduitMult : 1)))
}
const dashDmg = (g: Game) => Math.max(1, Math.round(TUNE.baseDamage * (g.flow / 100)))

// would striking `f` from `p` shove it into a pit (instant kill)?
function shoveKills(g: Game, arena: ArenaData, p: Cell, f: Cell): boolean {
  let dc = Math.sign(f.col - p.col), dr = Math.sign(f.row - p.row)
  if (arena.tileAt(p.col, p.row) === 'hook') { dc = -dc; dr = -dr }   // hook pulls
  return arena.tileAt(f.col + dc, f.row + dr) === 'pit'
}

function safestMove(g: Game, fs: Unit[]): Cell | null {
  const cells = g.moveCells()
  if (!cells.length) return null
  return cells.slice().sort((a, b) =>
    (g.threatAt(a.col, a.row) - g.threatAt(b.col, b.row)) ||
    (nearestFoeDist(a, fs) - nearestFoeDist(b, fs)))[0]
}

// best offensive dash option (pierces, kills, safe landing), or null
function bestDash(g: Game, arena: ArenaData): { dest: Cell; hits: Unit[] } | null {
  const opts = g.dashOptions(); const dmg = dashDmg(g)
  let best: typeof opts[number] | null = null, bs = -Infinity
  for (const o of opts) {
    if (!o.hits.length) continue
    let s = o.hits.length * dmg + o.hits.filter(h => h.hp <= dmg).length * 25 - g.threatAt(o.dest.col, o.dest.row) * 8
    const t = arena.tileAt(o.dest.col, o.dest.row)
    if (t === 'spike') s -= 16
    if (isEmber(g, o.dest)) s -= 16
    if (s > bs) { bs = s; best = o }
  }
  return best
}

// ── skilled decision (the single fighter: strike-chain + dash skill + cleave) ────
function decideSkilled(g: Game, arena: ArenaData, fs: Unit[]): Action {
  const here = g.threatAt(g.player.col, g.player.row)

  if (g.finisherReady()) {
    const ft = g.finisherTargets()
    const finDmg = Math.round(TUNE.finisherDamage * TUNE.finisherMult)
    if (ft.length >= 2 || g.flow < 30 || ft.some(t => t.hp <= finDmg)) return { type: 'finisher' }
  }

  // Dash skill — spend it on a multi-pierce or a secured kill (it re-arms us too).
  if (g.canDash()) {
    const d = bestDash(g, arena), dmg = dashDmg(g)
    if (d && (d.hits.length >= 2 || d.hits.some(h => h.hp <= dmg))) return { type: 'dash', cell: d.dest }
  }

  if (g.armed) {
    const adj = g.strikeTargets()
    if (adj.length) {
      const dmg = strikeDmg(g, arena)
      const kill = adj.find(f => f.hp <= dmg || shoveKills(g, arena, g.player, f))
      if (kill) return { type: 'strike', target: kill }
      if (dmg >= MIN_HIT || g.vaultLoaded) return { type: 'strike', target: adj.slice().sort((a, b) => a.hp - b.hp)[0] }
    }
  }

  if (g.canMove()) {
    let best: Cell | null = null, bestScore = -Infinity
    for (const c of g.moveCells()) {
      if (nearestFoeDist(c, fs) !== 1) continue
      let s = strikeDmgAt(g, arena, c) - g.threatAt(c.col, c.row) * 12
      if (fs.some(f => cheb(c, f) === 1 && shoveKills(g, arena, c, f))) s += 30
      const t = arena.tileAt(c.col, c.row)
      if (t === 'vault') s += 8
      if (t === 'spike') s -= 20
      if (isEmber(g, c)) s -= 20
      if (s > bestScore) { bestScore = s; best = c }
    }
    if (best && strikeDmgAt(g, arena, best) >= MIN_HIT) return { type: 'move', cell: best }
    if (here > 0) {
      const safe = safestMove(g, fs)
      if (safe && g.threatAt(safe.col, safe.row) < here) return { type: 'move', cell: safe }
    }
  }

  // last resort: burn the dash to escape a threatened tile
  if (g.canDash() && here > 0) {
    const safe = g.dashOptions().slice().sort((a, b) =>
      (g.threatAt(a.dest.col, a.dest.row) - g.threatAt(b.dest.col, b.dest.row)) ||
      (nearestFoeDist(a.dest, fs) - nearestFoeDist(b.dest, fs)))[0]
    if (safe && g.threatAt(safe.dest.col, safe.dest.row) < here) return { type: 'dash', cell: safe.dest }
  }
  return { type: 'end' }
}

// ── naive baseline: rush + mash — no dodge, no setup, dash/finisher ASAP ─────────
function closestApproach(g: Game, fs: Unit[]): Cell | null {
  const cells = g.moveCells()
  if (!cells.length) return null
  let best: Cell | null = null, bd = Infinity
  for (const c of cells) { const d = nearestFoeDist(c, fs); if (d < bd) { bd = d; best = c } }
  return best
}
function decideNaive(g: Game, _arena: ArenaData, fs: Unit[]): Action {
  if (g.finisherReady()) return { type: 'finisher' }
  if (g.canDash()) {
    const opts = g.dashOptions()
    let best: typeof opts[number] | null = null, bs = -Infinity
    for (const o of opts) { const s = o.hits.length * 10 - nearestFoeDist(o.dest, fs); if (s > bs) { bs = s; best = o } }
    if (best && best.hits.length) return { type: 'dash', cell: best.dest }
  }
  if (g.armed) {
    const adj = g.strikeTargets()
    if (adj.length) return { type: 'strike', target: adj.slice().sort((a, b) => a.hp - b.hp)[0] }
  }
  if (g.canMove()) {
    const dest = closestApproach(g, fs)
    if (dest && nearestFoeDist(dest, fs) < nearestFoeDist(g.player, fs)) return { type: 'move', cell: dest }
  }
  return { type: 'end' }
}

export type PolicyMode = 'skilled' | 'naive'

export function decide(g: Game, arena: ArenaData, mode: PolicyMode = 'skilled'): Action {
  const fs = foesOf(g)
  if (!fs.length) return { type: 'end' }
  return mode === 'naive' ? decideNaive(g, arena, fs) : decideSkilled(g, arena, fs)
}

// Human-readable label for an action — for the spectator/autoplay HUD ("what the AI
// is thinking"). Pure; safe to call right before perform().
export function describe(g: Game, arena: ArenaData, a: Action): string {
  switch (a.type) {
    case 'finisher': return '★ CLEAVE — wipe the cluster'
    case 'dash': {
      const o = g.dashOptions().find(o => o.dest.col === a.cell.col && o.dest.row === a.cell.row)
      const n = o ? o.hits.length : 0
      return n ? `⟶ DASH — pierce ${n}` : '⟶ DASH — reposition'
    }
    case 'strike':
      if (shoveKills(g, arena, g.player, a.target)) return '⚔ STRIKE → knock into a pit'
      if (a.target.hp <= strikeDmg(g, arena)) return '⚔ STRIKE — finish it'
      return '⚔ STRIKE + knockback'
    case 'move': {
      const here = g.threatAt(g.player.col, g.player.row)
      if (here > 0 && g.threatAt(a.cell.col, a.cell.row) < here) return '↪ DODGE to a safe tile'
      return nearestFoeDist(a.cell, foesOf(g)) === 1 ? '→ MOVE — line up a strike' : '→ MOVE — close in'
    }
    default: return '✓ END TURN'
  }
}

export function perform(g: Game, a: Action): void {
  switch (a.type) {
    case 'strike':   g.strike(a.target); break
    case 'move':     g.moveTo(a.cell);   break
    case 'dash':     g.dash(a.cell);     break
    case 'finisher': g.useFinisher();    break
  }
}

// Headless: run one full player turn synchronously (sims use a synchronous
// scheduler, so busy clears within each call), then end the turn.
export function playTurn(g: Game, arena: ArenaData, mode: PolicyMode = 'skilled'): void {
  let guard = 0
  while (g.phase === 'player' && !g.busy && guard++ < 40) {
    const a = decide(g, arena, mode)
    if (a.type === 'end') break
    const sig = `${g.player.col},${g.player.row}|${g.flow}|${g.chain}|${g.finishers}`
    perform(g, a)
    if (`${g.player.col},${g.player.row}|${g.flow}|${g.chain}|${g.finishers}` === sig) break  // no progress → stop
  }
  if (g.phase === 'player' && !g.busy) g.endTurn()
}
