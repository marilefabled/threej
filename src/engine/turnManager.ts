// Turn-based game skeleton — manages a queue of actors across rounds and
// optional per-turn phases. Works for tactics, RPGs, board games, card games,
// or anything where discrete "whose turn is it?" control matters.
//
//   const turns = createTurnManager({
//     actors: [{ id: 'player', team: 'heroes' }, { id: 'goblin', team: 'enemies' }],
//     phases: ['move', 'attack'],   // omit for a single unnamed phase
//   })
//
//   turns.on('turnStart', s => {
//     if (s.actor.id === 'player') enableInput()
//     else runAI(s.actor).then(() => turns.advance())
//   })
//   turns.on('phaseChange', s => ui.setPhase(s.phase))
//   turns.on('roundStart',  s => console.log('Round', s.round))
//
//   loop.onFrame((_, dt) => turns.update(dt))    // for elapsed tracking
//   btn.onclick = () => turns.advance()           // player ends their turn/phase
//   turns.start()

// ── Types ──────────────────────────────────────────────────────────────────

export interface TurnActor {
  id: string
  team?: string   // optional group name — useful for team-vs-team games
}

export interface TurnState {
  round:      number      // 1-indexed; increments after all actors have gone
  actor:      TurnActor   // whose turn it currently is
  actorIndex: number      // index into the actor queue (0-indexed)
  phase:      string      // current phase name (default 'action' if no phases given)
  phaseIndex: number      // index into the phases array (0-indexed)
  elapsed:    number      // seconds since the current phase started
}

export type TurnEvent =
  | 'roundStart'   // before the first actor of a round (state reflects actor 0 / phase 0)
  | 'turnStart'    // when a new actor's turn begins (first phase)
  | 'phaseChange'  // when the phase advances within a turn (not fired for the first phase — use turnStart)
  | 'turnEnd'      // after an actor's last phase completes
  | 'roundEnd'     // after all actors have taken their turns

export interface TurnManagerOpts {
  actors:   TurnActor[]
  phases?:  string[]    // per-turn phase list, e.g. ['move','attack','end']; default ['action']
  loop?:    boolean     // whether rounds repeat indefinitely (default true)
}

export interface TurnManager {
  // ── Lifecycle ──────────────────────────────────────────────────────────
  start(): void
  stop(): void
  /** Advance elapsed timer. Call from loop.onFrame each frame. */
  update(dt: number): void

  // ── Navigation ────────────────────────────────────────────────────────
  /** Move to the next phase, or (if last phase) end turn and start the next actor. */
  advance(): void
  /** Skip all remaining phases for the current actor and start the next actor. */
  skipTurn(): void
  /** End all remaining actors in the current round and start the next round. */
  skipRound(): void

  // ── Queue management ──────────────────────────────────────────────────
  addActor(actor: TurnActor, at?: number): void
  removeActor(id: string): void
  /** Re-sort the actor queue without breaking the in-flight turn.
   *  Common use: sort by initiative / speed stat at the start of each round. */
  reorder(fn: (actors: TurnActor[]) => TurnActor[]): void

  // ── Events ────────────────────────────────────────────────────────────
  on(event: TurnEvent, fn: (state: TurnState) => void): () => void

  // ── Read-only state ───────────────────────────────────────────────────
  readonly state:   TurnState | null   // null before start() or after stop() with loop:false
  readonly active:  boolean
  readonly round:   number
  readonly actors:  readonly TurnActor[]
  readonly phases:  readonly string[]
}

// ── Implementation ─────────────────────────────────────────────────────────

export function createTurnManager(opts: TurnManagerOpts): TurnManager {
  const actorQueue: TurnActor[] = [...opts.actors]
  const phaseList: string[]     = opts.phases?.length ? [...opts.phases] : ['action']
  const repeating               = opts.loop !== false

  let active     = false
  let round      = 0
  let actorIdx   = 0
  let phaseIdx   = 0
  let elapsed    = 0

  const handlers = new Map<TurnEvent, Set<(s: TurnState) => void>>()

  function snap(): TurnState {
    return {
      round, elapsed,
      actor:      actorQueue[actorIdx],
      actorIndex: actorIdx,
      phase:      phaseList[phaseIdx],
      phaseIndex: phaseIdx,
    }
  }

  function fire(ev: TurnEvent) {
    const s = snap()
    handlers.get(ev)?.forEach(fn => { try { fn(s) } catch (e) { console.error(`[TurnManager] ${ev}`, e) } })
  }

  function beginPhase(isFirstOfTurn: boolean) {
    elapsed = 0
    if (isFirstOfTurn) fire('turnStart')
    else               fire('phaseChange')
  }

  function beginTurn() {
    phaseIdx = 0
    beginPhase(true)
  }

  function beginRound() {
    actorIdx = 0
    round++
    fire('roundStart')
    beginTurn()
  }

  function _advance() {
    if (!active || actorQueue.length === 0) return

    // Next phase within this turn?
    if (phaseIdx < phaseList.length - 1) {
      phaseIdx++
      beginPhase(false)
      return
    }

    // Last phase — end this actor's turn
    fire('turnEnd')

    // Next actor?
    if (actorIdx < actorQueue.length - 1) {
      actorIdx++
      beginTurn()
      return
    }

    // Last actor — end the round
    fire('roundEnd')

    if (repeating) {
      beginRound()
    } else {
      active = false
    }
  }

  return {
    start() {
      if (active) return
      active   = true
      actorIdx = 0
      phaseIdx = 0
      round    = 0
      beginRound()
    },

    stop() {
      active = false
    },

    update(dt) {
      if (active) elapsed += dt
    },

    advance() { _advance() },

    skipTurn() {
      if (!active) return
      // Jump to last phase then advance (which triggers turnEnd + moves to next actor)
      phaseIdx = phaseList.length - 1
      _advance()
    },

    skipRound() {
      if (!active) return
      // Keep advancing until round changes
      const startRound = round
      while (active && round === startRound) _advance()
    },

    addActor(actor, at) {
      if (at != null) actorQueue.splice(at, 0, actor)
      else actorQueue.push(actor)
    },

    removeActor(id) {
      const i = actorQueue.findIndex(a => a.id === id)
      if (i === -1) return
      actorQueue.splice(i, 1)
      // Keep actorIdx valid
      if (actorIdx >= actorQueue.length) actorIdx = Math.max(0, actorQueue.length - 1)
    },

    reorder(fn) {
      const currentId = actorQueue[actorIdx]?.id
      const sorted    = fn([...actorQueue])
      actorQueue.length = 0
      actorQueue.push(...sorted)
      const newIdx = actorQueue.findIndex(a => a.id === currentId)
      actorIdx = newIdx >= 0 ? newIdx : 0
    },

    on(event, fn) {
      if (!handlers.has(event)) handlers.set(event, new Set())
      handlers.get(event)!.add(fn)
      return () => handlers.get(event)?.delete(fn)
    },

    get state()  { return active && actorQueue.length > 0 ? snap() : null },
    get active() { return active },
    get round()  { return round },
    get actors() { return actorQueue as readonly TurnActor[] },
    get phases() { return phaseList  as readonly string[] },
  }
}
