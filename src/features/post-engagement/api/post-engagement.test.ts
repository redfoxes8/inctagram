import { afterEach, describe, expect, it, vi } from "vitest"
import { QueryClient } from "@tanstack/react-query"
import { applyPostLike, engagementKey, loadPostLikeState, publishComment, setPostLike } from "./post-engagement"
import { getFollowingFeedKey, type FollowingFeedData } from "@/entities/post/model/following-feed"

vi.mock("@/shared/api/client", () => ({ client: { GET: vi.fn(), PUT: vi.fn(), DELETE: vi.fn(), POST: vi.fn() } }))
import { client } from "@/shared/api/client"
afterEach(() => vi.resetAllMocks())

describe("live engagement API contracts", () => {
  it("loads authenticated like state instead of treating a missing guest snapshot as unliked", async () => {
    vi.mocked(client.GET).mockResolvedValueOnce({
      data: { isLiked: true, likesCount: 7 },
      response: new Response(),
    } as never)
    expect(await loadPostLikeState("p")).toEqual({ isLiked: true, likesCount: 7 })
    vi.mocked(client.GET).mockResolvedValueOnce({ data: { likesCount: 7 }, response: new Response() } as never)
    await expect(loadPostLikeState("p")).rejects.toThrow("Could not load likes")
  })
  it("uses authoritative like results, updating the visible card without invalidating the retained feed", async () => {
    const cache = new QueryClient()
    cache.setQueryData(engagementKey("viewer", "p"), { isLiked: false, likesCount: 7, commentsCount: 2 })
    cache.setQueryData(getFollowingFeedKey("viewer", 8), {
      pages: [{ posts: [{ id: "p", isLiked: false, likesCount: 7 }], nextCursor: null, hasMore: false }],
      pageParams: [undefined],
    })
    vi.mocked(client.PUT).mockResolvedValueOnce({
      data: { isLiked: true, likesCount: 12 },
      response: new Response(),
    } as never)
    const result = await setPostLike("p", true)
    applyPostLike(cache, "viewer", "p", result)
    expect(client.PUT).toHaveBeenCalledWith("/api/v1/posts/{postId}/like", { params: { path: { postId: "p" } } })
    expect(cache.getQueryData(engagementKey("viewer", "p"))).toEqual({
      isLiked: true,
      likesCount: 12,
      commentsCount: 2,
    })
    expect(
      cache.getQueryData<FollowingFeedData>(getFollowingFeedKey("viewer", 8))?.pages[0]?.posts[0]?.likesCount,
    ).toBe(12)
    expect(cache.getQueryState(getFollowingFeedKey("viewer", 8))?.isInvalidated).toBe(false)
    cache.clear()
  })

  it("does not alter confirmed likes when unlike fails", async () => {
    const cache = new QueryClient()
    const previous = { isLiked: true, likesCount: 12 }
    cache.setQueryData(engagementKey("viewer", "p"), previous)
    vi.mocked(client.DELETE).mockResolvedValueOnce({
      error: {},
      response: new Response(null, { status: 503 }),
    } as never)
    await expect(setPostLike("p", false)).rejects.toThrow("Could not update like")
    expect(client.DELETE).toHaveBeenCalledWith("/api/v1/posts/{postId}/like", { params: { path: { postId: "p" } } })
    expect(cache.getQueryData(engagementKey("viewer", "p"))).toEqual(previous)
    cache.clear()
  })

  it("publishes trimmed text to the documented endpoint and surfaces a failed publish", async () => {
    const comment = { id: "c", text: "hello", postId: "p" }
    vi.mocked(client.POST).mockResolvedValueOnce({
      data: comment,
      response: new Response(null, { status: 201 }),
    } as never)
    expect(await publishComment("p", "  hello  ")).toEqual(comment)
    expect(client.POST).toHaveBeenCalledWith("/api/v1/posts/{postId}/comments", {
      params: { path: { postId: "p" } },
      body: { text: "hello" },
    })
    vi.mocked(client.POST).mockResolvedValueOnce({ error: {}, response: new Response(null, { status: 503 }) } as never)
    await expect(publishComment("p", "keep this text")).rejects.toThrow("Could not publish comment")
  })
})
