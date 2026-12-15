import { QueryClient } from "@tanstack/react-query"
import { describe, expect, it, vi } from "vitest"
import { getFollowStateStore } from "@/entities/user/model/follow-state"
import { ME_QUERY_KEY } from "@/shared/config/auth.config"

describe("confirmed follow state", () => {
  it("notifies all cards of an author while isolating other authors and viewers", () => {
    const cache = new QueryClient()
    const store = getFollowStateStore(cache)
    const first = vi.fn(),
      second = vi.fn(),
      otherAuthor = vi.fn(),
      otherViewer = vi.fn()
    const unsubscribe = store.subscribe("viewer", "author", first)
    store.subscribe("viewer", "author", second)
    store.subscribe("viewer", "another", otherAuthor)
    store.subscribe("another-viewer", "author", otherViewer)
    store.confirm("viewer", "author", false)
    expect(store.get("viewer", "author")).toBe(false)
    expect(first).toHaveBeenCalledOnce()
    expect(second).toHaveBeenCalledOnce()
    expect(otherAuthor).not.toHaveBeenCalled()
    expect(otherViewer).not.toHaveBeenCalled()
    store.confirm("viewer", "author", false)
    expect(first).toHaveBeenCalledOnce()
    unsubscribe()
    store.confirm("viewer", "author", true)
    expect(first).toHaveBeenCalledOnce()
    expect(second).toHaveBeenCalledTimes(2)
    cache.clear()
  })

  it("does not create a query or get invalidated/refetched as server data", async () => {
    const cache = new QueryClient()
    const store = getFollowStateStore(cache)
    store.confirm("viewer", "author", false)
    await cache.invalidateQueries({ refetchType: "all" })
    expect(cache.getQueryCache().getAll()).toHaveLength(0)
    expect(store.get("viewer", "author")).toBe(false)
    expect(getFollowStateStore(new QueryClient()).get("viewer", "author")).toBeUndefined()
    cache.clear()
  })

  it.each(["logout", "new-login"])("resets old confirmations on %s", (action) => {
    const cache = new QueryClient()
    cache.setQueryData(ME_QUERY_KEY, { userId: "viewer" })
    const store = getFollowStateStore(cache)
    store.confirm("viewer", "author", false)
    const listener = vi.fn()
    store.subscribe("viewer", "author", listener)
    if (action === "logout") cache.clear()
    else cache.setQueryData(ME_QUERY_KEY, null)
    expect(store.get("viewer", "author")).toBeUndefined()
    expect(listener).toHaveBeenCalledOnce()
    cache.clear()
  })
})
