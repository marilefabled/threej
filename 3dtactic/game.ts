// 3dtactic — core rules: the single-character action economy (flow / chain),
// strikes, knockback, tile effects, enemy turns, win/lose. Pure logic + a small
// event surface; the view layer (main.ts) renders state and plays feedback.

import type { Grid, Cell } from '../src/engine/index.js'
import type { ArenaData, Unit } from './board.js'

// ── Tunables ──────────────────────────────────────────────────────────────────
export const TUNE = {
  flowMax:        100,
  flowStrikeCost: 40,   // flow lost per strike
  flowMoveRefund: 18,   // flow regained per move (< strike cost → diminishing chain)
  baseDamage:     10,   // damage at full flow
  conduitMult:    1.7,
  conduitCost:    22,   // cheaper flow when striking from a conduit
  conduitRefund:  30,   // moving onto a conduit refunds more
  moveRange:      3,    // tiles per move action
  strikeRange:    1,    // chebyshev (8-neighbour melee)
  knockCollide:   4,    // bonus damage when shoved into a wall/unit
  spikeDamage:    5,
  playerHp:       30,
  enemyHp:        20,
  enemyDamage:    6,
  enemyMove:      2,
}

export type GamePhase = 'player' | 'enemy' | 'won' | 'lost'

export interface FxHooks {
  onLog(msg: string): void
  onDamage(unit: Unit, amount: number, kind: 'strike' | 'spike' | 'collide' | 'enemy'): void
  onMove(unit: Unit, path: Cell[], onArrive: () => void): void   // animate; call onArrive when done
  onKill(unit: Unit, cause: 'hp' | 'pit'): void
  onStrike(attacker: Unit, target: Unit): void
  onFlow(flow: number): void
  onState(): void          // generic "redraw HUD/highlights"
  onPhase(phase: GamePhase): void
  onEnemyAct(unit: Unit, kind: 'move' | 'attack'): void
}

