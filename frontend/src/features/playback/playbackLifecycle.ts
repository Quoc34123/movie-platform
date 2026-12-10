import { identity } from '../../services/identity'

// Keep lifecycle writes ordered across route/profile unmounts too. A failed close
// must be acknowledged on retry before a subsequent start may reuse its UUID.
let writes: Promise<unknown> = Promise.resolve()
const unclosed = new Set<string>()

export async function closePlayback(id: string) {
  unclosed.add(id)
  await identity.closePlayback(id)
  unclosed.delete(id)
}

export function playbackWrite<T>(operation: () => Promise<T>): Promise<T> {
  const next = writes.then(async () => {
    for (const id of unclosed) await closePlayback(id)
    return operation()
  })
  writes = next.catch(() => {})
  return next
}
