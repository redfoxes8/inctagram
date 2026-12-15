"use client"

import { useCallback, useSyncExternalStore } from "react"
import {
  createRecentSearchStore,
  EMPTY_RECENT_SEARCHES,
  recentSearchKey,
  type RecentSearchUser,
} from "./recent-searches"

const store = createRecentSearchStore(() => window.localStorage)
const getServerSnapshot = () => EMPTY_RECENT_SEARCHES

export function useRecentSearches(accountId?: string | null) {
  const subscribe = useCallback(
    (listener: () => void) => {
      if (!accountId) return () => {}
      const unsubscribe = store.subscribe(accountId, listener)
      const onStorage = (event: StorageEvent) => {
        if (event.key === null || event.key === recentSearchKey(accountId)) store.invalidate(accountId)
      }
      window.addEventListener("storage", onStorage)
      return () => {
        unsubscribe()
        window.removeEventListener("storage", onStorage)
      }
    },
    [accountId],
  )
  const getSnapshot = useCallback(() => store.getSnapshot(accountId), [accountId])
  const users = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
  const remember = useCallback(
    (user: RecentSearchUser) => {
      if (accountId) store.remember(accountId, user)
    },
    [accountId],
  )
  return { users, remember }
}
