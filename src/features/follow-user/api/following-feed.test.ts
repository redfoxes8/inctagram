import { afterEach, describe, expect, it, vi, type Mock } from "vitest"
import { InfiniteQueryObserver, QueryClient } from "@tanstack/react-query"
import { followingFeedOptions } from "@/entities/post/api/use-following-feed"
import { getFollowingFeedKey } from "@/entities/post/model/following-feed"
import { getFollowStateStore } from "@/entities/user/model/follow-state"
import { applyFollowResult } from "@/features/follow-user/api/follow-user"
import { uniqueBy } from "@/shared/lib/pagination/cursor"
import type { SchemaFollowingFeedPostDto } from "@/shared/api/schema"

vi.mock("@/shared/api/client", () => ({ client: { GET: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() } }))
import { client } from "@/shared/api/client"
const get = client.GET as unknown as Mock<
  (
    path: string,
    options: { signal?: AbortSignal; params: { query: { pageSize: number; cursor?: string } } },
  ) => Promise<unknown>
>
const post = (id: string, ownerId = "author"): SchemaFollowingFeedPostDto => ({
  id,
  ownerId,
  description: id,
  images: [],
  createdAt: "2026-12-01T10:00:00Z",
  updatedAt: "2026-12-01T10:00:00Z",
  author: { userId: ownerId, username: ownerId, avatarUrl: null },
  likesCount: 0,
  commentsCount: 0,
  isLiked: false,
  isFollowing: true,
})
const page = (posts: SchemaFollowingFeedPostDto[], nextCursor: string | null = null, hasMore = false) => ({
  data: { posts, nextCursor, hasMore },
  response: new Response(),
})
afterEach(() => vi.resetAllMocks())

