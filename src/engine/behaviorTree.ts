// Behavior tree system — composable AI decision-making for NPCs, enemies, and
// unit AI in strategy/tactics/action games. Stateful: Running nodes are resumed
// on the next tick rather than restarted from scratch.
//
//   // 1. Describe the AI as a tree of nodes
//   type GuardCtx = { canSeePlayer: boolean; distToPlayer: number;
//                     attack(): void; patrol(dt: number): BtStatus }
//
//   const guardTree = createBehaviorTree<GuardCtx>(
//     selector(
//       // Engage when player is visible
//       sequence(
//         condition(ctx => ctx.canSeePlayer),
//         selector(
//           sequence(
//             condition(ctx => ctx.distToPlayer < 2),
//             action(ctx => { ctx.attack(); return 'success' }),
//           ),
//           action((ctx, dt) => ctx.patrol(dt)),
//         ),
//       ),
//       // Idle patrol otherwise
//       action((ctx, dt) => ctx.patrol(dt)),
//     )
//   )
//
//   // 2. Tick each frame
//   loop.onFrame((_, dt) => {
//     if (!menus.active) guardTree.tick(guardCtx, dt)
//   })
//
// Leaf nodes:    action(fn), condition(fn), wait(seconds)
// Composites:    sequence(...), selector(...), parallel([], opts?)
// Decorators:    invert, repeat(n?), repeatUntilFail, cooldown(s), timeout(s),
//                alwaysSucceed, log(label)
//
// Implement a custom node: { tick(ctx, dt): BtStatus, reset(): void }

// ── Types ──────────────────────────────────────────────────────────────────

export type BtStatus = 'success' | 'failure' | 'running'

export interface BtNode<T = any> {
  tick(ctx: T, dt: number): BtStatus
  reset(): void
}

export interface BehaviorTree<T = any> {
  tick(ctx: T, dt: number): BtStatus
  reset(): void
  readonly root: BtNode<T>
}

// ── Leaf nodes ─────────────────────────────────────────────────────────────

/** Wraps an arbitrary function. Return 'running' to keep control each frame. */
export function action<T = any>(fn: (ctx: T, dt: number) => BtStatus): BtNode<T> {
  return { tick: fn, reset() {} }
}

/**
 * Tests a predicate synchronously.
 * Returns 'success' if true, 'failure' if false — never 'running'.
 */
export function condition<T = any>(fn: (ctx: T) => boolean): BtNode<T> {
  return { tick(ctx) { return fn(ctx) ? 'success' : 'failure' }, reset() {} }
}

/**
 * Returns 'running' for `seconds` then 'success'.
 * Useful for adding pauses inside sequences.
 */
export function wait(seconds: number): BtNode<any> {
  let elapsed = 0
  return {
    tick(_, dt) {
      elapsed += dt
      if (elapsed >= seconds) { elapsed = 0; return 'success' }
      return 'running'
    },
    reset() { elapsed = 0 },
  }
}

// ── Composite nodes ────────────────────────────────────────────────────────

/**
 * Runs children left-to-right. Succeeds when ALL succeed.
 * Fails immediately if any child fails, interrupting the rest.
 * Stateful: resumes from the currently Running child on the next tick.
 */
export function sequence<T = any>(...children: BtNode<T>[]): BtNode<T> {
  let idx = 0
  function _reset() { for (const c of children) c.reset(); idx = 0 }
  return {
    tick(ctx, dt) {
      while (idx < children.length) {
        const s = children[idx].tick(ctx, dt)
        if (s === 'running') return 'running'
        if (s === 'failure') { _reset(); return 'failure' }
        idx++
      }
      _reset(); return 'success'
    },
    reset: _reset,
  }
}

/**
 * Runs children left-to-right. Succeeds immediately when ANY child succeeds.
 * Fails only when all children have failed.
 * Stateful: resumes from the currently Running child on the next tick.
 */
export function selector<T = any>(...children: BtNode<T>[]): BtNode<T> {
  let idx = 0
  function _reset() { for (const c of children) c.reset(); idx = 0 }
  return {
    tick(ctx, dt) {
      while (idx < children.length) {
        const s = children[idx].tick(ctx, dt)
        if (s === 'running') return 'running'
        if (s === 'success') { _reset(); return 'success' }
        idx++
      }
      _reset(); return 'failure'
    },
    reset: _reset,
  }
}

/**
 * Runs ALL children every tick simultaneously.
 * Succeeds when `succeed` children have succeeded (default: all).
 * Fails when `fail` children have failed (default: any one).
 */
