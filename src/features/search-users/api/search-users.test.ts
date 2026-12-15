import { afterEach, describe, expect, it, vi, type Mock } from "vitest"
import { InfiniteQueryObserver, QueryClient } from "@tanstack/react-query"
import { searchUsersOptions } from "./search-users"
import { nextCursor, uniqueBy } from "@/shared/lib/pagination/cursor"

vi.mock("@/shared/api/client", () => ({ client: { GET: vi.fn() } }))
import { client } from "@/shared/api/client"
const get = client.GET as unknown as Mock<
  (path: string, options?: { signal?: AbortSignal; params?: { query?: unknown } }) => Promise<unknown>
>
afterEach(() => vi.resetAllMocks())
const result = (items: { userId: string; username: string; avatarUrl: null }[], cursor: string | null = null) => ({
  data: { items, nextCursor: cursor },
  response: new Response(),
})
const user = (id: string) => ({ userId: id, username: id, avatarUrl: null })

describe("user search", () => {
  it("trims input and disables empty searches", () => {
    expect(searchUsersOptions("   ").enabled).toBe(false)
    expect(searchUsersOptions("  alice  ").queryKey).toEqual(["user-search", "alice"])
  })
  it("isolates late old responses and aborts their request when the query changes", async () => {
    const cache = new QueryClient()
    let finish!: (value: unknown) => void
    let oldSignal: AbortSignal | undefined
    get.mockImplementationOnce((_path, options) => {
      oldSignal = options?.signal as AbortSignal
      return new Promise((resolve) => {
        finish = resolve
      })
    })
    get.mockResolvedValueOnce(result([user("bob")]))
    const observer = new InfiniteQueryObserver(cache, searchUsersOptions("alice"))
    const stop = observer.subscribe(() => {})
    observer.setOptions(searchUsersOptions("bob"))
    await vi.waitFor(() => expect(observer.getCurrentResult().data?.pages[0]?.items[0]?.userId).toBe("bob"))
    expect(oldSignal?.aborted).toBe(true)
    finish(result([user("alice")]))
    await Promise.resolve()
    expect(observer.getCurrentResult().data?.pages[0]?.items[0]?.userId).toBe("bob")
    stop()
    cache.clear()
  })
  it("dedupes concurrent pagination and retains the cursor for a failed-page retry", async () => {
    const cache = new QueryClient()
    get.mockResolvedValueOnce(result([user("a")], "cursor-1") as never)
    const options = searchUsersOptions("  a  ")
    const observer = new InfiniteQueryObserver(cache, options)
    const stop = observer.subscribe(() => {})
    await vi.waitFor(() => expect(observer.getCurrentResult().isSuccess).toBe(true))
    get.mockRejectedValueOnce(new Error("offline"))
    await Promise.all([
      observer.fetchNextPage({ cancelRefetch: false }),
      observer.fetchNextPage({ cancelRefetch: false }),
    ])
    expect(get).toHaveBeenCalledTimes(2)
    expect(observer.getCurrentResult().data?.pages).toHaveLength(1)
    get.mockResolvedValueOnce(result([user("a"), user("ab")]))
    await observer.fetchNextPage({ cancelRefetch: false })
    expect(get.mock.calls.at(-1)?.[1]?.params?.query).toEqual({ username: "a", pageSize: 20, cursor: "cursor-1" })
    expect(observer.getCurrentResult().hasNextPage).toBe(false)
    await observer.fetchNextPage()
    expect(get).toHaveBeenCalledTimes(3)
    expect(
      uniqueBy(
        observer.getCurrentResult().data!.pages.flatMap((p) => p.items),
        (u) => u.userId,
      ).map((u) => u.userId),
    ).toEqual(["a", "ab"])
    stop()
    cache.clear()
  })
  it("stops repeated cursors and accepts an empty final page", () => {
    expect(nextCursor("a", [undefined, "a"])).toBeUndefined()
    expect(nextCursor(null, [undefined])).toBeUndefined()
    expect(nextCursor("b", [undefined, "a"])).toBe("b")
  })
})
