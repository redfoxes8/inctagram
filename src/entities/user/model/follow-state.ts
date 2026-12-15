import type { QueryClient } from "@tanstack/react-query"
import { ME_QUERY_KEY } from "@/shared/config/auth.config"

function createFollowStateStore() {
  const values = new Map<string, boolean>()
  const listeners = new Map<string, Set<() => void>>()
  const key = (viewerId: string, authorId: string) => JSON.stringify([viewerId, authorId])
  return {
    get(viewerId: string, authorId: string) {
      return values.get(key(viewerId, authorId))
    },
    confirm(viewerId: string, authorId: string, following: boolean) {
      const id = key(viewerId, authorId)
      if (values.get(id) === following) return
      values.set(id, following)
      listeners.get(id)?.forEach((listener) => listener())
    },
    subscribe(viewerId: string, authorId: string, listener: () => void) {
      const id = key(viewerId, authorId)
      const group = listeners.get(id) ?? new Set()
      group.add(listener)
      listeners.set(id, group)
      return () => {
        group.delete(listener)
        if (!group.size) listeners.delete(id)
      }
    },
    clear() {
      if (!values.size) return
      values.clear()
      listeners.forEach((group) => group.forEach((listener) => listener()))
    },
  }
}

type FollowStateStore = ReturnType<typeof createFollowStateStore>
const stores = new WeakMap<QueryClient, FollowStateStore>()

// Confirmed UI state, not a fetchable query. Each provider/session owns its store.
export function getFollowStateStore(cache: QueryClient): FollowStateStore {
  let store = stores.get(cache)
  if (!store) {
    store = createFollowStateStore()
    stores.set(cache, store)
    const current = store
    cache.getQueryCache().subscribe((event) => {
      const queryKey = event.query.queryKey
      const isMe = queryKey.length === ME_QUERY_KEY.length && queryKey[0] === ME_QUERY_KEY[0]
      if (isMe && (event.type === "removed" || (event.type === "updated" && event.query.state.data === null)))
        current.clear()
    })
  }
  return store
}