describe("following feed and retained view", () => {
  it.each(["empty", "populated"])("refreshes a cached %s feed on returning after profile Follow", async (state) => {
    const cache = new QueryClient()
    const options = followingFeedOptions("viewer", 2)
    get.mockResolvedValueOnce(page(state === "empty" ? [] : [post("old", "old-author")]))
    const previous = new InfiniteQueryObserver(cache, options)
    const stop = previous.subscribe(() => {})
    await vi.waitFor(() => expect(previous.getCurrentResult().isSuccess).toBe(true))
    stop()
    previous.destroy()
    const otherViewer = page([post("private")]).data
    cache.setQueryData(getFollowingFeedKey("other-viewer", 2), { pages: [otherViewer], pageParams: [undefined] })
    await applyFollowResult(cache, {
      isFollowing: true,
      actor: { userId: "viewer", followersCount: 0, followingCount: 2 },
      target: { userId: "author", followersCount: 1, followingCount: 0 },
    })
    expect(cache.getQueryData(options.queryKey)).toBeUndefined()
    expect(get).toHaveBeenCalledTimes(1)
    expect(cache.getQueryData(getFollowingFeedKey("other-viewer", 2))).toEqual({
      pages: [otherViewer],
      pageParams: [undefined],
    })
    get.mockResolvedValueOnce(page([post("new"), ...(state === "empty" ? [] : [post("old", "old-author")])]))
    const returned = new InfiniteQueryObserver(cache, options)
    const stopReturned = returned.subscribe(() => {})
    await vi.waitFor(() => expect(returned.getCurrentResult().isSuccess).toBe(true))
    expect(returned.getCurrentResult().data!.pages.flatMap((p) => p.posts.map((p) => p.id))).toEqual(
      state === "empty" ? ["new"] : ["new", "old"],
    )
    expect(get).toHaveBeenCalledTimes(2)
    expect(get.mock.calls[1]![1].params.query).toEqual({ pageSize: 2, cursor: undefined })
    stopReturned()
    cache.clear()
  })

  it("uses the following-only endpoint, fetches each cursor once, deduplicates overlaps and stops at the end", async () => {
    const cache = new QueryClient()
    get.mockResolvedValueOnce(page([post("3"), post("2")], "next", true))
    const observer = new InfiniteQueryObserver(cache, followingFeedOptions("viewer", 2))
    const stop = observer.subscribe(() => {})
    await vi.waitFor(() => expect(observer.getCurrentResult().isSuccess).toBe(true))
    get.mockResolvedValueOnce(page([post("2"), post("1")]))
    await Promise.all([
      observer.fetchNextPage({ cancelRefetch: false }),
      observer.fetchNextPage({ cancelRefetch: false }),
    ])
    expect(get).toHaveBeenCalledTimes(2)
    expect(get.mock.calls.map((c) => c[0])).toEqual(["/api/v1/posts/following-feed", "/api/v1/posts/following-feed"])
    expect(get.mock.calls[1]![1].params.query).toEqual({ pageSize: 2, cursor: "next" })
    expect(
      uniqueBy(
        observer.getCurrentResult().data!.pages.flatMap((p) => p.posts),
        (p) => p.id,
      ).map((p) => p.id),
    ).toEqual(["3", "2", "1"])
    expect(observer.getCurrentResult().hasNextPage).toBe(false)
    await observer.fetchNextPage()
    expect(get).toHaveBeenCalledTimes(2)
    stop()
    cache.clear()
  })

  it("keeps all displayed author posts after Unfollow/Follow and never refetches the active view on invalidation", async () => {
    const cache = new QueryClient()
    get.mockResolvedValueOnce(page([post("a"), post("b")]))
    const observer = new InfiniteQueryObserver(cache, followingFeedOptions("viewer", 2))
    const stop = observer.subscribe(() => {})
    await vi.waitFor(() => expect(observer.getCurrentResult().isSuccess).toBe(true))
    for (const following of [false, true]) {
      await applyFollowResult(
        cache,
        {
          isFollowing: following,
          actor: { userId: "viewer", followersCount: 0, followingCount: Number(following) },
          target: { userId: "author", followersCount: Number(following), followingCount: 0 },
        },
        "feed",
      )
      const posts = cache.getQueryData<NonNullable<ReturnType<typeof observer.getCurrentResult>["data"]>>(
        getFollowingFeedKey("viewer", 2),
      )!.pages[0]!.posts
      expect(posts.map((p) => p.id)).toEqual(["a", "b"])
      expect(posts.every((p) => p.isFollowing === following)).toBe(true)
      expect(getFollowStateStore(cache).get("viewer", "author")).toBe(following)
      expect(get).toHaveBeenCalledTimes(1)
    }
    stop()
    cache.clear()
  })

  it("retains confirmed author state even if an old in-flight page arrives after Unfollow", async () => {
    const cache = new QueryClient()
    get.mockResolvedValueOnce(page([post("a")], "cursor", true))
    const observer = new InfiniteQueryObserver(cache, followingFeedOptions("viewer", 2))
    const stop = observer.subscribe(() => {})
    await vi.waitFor(() => expect(observer.getCurrentResult().isSuccess).toBe(true))
    let finish!: (value: unknown) => void
    get.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    const pending = observer.fetchNextPage({ cancelRefetch: false })
    await vi.waitFor(() => expect(get).toHaveBeenCalledTimes(2))
    await applyFollowResult(
      cache,
      {
        isFollowing: false,
        actor: { userId: "viewer", followersCount: 0, followingCount: 0 },
        target: { userId: "author", followersCount: 0, followingCount: 0 },
      },
      "feed",
    )
    finish(page([post("b")]))
    await pending
    expect(
      observer
        .getCurrentResult()
        .data!.pages.flatMap((p) => p.posts)
        .map((p) => p.id),
    ).toEqual(["a", "b"])
    // Every card subscribes to this confirmed author state, ahead of page snapshots.
    expect(getFollowStateStore(cache).get("viewer", "author")).toBe(false)
    expect(get).toHaveBeenCalledTimes(2)
    stop()
    cache.clear()
  })

  it("preserves a failed next page's cursor and existing posts for manual retry", async () => {
    const cache = new QueryClient()
    get.mockResolvedValueOnce(page([post("a")], "cursor", true))
    const observer = new InfiniteQueryObserver(cache, followingFeedOptions("viewer", 2))
    const stop = observer.subscribe(() => {})
    await vi.waitFor(() => expect(observer.getCurrentResult().isSuccess).toBe(true))
    get.mockResolvedValueOnce({ error: { message: "test outage" }, response: new Response(null, { status: 503 }) })
    await observer.fetchNextPage({ cancelRefetch: false })
    expect(observer.getCurrentResult().isFetchNextPageError).toBe(true)
    expect(observer.getCurrentResult().data!.pages[0]!.posts[0]!.id).toBe("a")
    get.mockResolvedValueOnce(page([post("b")]))
    await observer.fetchNextPage({ cancelRefetch: false })
    expect(get.mock.calls[2]![1].params.query.cursor).toBe("cursor")
    expect(observer.getCurrentResult().isError).toBe(false)
    stop()
    cache.clear()
  })

  it("keeps viewer caches separate and stops a repeated backend cursor", async () => {
    expect(followingFeedOptions("alice").queryKey).not.toEqual(followingFeedOptions("bob").queryKey)
    const cache = new QueryClient()
    get.mockResolvedValueOnce(page([post("a")], "same", true))
    const observer = new InfiniteQueryObserver(cache, followingFeedOptions("viewer", 2))
    const stop = observer.subscribe(() => {})
    await vi.waitFor(() => expect(observer.getCurrentResult().isSuccess).toBe(true))
    get.mockResolvedValueOnce(page([post("b")], "same", true))
    await observer.fetchNextPage({ cancelRefetch: false })
    expect(observer.getCurrentResult().hasNextPage).toBe(false)
    stop()
    cache.clear()
  })

  it("distinguishes an initial failure from a successfully empty feed", async () => {
    const cache = new QueryClient()
    get.mockResolvedValueOnce({ error: {}, response: new Response(null, { status: 503 }) })
    const observer = new InfiniteQueryObserver(cache, followingFeedOptions("viewer", 2))
    const stop = observer.subscribe(() => {})
    await vi.waitFor(() => expect(observer.getCurrentResult().isError).toBe(true))
    expect(observer.getCurrentResult().data).toBeUndefined()
    get.mockResolvedValueOnce(page([]))
    await observer.refetch()
    expect(observer.getCurrentResult().isSuccess).toBe(true)
    expect(observer.getCurrentResult().data?.pages[0]!.posts).toEqual([])
    stop()
    cache.clear()
  })
})
