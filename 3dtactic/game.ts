// 3dtactic — core rules. Two hero classes (Striker / Lancer), a flow/chain action
// economy, a Style→Finisher payoff layer, telegraphed enemy threat ranges, tactical
// tile effects, a spreading ember hazard, and win/lose. Pure logic + an FxHooks
// event surface; the view layer (main.ts) renders state and plays feedback.

import type { Grid, Cell } from '../src/engine/index.js'
import type { ArenaData, Unit, TileType } from './board.js'

// ── Tunables ──────────────────────────────────────────────────────────────────
export const TUNE = {
  flowMax:        100,
  baseDamage:     10,    // damage at full flow

  // Striker
  flowStrikeCost: 40,
  flowMoveRefund: 18,
  conduitMult:    1.7,
  conduitCost:    22,
  conduitRefund:  30,
  moveRange:      2,     // tiles per move (sweep: 2 lands skilled ~78% — challenging-but-fair)
  knockCollide:   4,
  diagonalMelee:  true,  // strikes/attacks hit the 8 surrounding tiles (false = 4 orthogonal only)

  // Dash skill (folded in from the old Lancer) — a cooldown-gated lunge that pierces
  // a line of foes and cleaves on landing; re-arms you (acts as your move for the turn).
  dashRange:      4,
  dashCooldown:   2,     // player turns between uses

  // Style / finisher
  styleMax:        100,
  styleStrike:     12,   // base per hit
  styleNewFoe:     8,    // hitting a different foe than last
  styleConduit:    10,
  styleEnv:        15,   // knockback collide / pit kill
  finisherCap:     2,
  finisherMult:    2.0,  // damage multiplier
  finisherDamage:  16,   // base (pre-multiplier) for finisher hits

  // Hazards
  spikeDamage:     5,
  emberDamage:     6,
  emberSpreadRounds: 2,  // an ember spreads for this many rounds
  emberBurnout:    4,    // ember removed after this many rounds
  emberCap:        12,

  // Units
  playerHp:        30,

  // Per-archetype enemy stats. rusher = fast swarmer; zoner = ranged area-denial
  // (needs `range`, uses zonerAct); bruiser = tanky heavy-hitter (melee, pits are the
  // premium answer since you can't burst it down).
  enemy: {
    rusher:  { hp: 20, dmg: 10, move: 3 },
    zoner:   { hp: 12, dmg: 8,  move: 2, range: 3 },
    bruiser: { hp: 40, dmg: 15, move: 2 },
  } as Record<string, { hp: number; dmg: number; move: number; range?: number }>,
}

export type GamePhase = 'player' | 'enemy' | 'won' | 'lost'

// Run-time deltas the upgrade draft (run.ts) layers on top of TUNE. Neutral defaults
// mean a single encounter (no run) behaves exactly as before — additive/opt-in only.
export interface Modifiers {
  maxHpBonus:      number  // added to TUNE.playerHp
  dashCdBonus:     number  // subtracted from TUNE.dashCooldown (floor 1)
  moveRefundBonus: number  // added to the flow refund on every move
  damageMult:      number  // multiplies strike/dash/finisher damage
  styleMult:       number  // multiplies all style gains
}
export const DEFAULT_MODIFIERS: Modifiers = { maxHpBonus: 0, dashCdBonus: 0, moveRefundBonus: 0, damageMult: 1, styleMult: 1 }

export interface FxHooks {
  onLog(msg: string): void
  onDamage(unit: Unit, amount: number, kind: 'strike' | 'spike' | 'collide' | 'enemy' | 'ember' | 'dash'): void
  onMove(unit: Unit, path: Cell[], onArrive: () => void): void
  onKill(unit: Unit, cause: 'hp' | 'pit'): void
  onStrike(attacker: Unit, target: Unit): void
  onDash(attacker: Unit, from: Cell, to: Cell, hits: Unit[]): void
  onFinisher(): void
  onStyleCharge(): void
  onState(): void
  onPhase(phase: GamePhase): void
  onEnemyAct(unit: Unit, kind: 'move' | 'attack' | 'whiff'): void
}