export function createGame(grid: Grid, arena: ArenaData, fx: FxHooks) {
  const units: Unit[] = []
  let player!: Unit
  let phase: GamePhase = 'player'
  let flow = TUNE.flowMax
  let armed = true            // strike available? (re-armed by moving)
  let chain = 0               // strikes landed this turn
  let busy = false            // animation in progress → block input

  const key = (c: number, r: number) => `${c}:${r}`

  // ── Occupancy ────────────────────────────────────────────────────────────
  function unitAt(col: number, row: number): Unit | null {
    for (const u of units) if (u.alive && u.col === col && u.row === row) return u
    return null
  }
  function occupied(col: number, row: number, ignore?: Unit): boolean {
    const u = unitAt(col, row)
    return !!u && u !== ignore
  }
  function passable(col: number, row: number, ignore?: Unit): boolean {
    return grid.inBounds(col, row) && !grid.getBlocked(col, row) && !occupied(col, row, ignore)
  }

  // ── Setup ────────────────────────────────────────────────────────────────
  function addUnit(u: Unit) { units.push(u) }
  function setPlayer(u: Unit) { player = u }

  // ── Reachability (BFS, respects pillars/pits/units) ──────────────────────
  function reachable(from: Unit, range: number): Map<string, Cell[]> {
    // returns cell-key → path (list of cells from start to that cell)
    const paths = new Map<string, Cell[]>()
    const start: Cell = { col: from.col, row: from.row }
    paths.set(key(start.col, start.row), [start])
    let frontier: Cell[] = [start]
    for (let step = 0; step < range; step++) {
      const next: Cell[] = []
      for (const cell of frontier) {
        for (const nb of grid.neighbors(cell.col, cell.row, false)) {
          const k = key(nb.col, nb.row)
          if (paths.has(k)) continue
          if (!passable(nb.col, nb.row, from)) continue
          paths.set(k, [...paths.get(key(cell.col, cell.row))!, nb])
          next.push(nb)
        }
      }
      frontier = next
    }
    paths.delete(key(start.col, start.row))   // can't "move" to own cell
    return paths
  }

  // ── Strike targeting ─────────────────────────────────────────────────────
  function strikeTargets(): Unit[] {
    if (!armed) return []
    const out: Unit[] = []
    for (const u of units) {
      if (!u.alive || u.team !== 'enemy') continue
      const d = grid.distance({ col: player.col, row: player.row }, { col: u.col, row: u.row }, 'chebyshev')
      if (d <= TUNE.strikeRange && grid.lineOfSight({ col: player.col, row: player.row }, { col: u.col, row: u.row }))
        out.push(u)
    }
    return out
  }

  // ── Damage / death ────────────────────────────────────────────────────────
  function damage(u: Unit, amount: number, kind: 'strike' | 'spike' | 'collide' | 'enemy') {
    if (!u.alive) return
    u.hp = Math.max(0, u.hp - amount)
    fx.onDamage(u, amount, kind)
    if (u.hp <= 0) kill(u, 'hp')
  }

  function kill(u: Unit, cause: 'hp' | 'pit') {
    if (!u.alive) return
    u.alive = false
    fx.onKill(u, cause)
    if (u.team === 'player') return setPhase('lost')
    if (units.every(e => e.team !== 'enemy' || !e.alive)) setPhase('won')
  }

  // ── Knockback ──────────────────────────────────────────────────────────────
  // Shove `target` one cell along (dc,dr). Pit = instant kill; wall/unit = collide
  // damage and no move; otherwise relocate (and trigger landing-tile effects).
  function knockback(target: Unit, dc: number, dr: number) {
    const nc = target.col + dc, nr = target.row + dr
    if (!grid.inBounds(nc, nr)) { damage(target, TUNE.knockCollide, 'collide'); return }
    if (arena.tileAt(nc, nr) === 'pit') { target.col = nc; target.row = nr; kill(target, 'pit'); return }
    if (!passable(nc, nr, target)) { damage(target, TUNE.knockCollide, 'collide'); return }
    target.col = nc; target.row = nr
    // landing on spikes hurts immediately
    if (arena.tileAt(nc, nr) === 'spike') damage(target, TUNE.spikeDamage, 'spike')
  }

  // ── Player actions ──────────────────────────────────────────────────────────
  function setFlow(v: number) { flow = Math.max(0, Math.min(TUNE.flowMax, v)); fx.onFlow(flow) }

  function strike(target: Unit): boolean {
    if (phase !== 'player' || busy || !armed) return false
    if (!strikeTargets().includes(target)) return false

    const onConduit = arena.tileAt(player.col, player.row) === 'conduit'
    const mult = onConduit ? TUNE.conduitMult : 1
    const dmg = Math.max(1, Math.round(TUNE.baseDamage * (flow / TUNE.flowMax) * mult))

    chain++
    armed = false
    fx.onStrike(player, target)

    const dc = Math.sign(target.col - player.col)
    const dr = Math.sign(target.row - player.row)
    damage(target, dmg, 'strike')
    if (target.alive) knockback(target, dc, dr)

    setFlow(flow - (onConduit ? TUNE.conduitCost : TUNE.flowStrikeCost))
    fx.onLog(onConduit ? `⚡ Conduit strike — ${dmg} dmg!` : `Strike — ${dmg} dmg.${armed ? '' : '  Move to re-arm.'}`)
    fx.onState()
    return true
  }

  function moveTo(dest: Cell): boolean {
    if (phase !== 'player' || busy) return false
    const reach = reachable(player, TUNE.moveRange)
    const path = reach.get(key(dest.col, dest.row))
    if (!path) return false

    busy = true
    fx.onMove(player, path, () => {
      player.col = dest.col; player.row = dest.row

      // Slick: slide one more cell in the travel direction if free
      if (arena.tileAt(player.col, player.row) === 'slick' && path.length >= 2) {
        const prev = path[path.length - 2]
        const sc = player.col + Math.sign(player.col - prev.col)
        const sr = player.row + Math.sign(player.row - prev.row)
        if (passable(sc, sr, player)) { player.col = sc; player.row = sr }
      }

      const ontoConduit = arena.tileAt(player.col, player.row) === 'conduit'
      setFlow(flow + (ontoConduit ? TUNE.conduitRefund : TUNE.flowMoveRefund))
      armed = true                       // moving re-arms the strike — the chain connector
      busy = false
      fx.onLog(armed ? 'Re-armed. Strike or move on.' : '')
      fx.onState()
    })
    return true
  }

  // ── End of player turn → enemy phase ────────────────────────────────────────
  function endTurn() {
    if (phase !== 'player' || busy) return
    applySpikes()                        // standing on spikes hurts at round end
    if (phase !== 'player') return
    setPhase('enemy')
    runEnemyTurns()
  }

  function applySpikes() {
    for (const u of units) {
      if (u.alive && arena.tileAt(u.col, u.row) === 'spike') damage(u, TUNE.spikeDamage, 'spike')
    }
  }

  // ── Enemy AI (sequential, animated) ─────────────────────────────────────────
  function runEnemyTurns() {
    const enemies = units.filter(u => u.alive && u.team === 'enemy')
    let i = 0
    const step = () => {
      if (phase === 'lost') return
      if (i >= enemies.length) return endEnemyPhase()
      const e = enemies[i++]
      if (!e.alive) return step()
      enemyAct(e, step)
    }
    step()
  }

  function enemyAct(e: Unit, done: () => void) {
    const adjacent = () =>
      grid.distance({ col: e.col, row: e.row }, { col: player.col, row: player.row }, 'chebyshev') <= 1

    if (adjacent()) { attackPlayer(e); return setTimeout(done, 280) }

    // move toward the player (BFS reachable, pick cell closest to player)
    const reach = reachable(e, TUNE.enemyMove)
    let best: { cell: Cell; path: Cell[] } | null = null
    let bestD = grid.distance({ col: e.col, row: e.row }, { col: player.col, row: player.row })
    for (const [, path] of reach) {
      const cell = path[path.length - 1]
      const d = grid.distance(cell, { col: player.col, row: player.row })
      if (d < bestD) { bestD = d; best = { cell, path } }
    }

    if (!best) { return setTimeout(done, 120) }
    busy = true
    fx.onEnemyAct(e, 'move')
    fx.onMove(e, best.path, () => {
      e.col = best!.cell.col; e.row = best!.cell.row
      busy = false
      if (adjacent()) attackPlayer(e)
      setTimeout(done, 200)
    })
  }

  function attackPlayer(e: Unit) {
    fx.onEnemyAct(e, 'attack')
    damage(player, TUNE.enemyDamage, 'enemy')
  }

  function endEnemyPhase() {
    if (phase === 'lost' || phase === 'won') return
    // new player turn — flow resets to full, strike re-armed
    setPhase('player')
    chain = 0
    armed = true
    setFlow(TUNE.flowMax)
    fx.onLog('Your move. Flow restored.')
    fx.onState()
  }

  function setPhase(p: GamePhase) { phase = p; fx.onPhase(p) }

  // ── Public surface ──────────────────────────────────────────────────────────
  return {
    units, addUnit, setPlayer,
    get player() { return player },
    get phase()  { return phase },
    get flow()   { return flow },
    get armed()  { return armed },
    get chain()  { return chain },
    get busy()   { return busy },
    unitAt, reachable, strikeTargets, strike, moveTo, endTurn,
  }
}

export type Game = ReturnType<typeof createGame>
