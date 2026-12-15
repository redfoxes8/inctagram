import type { SchemaProfileSearchItemDto } from "@/shared/api/schema"

export type RecentSearchUser = SchemaProfileSearchItemDto
export const RECENT_SEARCH_LIMIT = 10
export const EMPTY_RECENT_SEARCHES: readonly RecentSearchUser[] = []
export const recentSearchKey = (accountId: string) => `inctagram:recent-searches:v1:${encodeURIComponent(accountId)}`

export function parseRecentSearches(raw: string | null): readonly RecentSearchUser[] {
  try {
    const data: unknown = JSON.parse(raw ?? "null")
    if (!Array.isArray(data)) return EMPTY_RECENT_SEARCHES
    const users: RecentSearchUser[] = []
    const seen = new Set<string>()
    for (const item of data) {
      if (
        !item ||
        typeof item !== "object" ||
        typeof item.userId !== "string" ||
        !item.userId.trim() ||
        typeof item.username !== "string" ||
        !item.username.trim() ||
        !(item.avatarUrl === null || typeof item.avatarUrl === "string") ||
        seen.has(item.userId)
      )
        continue
      users.push({ userId: item.userId, username: item.username, avatarUrl: item.avatarUrl })
      seen.add(item.userId)
      if (users.length === RECENT_SEARCH_LIMIT) break
    }
    return users.length ? users : EMPTY_RECENT_SEARCHES
  } catch {
    return EMPTY_RECENT_SEARCHES
  }
}

type HistoryStorage = Pick<Storage, "getItem" | "setItem">
type Snapshot = { raw: string | null; users: readonly RecentSearchUser[]; memoryOnly?: boolean }

// Storage is resolved lazily: importing this module never touches browser globals.
export function createRecentSearchStore(getStorage: () => HistoryStorage) {
  const snapshots = new Map<string, Snapshot>()
  const listeners = new Map<string, Set<() => void>>()
  const notify = (accountId: string) => listeners.get(accountId)?.forEach((listener) => listener())
  const getSnapshot = (accountId?: string | null): readonly RecentSearchUser[] => {
    if (!accountId) return EMPTY_RECENT_SEARCHES
    const cached = snapshots.get(accountId)
    if (cached?.memoryOnly) return cached.users
    try {
      const raw = getStorage().getItem(recentSearchKey(accountId))
      if (cached && raw === cached.raw) return cached.users
      const users = parseRecentSearches(raw)
      snapshots.set(accountId, { raw, users })
      return users
    } catch {
      return cached?.users ?? EMPTY_RECENT_SEARCHES
    }
  }
  return {
    getSnapshot,
    remember(accountId: string, user: RecentSearchUser) {
      const users = [
        { userId: user.userId, username: user.username, avatarUrl: user.avatarUrl },
        ...getSnapshot(accountId).filter((previous) => previous.userId !== user.userId),
      ].slice(0, RECENT_SEARCH_LIMIT)
      const snapshot: Snapshot = { raw: JSON.stringify(users), users }
      snapshots.set(accountId, snapshot)
      try {
        getStorage().setItem(recentSearchKey(accountId), snapshot.raw!)
      } catch {
        // Disabled/quota-exhausted storage must not interrupt profile navigation.
        snapshot.memoryOnly = true
      }
      notify(accountId)
    },
    invalidate(accountId: string) {
      snapshots.delete(accountId)
      notify(accountId)
    },
    subscribe(accountId: string, listener: () => void) {
      const group = listeners.get(accountId) ?? new Set()
      group.add(listener)
      listeners.set(accountId, group)
      return () => {
        group.delete(listener)
        if (!group.size) listeners.delete(accountId)
      }
    },
  }
}
