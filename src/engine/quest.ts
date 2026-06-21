// Quest log — tracks player objectives and multi-task progress toward completion.
// Works for RPG quest chains, exploration goals, tutorial checklists, or any
// "collect N / kill N / reach N" objective system.
//
//   const quests = createQuestLog()
//
//   quests.add({
//     id:    'first-blood',
//     title: 'First Blood',
//     tasks: [
//       { id: 'kill',  label: 'Defeat an enemy',   required: 1 },
//       { id: 'loot',  label: 'Pick up 3 items',   required: 3 },
//     ],
//     onComplete: () => player.xp += 100,
//   })
//
//   quests.advance('first-blood', 'kill')          // marks one enemy killed
//   quests.advance('first-blood', 'loot', 2)       // picks up 2 items at once
//   quests.on('questComplete', q => toast(`✓ ${q.def.title}`))

export interface QuestTaskDef {
  id:        string
  label:     string    // display text e.g. "Defeat 5 goblins"
  required?: number    // default 1
}

export interface QuestDef {
  id:           string
  title:        string
  description?: string
  tasks:        QuestTaskDef[]
  onComplete?:  () => void
  /** Quest IDs that must be complete before this quest can be started. */
  requires?:    string[]
}

export interface QuestTask {
  id:       string
  label:    string
  required: number
  current:  number
  readonly done: boolean
}

export interface Quest {
  def:   QuestDef
  tasks: QuestTask[]
  readonly complete: boolean
  readonly progress: number   // 0–1, fraction of tasks done
}

export type QuestEvent = 'advance' | 'taskComplete' | 'questComplete'

export interface QuestLog {
  add(def: QuestDef): Quest
  remove(id: string): void
  get(id: string): Quest | undefined
  all(): Quest[]
  active(): Quest[]      // not yet complete
  completed(): Quest[]

  /**
   * Increment a task's counter by `amount` (default 1).
   * Fires 'advance', 'taskComplete' (if task hits required), and 'questComplete'
   * (if that was the last task) as appropriate.
   */
  advance(questId: string, taskId: string, amount?: number): void

  /** Force-complete a specific task, or the entire quest if taskId is omitted. */
  complete(questId: string, taskId?: string): void

  /**
   * True if all quests listed in `def.requires` are already complete.
   * Always true when the quest has no prerequisites.
   */
  canStart(questId: string): boolean

  /**
   * Quests that are in the log, not yet complete, and whose prerequisites are all met.
   * Useful for showing the player which quests they can currently pursue.
   */
  available(): Quest[]

  on(event: QuestEvent, fn: (quest: Quest, taskId?: string) => void): () => void
}

// ── Implementation ─────────────────────────────────────────────────────────

export function createQuestLog(): QuestLog {
  const quests   = new Map<string, Quest>()
  const handlers = new Map<QuestEvent, Set<(q: Quest, t?: string) => void>>()

  function fire(event: QuestEvent, quest: Quest, taskId?: string) {
    handlers.get(event)?.forEach(fn => { try { fn(quest, taskId) } catch(e) { console.error('[Quest]', e) } })
  }

  function makeTask(def: QuestTaskDef): QuestTask {
    return {
      id: def.id, label: def.label,
      required: def.required ?? 1, current: 0,
      get done() { return this.current >= this.required },
    }
  }

  const log: QuestLog = {
    add(def) {
      const quest: Quest = {
        def,
        tasks: def.tasks.map(makeTask),
        get complete() { return this.tasks.every(t => t.done) },
        get progress() { return this.tasks.filter(t => t.done).length / Math.max(1, this.tasks.length) },
      }
      quests.set(def.id, quest)
      return quest
    },

    remove(id) { quests.delete(id) },
    get(id)    { return quests.get(id) },
    all()      { return [...quests.values()] },
    active()   { return [...quests.values()].filter(q => !q.complete) },
    completed(){ return [...quests.values()].filter(q =>  q.complete) },

    advance(questId, taskId, amount = 1) {
      const quest = quests.get(questId); if (!quest || quest.complete) return
      const task  = quest.tasks.find(t => t.id === taskId); if (!task || task.done) return

      task.current = Math.min(task.required, task.current + amount)
      fire('advance', quest, taskId)

      if (task.done) {
        fire('taskComplete', quest, taskId)
        if (quest.complete) {
          fire('questComplete', quest)
          quest.def.onComplete?.()
        }
      }
    },

    complete(questId, taskId) {
      const quest = quests.get(questId); if (!quest) return
      if (taskId) {
        const task = quest.tasks.find(t => t.id === taskId); if (!task || task.done) return
        task.current = task.required
        fire('taskComplete', quest, taskId)
        if (quest.complete) { fire('questComplete', quest); quest.def.onComplete?.() }
      } else {
        for (const task of quest.tasks) task.current = task.required
        fire('questComplete', quest)
        quest.def.onComplete?.()
      }
    },

    canStart(questId) {
      const q = quests.get(questId)
      if (!q) return false
      return (q.def.requires ?? []).every(rId => quests.get(rId)?.complete ?? false)
    },

    available() {
      return [...quests.values()].filter(q =>
        !q.complete && (q.def.requires ?? []).every(rId => quests.get(rId)?.complete ?? false)
      )
    },

    on(event, fn) {
      if (!handlers.has(event)) handlers.set(event, new Set())
      handlers.get(event)!.add(fn)
      return () => handlers.get(event)?.delete(fn)
    },
  }

  return log
}
