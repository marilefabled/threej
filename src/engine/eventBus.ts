// Loose-coupled event bus for inter-system communication.
// Emit events from anywhere; subscribe without knowing the source.

type Listener<T = any> = (payload: T) => void

export function createEventBus() {
  const listeners = new Map<string, Set<Listener>>()

  function on<T = any>(event: string, fn: Listener<T>) {
    if (!listeners.has(event)) listeners.set(event, new Set())
    listeners.get(event)!.add(fn)
    return () => listeners.get(event)?.delete(fn)  // unsubscribe
  }

  function once<T = any>(event: string, fn: Listener<T>) {
    const unsub = on(event, (payload: T) => {
      fn(payload)
      unsub()
    })
    return unsub
  }

  function emit<T = any>(event: string, payload?: T) {
    listeners.get(event)?.forEach(fn => {
      try { fn(payload) } catch (err) { console.error(`[eventBus] ${event}:`, err) }
    })
  }

  function off(event: string, fn?: Listener) {
    if (!fn) listeners.delete(event)
    else listeners.get(event)?.delete(fn)
  }

  return { on, once, emit, off }
}

export type EventBus = ReturnType<typeof createEventBus>
