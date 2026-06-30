// 3dtactic — wave run loop: escalating encounters + a pick-1-of-3 upgrade draft
// between waves. HP carries over between waves (no full heal) so a run has real
// stakes; healing is itself a draftable upgrade. Pure logic + a small event surface;
// main.ts wires it to the view (wave banner, draft cards). The sim harness reuses
// the WAVES table and UPGRADES pool to play full runs headlessly with the AI policy.

import type { Game, Modifiers } from './game.js'
import type { ArenaData, Unit, EnemyKind } from './board.js'
import { randomEnemySpawns } from './board.js'

// ── Wave composition table ────────────────────────────────────────────────────
// Each entry informed by sim batches (see ENGINE.md): foe count + how many are the
// tougher archetypes. Past the table, the last entry repeats ("endless" at that
// difficulty) — total is capped at the live enemy pool size (6).
export interface WaveComp { total: number; zoners: number; bruisers: number }

const WAVES: WaveComp[] = [
  { total: 3, zoners: 0, bruisers: 0 },   // wave 1 — gentle intro, all rushers
  { total: 4, zoners: 1, bruisers: 0 },   // wave 2 — the tuned baseline
  { total: 4, zoners: 1, bruisers: 1 },   // wave 3 — bruiser enters
  { total: 5, zoners: 1, bruisers: 1 },   // wave 4
  { total: 5, zoners: 2, bruisers: 1 },   // wave 5
  { total: 6, zoners: 2, bruisers: 1 },   // wave 6+ (repeats)
]

export function waveComp(wave: number): WaveComp {
  return WAVES[Math.min(wave - 1, WAVES.length - 1)]
}

/** Archetype for each enemy slot in a wave, by index (bruisers first, then zoners, rest rushers). */
export function kindsFor(comp: WaveComp): EnemyKind[] {
  const out: EnemyKind[] = []
  for (let i = 0; i < comp.total; i++)
    out.push(i < comp.bruisers ? 'bruiser' : i < comp.bruisers + comp.zoners ? 'zoner' : 'rusher')
  return out
}

// ── Upgrade pool ──────────────────────────────────────────────────────────────
export interface UpgradeDef {
  id:    string
  name:  string
  desc:  string
  /** Modifiers delta, applied first (so a maxHp bump lands before `heal` reads it). */
  delta?(mods: Modifiers): Partial<Modifiers>
  /** Flat heal applied after `delta` — picks up a same-pick max-HP increase. */
  heal?: number
}

export const UPGRADES: UpgradeDef[] = [
  {
    id: 'vitality', name: 'Vitality', desc: '+10 max HP (and heal for it)',
    delta: mods => ({ maxHpBonus: mods.maxHpBonus + 10 }), heal: 10,
  },
  {
    id: 'second-wind', name: 'Second Wind', desc: 'Heal 15 HP right now',
    heal: 15,
  },
  {
    id: 'adrenaline', name: 'Adrenaline', desc: 'Dash cooldown −1 turn',
    delta: mods => ({ dashCdBonus: mods.dashCdBonus + 1 }),
  },
  {
    id: 'momentum', name: 'Momentum', desc: '+8 flow refund per move',
    delta: mods => ({ moveRefundBonus: mods.moveRefundBonus + 8 }),
  },
  {
    id: 'brutality', name: 'Brutality', desc: '+20% strike & dash damage',
    delta: mods => ({ damageMult: mods.damageMult * 1.2 }),
  },
]

export function draftThree(rng: () => number = Math.random): UpgradeDef[] {
  const pool = [...UPGRADES]
  const out: UpgradeDef[] = []
  for (let i = 0; i < 3 && pool.length; i++) out.push(pool.splice(Math.floor(rng() * pool.length), 1)[0])
  return out
}

// Shared "good player" upgrade choice — heal when hurt, otherwise damage/utility first.
// Used by both live autoplay (watch-the-AI) and the headless sim's skilled policy, so
// what you watch is exactly what gets balance-tested.
const AUTO_PRIORITY = ['brutality', 'momentum', 'adrenaline', 'vitality', 'second-wind']
export function pickUpgradeAuto(options: UpgradeDef[], game: Game): UpgradeDef {
  if (game.player.hp <= game.player.maxHp * 0.5) {
    const heal = options.find(o => o.id === 'second-wind') ?? options.find(o => o.id === 'vitality')
    if (heal) return heal
  }
  for (const id of AUTO_PRIORITY) { const m = options.find(o => o.id === id); if (m) return m }
  return options[0]
}

// ── Live run controller ───────────────────────────────────────────────────────
export type RunPhase = 'wave' | 'draft' | 'over'

export interface RunHooks {
  onWaveStart(wave: number, comp: WaveComp): void
  onDraft(options: UpgradeDef[]): void
  onUpgrade(u: UpgradeDef, wave: number): void
  onRunOver(wave: number): void
}

export function createRun(
  game: Game, arena: ArenaData, enemies: Unit[],
  setEnemyKind: (u: Unit, k: EnemyKind) => void,
  hooks: RunHooks, rng: () => number = Math.random,
) {
  let wave = 0
  let phase: RunPhase = 'wave'
  const picked: string[] = []

  function startWave(n: number) {
    wave = n
    const comp = waveComp(n)
    const kinds = kindsFor(comp)
    enemies.forEach((e, i) => { if (i < kinds.length) setEnemyKind(e, kinds[i]) })
    const spawns = randomEnemySpawns(arena, comp.total, rng)
    const carryHp = wave === 1 ? undefined : game.player.hp   // wave 1 starts full; afterward HP carries
    phase = 'wave'
    game.reset({ enemyCells: spawns, carryHp })
    hooks.onWaveStart(wave, comp)
  }

  /** Call after game.phase flips to 'won'/'lost' (from the fx.onPhase hook). */
  function notifyPhase(p: string) {
    if (phase !== 'wave') return
    if (p === 'won') offerDraft()
    else if (p === 'lost') { phase = 'over'; hooks.onRunOver(wave) }
  }

  function offerDraft() {
    phase = 'draft'
    hooks.onDraft(draftThree(rng))
  }

  function chooseUpgrade(u: UpgradeDef) {
    if (phase !== 'draft') return
    picked.push(u.id)
    if (u.delta) game.setModifiers(u.delta(game.modifiers))   // first, so `heal` sees a fresh max
    if (u.heal) game.heal(u.heal)
    hooks.onUpgrade(u, wave)
    startWave(wave + 1)
  }

  function start() {
    picked.length = 0
    game.resetModifiers()
    startWave(1)
  }

  return {
    start, startWave, notifyPhase, chooseUpgrade,
    get wave()   { return wave },
    get phase()  { return phase },
    get picked() { return picked as readonly string[] },
  }
}

export type Run = ReturnType<typeof createRun>
