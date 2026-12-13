type PopHandler = (event: PopStateEvent) => void
type GuardWindow = Window & { __movieAccountHistoryGuards?: Set<PopHandler> }

// App imports this module before BrowserRouter mounts. At a Window event target,
// capture does not move a later listener ahead of an earlier registered listener.
// Keep the registry on Window so Vite updates do not change that ordering.
function registry(): Set<PopHandler> {
  const target = window as GuardWindow
  if (!target.__movieAccountHistoryGuards) {
    const handlers = new Set<PopHandler>()
    target.__movieAccountHistoryGuards = handlers
    target.addEventListener('popstate', event => {
      for (const handler of [...handlers]) { handler(event); if (event.cancelBubble) break }
    })
  }
  return target.__movieAccountHistoryGuards
}
if (typeof window !== 'undefined') registry()
export function subscribeAccountHistory(handler: PopHandler) {
  const handlers = registry(); handlers.add(handler)
  return () => { handlers.delete(handler) }
}