export function parallel<T = any>(
  children: BtNode<T>[],
  opts: { succeed?: number; fail?: number } = {},
): BtNode<T> {
  const needSucceed = opts.succeed ?? children.length
  const needFail    = opts.fail    ?? 1
  function _reset() { for (const c of children) c.reset() }
  return {
    tick(ctx, dt) {
      let successes = 0, failures = 0
      for (const c of children) {
        const s = c.tick(ctx, dt)
        if (s === 'success') successes++
        else if (s === 'failure') failures++
      }
      if (successes >= needSucceed) { _reset(); return 'success' }
      if (failures  >= needFail)   { _reset(); return 'failure' }
      return 'running'
    },
    reset: _reset,
  }
}

// ── Decorator nodes ────────────────────────────────────────────────────────

/** Flips 'success' ↔ 'failure'. 'running' passes through unchanged. */
export function invert<T = any>(child: BtNode<T>): BtNode<T> {
  return {
    tick(ctx, dt) {
      const s = child.tick(ctx, dt)
      return s === 'success' ? 'failure' : s === 'failure' ? 'success' : 'running'
    },
    reset() { child.reset() },
  }
}

/**
 * Repeats the child node `times` times, then returns 'success'.
 * `times = 0` (default) repeats forever (always returns 'running').
 * Returns 'failure' immediately if the child fails.
 */
export function repeat<T = any>(child: BtNode<T>, times = 0): BtNode<T> {
  let count = 0
  return {
    tick(ctx, dt) {
      const s = child.tick(ctx, dt)
      if (s === 'running') return 'running'
      child.reset()
      if (s === 'failure') { count = 0; return 'failure' }
      count++
      if (times > 0 && count >= times) { count = 0; return 'success' }
      return 'running'   // finite: not done yet   infinite: keep going
    },
    reset() { child.reset(); count = 0 },
  }
}

/**
 * Repeats the child until it fails, then returns 'success'.
 * Useful for "keep trying until something stops you".
 */
export function repeatUntilFail<T = any>(child: BtNode<T>): BtNode<T> {
  return {
    tick(ctx, dt) {
      const s = child.tick(ctx, dt)
      if (s === 'running') return 'running'
      child.reset()
      return s === 'failure' ? 'success' : 'running'
    },
    reset() { child.reset() },
  }
}

/**
 * Runs the child, then blocks for `seconds` before running it again.
 * Returns 'failure' during the cooldown window.
 * The cooldown timer is NOT reset when the tree is interrupted — it persists,
 * which is the point (rate-limit an action globally, not per-tree-run).
 */
export function cooldown<T = any>(child: BtNode<T>, seconds: number): BtNode<T> {
  let remaining = 0
  return {
    tick(ctx, dt) {
      if (remaining > 0) { remaining = Math.max(0, remaining - dt); return 'failure' }
      const s = child.tick(ctx, dt)
      if (s !== 'running') { remaining = seconds; child.reset() }
      return s
    },
    reset() { child.reset() },   // intentionally does NOT reset `remaining`
  }
}

/**
 * Wraps a child with a wall-clock deadline.
 * If the child is still Running after `seconds`, it is interrupted and
 * 'failure' is returned. The elapsed timer resets on interruption.
 */
export function timeout<T = any>(child: BtNode<T>, seconds: number): BtNode<T> {
  let elapsed = 0
  return {
    tick(ctx, dt) {
      elapsed += dt
      if (elapsed >= seconds) { elapsed = 0; child.reset(); return 'failure' }
      const s = child.tick(ctx, dt)
      if (s !== 'running') elapsed = 0
      return s
    },
    reset() { child.reset(); elapsed = 0 },
  }
}

/** Makes the child's 'failure' into 'success'. 'running' passes through. */
export function alwaysSucceed<T = any>(child: BtNode<T>): BtNode<T> {
  return {
    tick(ctx, dt) {
      const s = child.tick(ctx, dt)
      return s === 'running' ? 'running' : 'success'
    },
    reset() { child.reset() },
  }
}

/**
 * Logs a message whenever this node's status changes.
 * Use during development to trace which branches are firing.
 */
export function log<T = any>(label: string, child: BtNode<T>): BtNode<T> {
  let last: BtStatus | null = null
  return {
    tick(ctx, dt) {
      const s = child.tick(ctx, dt)
      if (s !== last) { console.log(`[BT] ${label}: ${last ?? '—'} → ${s}`); last = s }
      return s
    },
    reset() { child.reset(); last = null },
  }
}

// ── Tree runner ────────────────────────────────────────────────────────────

/**
 * Wraps a root node with a named entry point.
 * Call `tree.tick(ctx, dt)` each frame from the game loop.
 * Call `tree.reset()` on scene transitions or when the AI is disabled.
 */
export function createBehaviorTree<T = any>(root: BtNode<T>): BehaviorTree<T> {
  return {
    tick(ctx, dt) { return root.tick(ctx, dt) },
    reset() { root.reset() },
    root,
  }
}
