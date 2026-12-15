import { describe, expect, it, vi } from "vitest"
import { createRecentSearchStore, EMPTY_RECENT_SEARCHES, parseRecentSearches, recentSearchKey } from "./recent-searches"

const user = (id: string) => ({ userId: id, username: `user_${id}`, avatarUrl: null })
const storage = () => {
  const data = new Map<string, string>()
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value)
    },
  }
}

describe("recently opened search profiles", () => {
  it("keeps the last ten distinct profiles, moving a repeated visit to the front with fresh data", () => {
    const disk = storage()
    const store = createRecentSearchStore(() => disk)
    for (let i = 0; i < 12; i++) store.remember("actor", user(String(i)))
    expect(store.getSnapshot("actor").map((u) => u.userId)).toEqual([
      "11",
      "10",
      "9",
      "8",
      "7",
      "6",
      "5",
      "4",
      "3",
      "2",
    ])
    store.remember("actor", { ...user("6"), username: "renamed" })
    expect(store.getSnapshot("actor")).toHaveLength(10)
    expect(store.getSnapshot("actor")[0]).toEqual({ ...user("6"), username: "renamed" })
    expect(store.getSnapshot("actor").filter((u) => u.userId === "6")).toHaveLength(1)
  })

  it("persists across store recreation while keeping accounts and unauthenticated snapshots isolated", () => {
    const disk = storage()
    const store = createRecentSearchStore(() => disk)
    store.remember("alice", user("a"))
    store.remember("bob", user("b"))
    const reloaded = createRecentSearchStore(() => disk)
    expect(reloaded.getSnapshot("alice")).toEqual([user("a")])
    expect(reloaded.getSnapshot("bob")).toEqual([user("b")])
    expect(reloaded.getSnapshot(null)).toBe(EMPTY_RECENT_SEARCHES)
    expect(reloaded.getSnapshot("new-account")).toBe(EMPTY_RECENT_SEARCHES)
  })

  it("validates stored data, deduplicates it and tolerates missing or corrupt JSON", () => {
    for (const raw of [null, "{broken}", "null", "{}", '[null,0,{}, {"userId":"a"}]'])
      expect(parseRecentSearches(raw)).toBe(EMPTY_RECENT_SEARCHES)
    expect(
      parseRecentSearches(JSON.stringify([user("a"), user("a"), { ...user("bad"), avatarUrl: 42 }, user("b")])),
    ).toEqual([user("a"), user("b")])
  })

  it("returns a stable snapshot until another tab changes that account's data", () => {
    const disk = storage()
    const store = createRecentSearchStore(() => disk)
    store.remember("actor", user("a"))
    const snapshot = store.getSnapshot("actor")
    expect(store.getSnapshot("actor")).toBe(snapshot)
    disk.setItem(recentSearchKey("actor"), JSON.stringify([user("b")]))
    store.invalidate("actor")
    expect(store.getSnapshot("actor")).toEqual([user("b")])
    expect(store.getSnapshot("actor")).not.toBe(snapshot)
  })

  it("notifies only the matching account and stops notifying after unsubscribe", () => {
    const disk = storage()
    const store = createRecentSearchStore(() => disk)
    const alice = vi.fn(),
      bob = vi.fn()
    const unsubscribe = store.subscribe("alice", alice)
    store.subscribe("bob", bob)
    store.remember("alice", user("a"))
    expect(alice).toHaveBeenCalledOnce()
    expect(bob).not.toHaveBeenCalled()
    unsubscribe()
    store.remember("alice", user("b"))
    expect(alice).toHaveBeenCalledOnce()
  })

  it("does not interrupt navigation when localStorage is blocked or full", () => {
    const store = createRecentSearchStore(() => {
      throw new Error("Storage unavailable")
    })
    expect(store.getSnapshot("actor")).toBe(EMPTY_RECENT_SEARCHES)
    expect(() => store.remember("actor", user("a"))).not.toThrow()
    expect(store.getSnapshot("actor")).toEqual([user("a")])
    store.remember("actor", user("b"))
    expect(store.getSnapshot("actor")).toEqual([user("b"), user("a")])
  })
})