const DIRS: [number, number][] = [[0, 1], [1, 0], [0, -1], [-1, 0]]

export interface GameOpts {
  /** Defer a callback (enemy-phase pacing). Default setTimeout; sims pass a synchronous runner. */
  schedule?: (fn: () => void, ms: number) => void
}

export function createGame(grid: Grid, arena: ArenaData, fx: FxHooks, opts: GameOpts = {}) {
  const schedule = opts.schedule ?? ((fn: () => void, ms: number) => { setTimeout(fn, ms) })

  const units: Unit[] = []
  let player!: Unit

  let phase: GamePhase = 'player'
  let flow = TUNE.flowMax
  let armed = true     // a strike is available
  let moved = false    // moved since the last strike — enforces strict move↔strike alternation
  let dashCd = 0       // turns until the dash skill is ready again
  let chain = 0
  let busy = false

  let style = 0
  let finishers = 0
  let lastTargetId: string | null = null
  let vaultLoaded = false
  let modifiers: Modifiers = { ...DEFAULT_MODIFIERS }

  // dynamic ember hazard
  const embers = new Map<string, number>()   // cellKey → age (rounds)

  // telegraph: cellKey → number of enemies threatening it
  let threats = new Map<string, number>()

  const key = (c: number, r: number) => `${c}:${r}`
  const tileAt = (c: number, r: number) => arena.tileAt(c, r) as TileType
  const eStats = (e: Unit) => TUNE.enemy[e.kind ?? 'rusher']

  // ── Occupancy ────────────────────────────────────────────────────────────
  function unitAt(col: number, row: number): Unit | null {
    for (const u of units) if (u.alive && u.col === col && u.row === row) return u
    return null
  }
  function occupied(col: number, row: number, ignore?: Unit) {
    const u = unitAt(col, row); return !!u && u !== ignore
  }
  function passable(col: number, row: number, ignore?: Unit) {
    return grid.inBounds(col, row) && !grid.getBlocked(col, row) && !occupied(col, row, ignore)
  }
  // melee adjacency — 8 surrounding tiles, or 4 orthogonal when diagonalMelee is off
  function isAdjacent(a: Cell, b: Cell) {
    return grid.distance(a, b, TUNE.diagonalMelee ? 'chebyshev' : 'manhattan') === 1
  }
  const meleeOffsets = (): [number, number][] => TUNE.diagonalMelee
    ? [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]
    : DIRS

  // ── Reachability (BFS) ─────────────────────────────────────────────────────
  // ignoreUnits=true → for telegraph (max reach); false → for real movement.
  function reachable(from: Unit, range: number, ignoreUnits = false): Map<string, Cell[]> {
    const paths = new Map<string, Cell[]>()
    const start = { col: from.col, row: from.row }
    paths.set(key(start.col, start.row), [start])
    let frontier = [start]
    for (let step = 0; step < range; step++) {
      const next: Cell[] = []
      for (const cell of frontier) {
        for (const [dc, dr] of DIRS) {
          const nc = cell.col + dc, nr = cell.row + dr
          const k = key(nc, nr)
          if (paths.has(k)) continue
          const ok = grid.inBounds(nc, nr) && !grid.getBlocked(nc, nr) && (ignoreUnits || !occupied(nc, nr, from))
          if (!ok) continue
          paths.set(k, [...paths.get(key(cell.col, cell.row))!, { col: nc, row: nr }])
          next.push({ col: nc, row: nr })
        }
      }
      frontier = next
    }
    paths.delete(key(start.col, start.row))
    return paths
  }

  // ── Telegraph: each enemy's threatened cells next phase ────────────────────
  function standingCells(e: Unit, move: number): Cell[] {
    const stand = reachable(e, move, true)
    return [{ col: e.col, row: e.row }, ...[...stand.values()].map(p => p[p.length - 1])]
  }
  // Rusher: every cell it could move-and-strike (melee, 8-neighbour).
  function rusherThreatCells(e: Unit): Set<string> {
    const out = new Set<string>()
    for (const a of standingCells(e, eStats(e).move)) {
      for (const [dc, dr] of meleeOffsets()) {
        const c = a.col + dc, r = a.row + dr
        if (grid.inBounds(c, r) && !grid.getBlocked(c, r)) out.add(key(c, r))
      }
    }
    return out
  }
  // Zoner: every cell it could shoot — within fire range of some reachable stand
  // cell, with line of sight. Big, ranged footprint → shrinks your safe pockets
  // (and pillars are real cover, since LoS is blocked by them).
  function zonerThreatCells(e: Unit): Set<string> {
    const out = new Set<string>()
    const zs = TUNE.enemy.zoner
    for (const a of standingCells(e, zs.move))
      for (const b of grid.inRange(a.col, a.row, zs.range!, 'chebyshev'))
        if (grid.lineOfSight(a, b)) out.add(key(b.col, b.row))
    return out
  }
  function enemyThreatCells(e: Unit): Set<string> {
    return e.kind === 'zoner' ? zonerThreatCells(e) : rusherThreatCells(e)
  }

  function computeThreats() {
    const m = new Map<string, number>()
    for (const e of units) {
      if (!e.alive || e.team !== 'enemy') continue
      for (const k of enemyThreatCells(e)) m.set(k, (m.get(k) ?? 0) + 1)
    }
    threats = m
  }

  // ── Targeting helpers (for the view's highlights & input) ──────────────────
  function strikeTargets(): Unit[] {
    if (!armed) return []
    const out: Unit[] = []
    for (const u of units) {
      if (!u.alive || u.team !== 'enemy') continue
      if (isAdjacent(player, u) && grid.lineOfSight({ col: player.col, row: player.row }, { col: u.col, row: u.row })) out.push(u)
    }
    return out
  }

  function canMove() { return !moved }
  function canDash() { return dashCd === 0 && dashOptions().length > 0 }
  function moveCells(): Cell[] {
    if (!canMove()) return []
    return [...reachable(player, TUNE.moveRange).values()].map(p => p[p.length - 1])
  }

  // For a Lancer: every dashable landing cell + the foes it would hit. A dash hits
  // foes pierced ON the line, PLUS foes orthogonally adjacent to where it lands
  // (the "cleave" on arrival) — so landing beside a cluster is rewarded.
  interface DashOption { dest: Cell; dir: [number, number]; hits: Unit[] }
  function adjacentFoes(col: number, row: number, exclude: Unit[]): Unit[] {
    const out: Unit[] = []
    for (const [dc, dr] of DIRS) {
      const u = unitAt(col + dc, row + dr)
      if (u && u.team === 'enemy' && !exclude.includes(u)) out.push(u)
    }
    return out
  }
  function dashOptions(): DashOption[] {
    const out: DashOption[] = []
    for (const dir of DIRS) {
      const passed: Unit[] = []
      for (let i = 1; i <= TUNE.dashRange; i++) {
        const c = player.col + dir[0] * i, r = player.row + dir[1] * i
        if (!grid.inBounds(c, r) || grid.getBlocked(c, r)) break   // pillar / pit / edge stops the dash
        const u = unitAt(c, r)
        if (u && u.team === 'enemy') { passed.push(u); continue }   // pierce through foes
        if (u) break                                                // (no other blockers, but be safe)
        out.push({ dest: { col: c, row: r }, dir, hits: [...passed, ...adjacentFoes(c, r, passed)] })
      }
    }
    return out
  }

  // ── Style / finisher ────────────────────────────────────────────────────────
  function addStyle(amount: number) {
    style += amount * modifiers.styleMult
    while (style >= TUNE.styleMax && finishers < TUNE.finisherCap) {
      style -= TUNE.styleMax
      finishers++
      fx.onStyleCharge()
    }
    if (style > TUNE.styleMax) style = TUNE.styleMax
  }

  // Finisher = CLEAVE: every foe adjacent to you.
  function finisherReady() { return finishers > 0 && finisherTargets().length > 0 }
  function finisherTargets(): Unit[] {
    return units.filter(u => u.alive && u.team === 'enemy' && isAdjacent(player, u))
  }

  // ── Damage / death ─────────────────────────────────────────────────────────
  function damage(u: Unit, amount: number, kind: 'strike' | 'spike' | 'collide' | 'enemy' | 'ember' | 'dash') {
    if (!u.alive || amount <= 0) return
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

  // ── Shove (knockback / pull) — flings through springs, kills in pits ──────────
  // Builds the full path first (resolving collide/pit/spring chaining purely as data),
  // then plays it through fx.onMove — the SAME hook a normal move uses — so the view
  // animates the slide. Damage/death land in the `settle` callback, fired when the
  // slide visually finishes (immediately if it didn't move at all, e.g. blocked).
  function shove(target: Unit, dc: number, dr: number) {
    if (!target.alive) return
    const path: Cell[] = [{ col: target.col, row: target.row }]
    let collide = false, pitKill = false
    for (let depth = 0; depth < 4; depth++) {
      const cur = path[path.length - 1]
      const nc = cur.col + dc, nr = cur.row + dr
      if (!grid.inBounds(nc, nr)) { collide = true; break }
      const t = tileAt(nc, nr)
      if (t === 'pit') { path.push({ col: nc, row: nr }); pitKill = true; break }
      if (!passable(nc, nr, target)) { collide = true; break }
      path.push({ col: nc, row: nr })
      if (t !== 'spring') break        // landed normally
      // else: spring — loop continues for one more cell
    }

    const landed = path[path.length - 1]
    const moved = path.length > 1
    if (moved) { target.col = landed.col; target.row = landed.row }

    const settle = () => {
      if (collide) { damage(target, TUNE.knockCollide, 'collide'); addStyle(TUNE.styleEnv) }
      else if (pitKill) { addStyle(TUNE.styleEnv); kill(target, 'pit') }
      else {
        const t = tileAt(landed.col, landed.row)
        if (t === 'spike') damage(target, TUNE.spikeDamage, 'spike')
        if (embers.has(key(landed.col, landed.row))) damage(target, TUNE.emberDamage, 'ember')
      }
    }
    if (moved) fx.onMove(target, path, settle)
    else settle()   // blocked on the very first step — no displacement, resolve immediately
  }

  // ── Voluntary arrival (player only): slick slides, spring boosts, safely ──────
  function playerArrive(dir: [number, number]) {
    const t = tileAt(player.col, player.row)
    if (t === 'vault') vaultLoaded = true
    if ((t === 'slick' || t === 'spring') && dir) {
      const nc = player.col + dir[0], nr = player.row + dir[1]
      const nt = grid.inBounds(nc, nr) ? tileAt(nc, nr) : 'pillar'
      const safe = passable(nc, nr, player) && nt !== 'pit' && nt !== 'spike' && !embers.has(key(nc, nr))
      if (safe) { player.col = nc; player.row = nr; playerArrive(dir) }   // chain slides safely
    }
  }

  // ── Player: Striker ───────────────────────────────────────────────────────
  function setFlow(v: number) { flow = Math.max(0, Math.min(TUNE.flowMax, v)) }

  function strike(target: Unit): boolean {
    if (phase !== 'player' || busy || !armed) return false
    if (!strikeTargets().includes(target)) return false

    const onConduit = tileAt(player.col, player.row) === 'conduit'
    const onHook    = tileAt(player.col, player.row) === 'hook'
    const free      = vaultLoaded
    const mult      = onConduit ? TUNE.conduitMult : 1
    const dmg       = Math.max(1, Math.round(TUNE.baseDamage * (flow / TUNE.flowMax) * mult * modifiers.damageMult))

    chain++
    armed = false
    moved = false        // a strike re-opens your move (move↔strike alternation)
    fx.onStrike(player, target)

    // style
    addStyle(TUNE.styleStrike)
    if (lastTargetId && lastTargetId !== target.id) addStyle(TUNE.styleNewFoe)
    if (onConduit) addStyle(TUNE.styleConduit)
    lastTargetId = target.id

    const dc = Math.sign(target.col - player.col)
    const dr = Math.sign(target.row - player.row)
    damage(target, dmg, 'strike')
    if (target.alive) onHook ? shove(target, -dc, -dr) : shove(target, dc, dr)  // hook pulls toward you

    if (free) { vaultLoaded = false /* no flow cost */ }
    else setFlow(flow - (onConduit ? TUNE.conduitCost : TUNE.flowStrikeCost))

    fx.onLog(
      free ? `Vault strike — ${dmg} dmg, free!` :
      onConduit ? `⚡ Conduit strike — ${dmg} dmg!` :
      onHook ? `↩ Hooked — ${dmg} dmg, foe pulled in.` :
      `Strike — ${dmg} dmg. Move to re-arm.`)
    computeThreats(); fx.onState()
    return true
  }

  function moveTo(dest: Cell): boolean {
    if (phase !== 'player' || busy || !canMove()) return false
    const path = reachable(player, TUNE.moveRange).get(key(dest.col, dest.row))
    if (!path) return false
    const dir: [number, number] = [Math.sign(dest.col - path[path.length - 2].col), Math.sign(dest.row - path[path.length - 2].row)]

    busy = true
    moved = true         // spent your move — must strike to move again
    player.col = dest.col; player.row = dest.row
    fx.onMove(player, path, () => {
      playerArrive(dir)
      const onConduit = tileAt(player.col, player.row) === 'conduit'
      setFlow(flow + (onConduit ? TUNE.conduitRefund : TUNE.flowMoveRefund) + modifiers.moveRefundBonus)
      armed = true
      busy = false
      computeThreats(); fx.onState()
    })
    return true
  }

  // ── Dash skill — lunge through a line of foes (pierce + cleave on landing) ─────
  // Cooldown-gated; re-arms you and counts as your move for the turn.
  function dash(dest: Cell): boolean {
    if (phase !== 'player' || busy || !canDash()) return false
    const opt = dashOptions().find(o => o.dest.col === dest.col && o.dest.row === dest.row)
    if (!opt) return false

    const dmg = Math.max(1, Math.round(TUNE.baseDamage * (flow / TUNE.flowMax) * modifiers.damageMult))
    const from = { col: player.col, row: player.row }
    chain++
    dashCd = Math.max(1, TUNE.dashCooldown - modifiers.dashCdBonus)
    moved = true; armed = true          // the dash IS your move — re-arms the strike

    busy = true
    player.col = dest.col; player.row = dest.row

    fx.onDash(player, from, dest, opt.hits)
    for (const h of opt.hits) {
      addStyle(TUNE.styleStrike)
      if (lastTargetId && lastTargetId !== h.id) addStyle(TUNE.styleNewFoe)
      lastTargetId = h.id
      damage(h, dmg, 'dash')
    }
    if (opt.hits.length >= 2) addStyle(TUNE.styleEnv)   // multi-pierce flourish

    fx.onLog(opt.hits.length ? `Dash — pierced ${opt.hits.length} for ${dmg} each!` : 'Dash — repositioned.')
    fx.onMove(player, [from, dest], () => { busy = false; computeThreats(); fx.onState() })
    return true
  }

  // ── Finisher — CLEAVE every adjacent foe ──────────────────────────────────────
  function useFinisher(): boolean {
    if (phase !== 'player' || busy || finishers < 1) return false
    const targets = finisherTargets()
    if (!targets.length) return false
    finishers--
    fx.onFinisher()

    const dmg = Math.round(TUNE.finisherDamage * TUNE.finisherMult * modifiers.damageMult)
    for (const t of [...targets]) {
      const dc = Math.sign(t.col - player.col), dr = Math.sign(t.row - player.row)
      damage(t, dmg, 'strike')
      if (t.alive) shove(t, dc, dr)
    }
    armed = true            // finisher keeps you in the fight
    moved = false           // …and re-opens your move
    setFlow(TUNE.flowMax)
    chain++
    fx.onLog(`★ CLEAVE — ${dmg} to all around you!`)
    computeThreats(); fx.onState()
    return true
  }

  function dist(a: Cell, b: Cell) { return grid.distance(a, b, 'chebyshev') }

  // ── End of player turn → hazards → enemy phase → re-plan ───────────────────
  function endTurn() {
    if (phase !== 'player' || busy) return
    setPhase('enemy')
    runEnemyPhase()
  }

  function runEnemyPhase() {
    const enemies = units.filter(u => u.alive && u.team === 'enemy')
    let i = 0
    const step = () => {
      if (phase === 'lost') return
      if (i >= enemies.length) return roundEnd()
      const e = enemies[i++]
      if (!e.alive) return step()
      enemyAct(e, step)
    }
    step()
  }

  // Would the player, striking an enemy standing on `cell`, knock it into a pit?
  function pitTrap(cell: Cell, pc: Cell): boolean {
    if (grid.distance(cell, pc, 'chebyshev') !== 1) return false
    const dc = Math.sign(cell.col - pc.col), dr = Math.sign(cell.row - pc.row)
    return tileAt(cell.col + dc, cell.row + dr) === 'pit'
  }
  function cellRisk(cell: Cell, pc: Cell): number {
    let r = 0
    if (pitTrap(cell, pc)) r += 100              // don't feed yourself to a knockback pit
    const t = tileAt(cell.col, cell.row)
    if (t === 'spike') r += 8
    if (embers.has(key(cell.col, cell.row))) r += 8
    return r
  }

  // Zoner: keep distance and shoot. Fire if it has line-of-sight + range from where it
  // stands; otherwise reposition to a cell that gets a shot (preferring ~fire-range away,
  // low risk); if none, edge closer to gain LoS. Never feeds itself into melee/pits.
  function zonerAct(e: Unit, done: () => void) {
    const pc = { col: player.col, row: player.row }
    const here = { col: e.col, row: e.row }
    const R = TUNE.enemy.zoner.range!
    const canFire = (c: Cell) => grid.distance(c, pc, 'chebyshev') <= R && grid.lineOfSight(c, pc)

    if (canFire(here)) { fireZoner(e); return delay(done, 260) }

    const reach = reachable(e, TUNE.enemy.zoner.move, false)
    let shot: { cell: Cell; path: Cell[] } | null = null, shotScore = -Infinity
    let creep: { cell: Cell; path: Cell[] } | null = null, creepCost = grid.distance(here, pc) * 10 + cellRisk(here, pc)
    for (const [, path] of reach) {
      const cell = path[path.length - 1]
      if (canFire(cell)) {
        const s = -Math.abs(grid.distance(cell, pc, 'chebyshev') - R) * 2 - cellRisk(cell, pc)
        if (s > shotScore) { shotScore = s; shot = { cell, path } }
      }
      const cost = grid.distance(cell, pc) * 10 + cellRisk(cell, pc)   // edge toward a future shot
      if (cost < creepCost) { creepCost = cost; creep = { cell, path } }
    }

    const target = shot ?? creep
    if (!target) { if (canFire(here)) { fireZoner(e); return delay(done, 260) } return delay(done, 100) }

    busy = true
    fx.onEnemyAct(e, 'move')
    e.col = target.cell.col; e.row = target.cell.row
    fx.onMove(e, target.path, () => {
      busy = false
      if (canFire({ col: e.col, row: e.row })) fireZoner(e)
      else if (enemyThreatCells(e).has(key(pc.col, pc.row))) fx.onEnemyAct(e, 'whiff')
      delay(done, 180)
    })
  }
  function fireZoner(e: Unit) { fx.onEnemyAct(e, 'attack'); damage(player, TUNE.enemy.zoner.dmg, 'enemy') }

  function enemyAct(e: Unit, done: () => void) {
    if (e.kind === 'zoner') return zonerAct(e, done)
    const pc = { col: player.col, row: player.row }
    const willHit = enemyThreatCells(e).has(key(pc.col, pc.row))
    const reach = reachable(e, eStats(e).move, false)
    const here = { col: e.col, row: e.row }
    let target: { cell: Cell; path: Cell[] } | null = null

    if (willHit) {
      // attack from the SAFEST adjacent cell (avoid pit-knockback lines), then closest
      let bestRisk = Infinity, bestDist = Infinity
      for (const [, path] of reach) {
        const cell = path[path.length - 1]
        if (!isAdjacent(cell, pc)) continue
        const risk = cellRisk(cell, pc), d = grid.distance(cell, pc)
        if (risk < bestRisk || (risk === bestRisk && d < bestDist)) { bestRisk = risk; bestDist = d; target = { cell, path } }
      }
      if (!target && isAdjacent(here, pc)) { attackPlayer(e); return delay(done, 260) }
    }
    if (!target) {
      // advance: minimise distance, but a pit-trap / hazard cell counts as far worse
      let bestCost = grid.distance(here, pc) * 10 + cellRisk(here, pc)
      for (const [, path] of reach) {
        const cell = path[path.length - 1]
        const cost = grid.distance(cell, pc) * 10 + cellRisk(cell, pc)
        if (cost < bestCost) { bestCost = cost; target = { cell, path } }
      }
    }
    if (!target) {
      if (isAdjacent(here, pc)) { attackPlayer(e); return delay(done, 260) }
      return delay(done, 100)
    }

    busy = true
    fx.onEnemyAct(e, 'move')
    e.col = target.cell.col; e.row = target.cell.row
    fx.onMove(e, target.path, () => {
      busy = false
      if (isAdjacent({ col: e.col, row: e.row }, pc) && willHit) attackPlayer(e)
      else if (willHit) fx.onEnemyAct(e, 'whiff')
      delay(done, 180)
    })
  }

  function attackPlayer(e: Unit) { fx.onEnemyAct(e, 'attack'); damage(player, eStats(e).dmg, 'enemy') }
  function delay(fn: () => void, ms: number) { schedule(fn, ms) }

  function isOver() { return phase === 'lost' || phase === 'won' }

  function roundEnd() {
    if (isOver()) return
    applyHazards()
    if (isOver()) return
    spreadEmbers()
    // new player turn
    flow = TUNE.flowMax; armed = true; moved = false; chain = 0; vaultLoaded = false
    lastTargetId = null
    if (dashCd > 0) dashCd--
    computeThreats()
    setPhase('player')
    fx.onLog('Your move. Flow restored.')
    fx.onState()
  }

  function applyHazards() {
    for (const u of units) {
      if (!u.alive) continue
      if (tileAt(u.col, u.row) === 'spike') damage(u, TUNE.spikeDamage, 'spike')
      if (embers.has(key(u.col, u.row))) damage(u, TUNE.emberDamage, 'ember')
    }
  }

  function spreadEmbers() {
    const additions: string[] = []
    for (const [k, age] of embers) {
      if (age < TUNE.emberSpreadRounds && embers.size + additions.length < TUNE.emberCap) {
        const [c, r] = k.split(':').map(Number)
        for (const [dc, dr] of DIRS) {
          const nc = c + dc, nr = r + dr, nk = key(nc, nr)
          if (!grid.inBounds(nc, nr) || grid.getBlocked(nc, nr)) continue
          if (embers.has(nk) || additions.includes(nk)) continue
          additions.push(nk); break   // one new cell per ember per round
        }
      }
    }
    // age + burn out
    for (const k of [...embers.keys()]) {
      const a = (embers.get(k)! + 1)
      if (a > TUNE.emberBurnout) embers.delete(k); else embers.set(k, a)
    }
    for (const k of additions) embers.set(k, 0)
    emitEmbers()
  }

  function emitEmbers() { /* view reads emberCells() on refresh */ }

  function setPhase(p: GamePhase) { phase = p; fx.onPhase(p) }

  // ── Setup / reset ──────────────────────────────────────────────────────────
  function addUnit(u: Unit) { units.push(u) }
  function setPlayer(u: Unit) { player = u }

  function reset(setup: { playerCell?: Cell; enemyCells?: Cell[]; emberCells?: Cell[]; carryHp?: number } = {}) {
    const pStart = setup.playerCell ?? arena.playerStart
    player.col = pStart.col; player.row = pStart.row
    const maxHp = TUNE.playerHp + modifiers.maxHpBonus
    player.maxHp = maxHp
    player.hp = setup.carryHp != null ? Math.max(1, Math.min(setup.carryHp, maxHp)) : maxHp
    player.alive = true
    if (player.mesh) player.mesh.visible = true

    const spawns = setup.enemyCells ?? arena.enemyStarts
    const foes = units.filter(u => u.team === 'enemy')
    foes.forEach((e, i) => {
      if (i < spawns.length) {
        e.col = spawns[i].col; e.row = spawns[i].row
        const hp = eStats(e).hp
        e.hp = hp; e.maxHp = hp; e.alive = true
        if (e.mesh) e.mesh.visible = true
      } else {
        e.alive = false
        if (e.mesh) e.mesh.visible = false
      }
    })

    flow = TUNE.flowMax; armed = true; moved = false; dashCd = 0; chain = 0; busy = false
    style = 0; finishers = 0; lastTargetId = null; vaultLoaded = false
    embers.clear()
    for (const s of (setup.emberCells ?? arena.emberStarts)) embers.set(key(s.col, s.row), 0)
    phase = 'player'
    computeThreats()
    fx.onPhase('player')
    fx.onLog('Strike, then move to re-arm.')
    fx.onState()
  }

  function emberCells(): Cell[] {
    return [...embers.keys()].map(k => { const [c, r] = k.split(':').map(Number); return { col: c, row: r } })
  }

  // ── Run-loop hooks (upgrades) ────────────────────────────────────────────────
  function heal(amount: number) {
    if (!player.alive) return
    // recompute from source-of-truth (not the cached field) so a maxHp-boosting
    // upgrade applied earlier in the same pick is reflected immediately
    const effectiveMax = TUNE.playerHp + modifiers.maxHpBonus
    player.maxHp = effectiveMax
    player.hp = Math.min(effectiveMax, player.hp + amount)
    fx.onState()
  }
  function setModifiers(delta: Partial<Modifiers>) { modifiers = { ...modifiers, ...delta } }
  function resetModifiers() { modifiers = { ...DEFAULT_MODIFIERS } }

  // ── Public surface ──────────────────────────────────────────────────────────
  return {
    units, addUnit, setPlayer, reset,
    get player()    { return player },
    get phase()     { return phase },
    get flow()      { return flow },
    get armed()     { return armed },
    get moved()     { return moved },
    canMove, canDash,
    get dashCd()    { return dashCd },
    get chain()     { return chain },
    get busy()      { return busy },
    get style()     { return style },
    get finishers() { return finishers },
    get vaultLoaded() { return vaultLoaded },
    threats: () => threats,
    threatAt: (c: number, r: number) => threats.get(key(c, r)) ?? 0,
    emberCells,
    strikeTargets, moveCells, dashOptions, finisherReady, finisherTargets,
    strike, moveTo, dash, useFinisher, endTurn,
    heal, setModifiers, resetModifiers,
    get modifiers() { return modifiers },
    // debug surface for headless verification (rAF-independent logic checks)
    debug: {
      reachable, enemyThreatCells, computeThreats, addStyle, key, spreadEmbers,
      setVaultLoaded: (v: boolean) => { vaultLoaded = v },
    },
  }
}

export type Game = ReturnType<typeof createGame>
