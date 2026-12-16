import { afterEach, describe, expect, it, vi } from "vitest"
import { QueryClient } from "@tanstack/react-query"
import {
  applyCommentLike,
  commentsKey,
  applyPostLike,
  engagementKey,
  loadPostLikeState,
  publishComment,
  setCommentLike,
  setPostLike,
  type CommentsData,
  type EngagementState,
} from "./post-engagement"
import type { SchemaPostCommentDto } from "@/shared/api/schema"
import { getFollowingFeedKey, type FollowingFeedData } from "@/entities/post/model/following-feed"

vi.mock("@/shared/api/client", () => ({ client: { GET: vi.fn(), PUT: vi.fn(), DELETE: vi.fn(), POST: vi.fn() } }))
import { client } from "@/shared/api/client"
afterEach(() => vi.resetAllMocks())

describe("live engagement API contracts", () => {
  it("replaces counters in every snapshot once and cancels older reads before they can overwrite the result", async () => {
    const cache = new QueryClient()
    const before = { id: "p", isLiked: false, likesCount: 7, commentsCount: 2 }
    cache.setQueryData(["post", "p"], before)
    cache.setQueryData(engagementKey("viewer", "p"), before)
    const feed = { pages: [{ posts: [before], nextCursor: "next", hasMore: true }], pageParams: [undefined] }
    cache.setQueryData(getFollowingFeedKey("viewer", 8), feed)
    cache.setQueryData(getFollowingFeedKey("another-viewer", 8), feed)
    let finishRead!: (value: typeof before) => void
    const staleRead = cache
      .fetchQuery({
        queryKey: engagementKey("viewer", "p"),
        queryFn: () =>
          new Promise<typeof before>((resolve) => {
            finishRead = resolve
          }),
      })
      .catch(() => undefined)
    await applyPostLike(cache, "viewer", "p", { isLiked: true, likesCount: 8 })
    await applyPostLike(cache, "viewer", "p", { isLiked: true, likesCount: 8 })
    finishRead(before)
    await staleRead
    expect(cache.getQueryData(engagementKey("viewer", "p"))).toMatchObject({
      isLiked: true,
      likesCount: 8,
      commentsCount: 2,
    })
    expect(cache.getQueryData(["post", "p"])).toEqual({ ...before, isLiked: true, likesCount: 8 })
    const currentFeed = cache.getQueryData<FollowingFeedData>(getFollowingFeedKey("viewer", 8))!
    expect(currentFeed.pages[0]?.posts[0]).toMatchObject({ isLiked: true, likesCount: 8, commentsCount: 2 })
    expect(currentFeed.pageParams).toEqual([undefined])
    expect(currentFeed.pages[0]?.nextCursor).toBe("next")
    expect(cache.getQueryData(getFollowingFeedKey("another-viewer", 8))).toEqual(feed)
    expect(cache.getQueryState(["post", "p"])?.isInvalidated).toBe(false)
    cache.clear()
  })

  it("rejects malformed success responses rather than erasing confirmed counters", async () => {
    vi.mocked(client.PUT).mockResolvedValueOnce({ data: { isLiked: true }, response: new Response() } as never)
    await expect(setPostLike("p", true)).rejects.toThrow("Could not update like")
    vi.mocked(client.PUT).mockResolvedValueOnce({
      data: { isLiked: true, likesCount: -1 },
      response: new Response(),
    } as never)
    await expect(setCommentLike("p", "c", true)).rejects.toThrow("Could not update comment like")
  })

  it("updates only the target comment across the paginated list and confirmed comments", async () => {
    const cache = new QueryClient()
    const comment = { id: "c", postId: "p", isLiked: false, likesCount: 2 } as SchemaPostCommentDto
    const other = { ...comment, id: "other" }
    cache.setQueryData(commentsKey("viewer", "p"), {
      pages: [
        { items: [other], commentsCount: 2, nextCursor: "cursor" },
        { items: [comment], commentsCount: 2, nextCursor: null },
      ],
      pageParams: [undefined, "cursor"],
    })
    cache.setQueryData(engagementKey("viewer", "p"), {
      isLiked: true,
      likesCount: 5,
      commentsCount: 2,
      confirmedComments: [comment],
    })
    cache.setQueryData(commentsKey("other-viewer", "p"), { unchanged: true })
    vi.mocked(client.PUT).mockResolvedValueOnce({
      data: { isLiked: true, likesCount: 3 },
      response: new Response(),
    } as never)
    const result = await setCommentLike("p", "c", true)
    await applyCommentLike(cache, "viewer", "p", "c", result)
    expect(client.PUT).toHaveBeenCalledWith("/api/v1/posts/{postId}/comments/{commentId}/like", {
      params: { path: { postId: "p", commentId: "c" } },
    })
    const list = cache.getQueryData<CommentsData>(commentsKey("viewer", "p"))!
    expect(list.pages[0]?.items).toEqual([other])
    expect(list.pages[1]?.items).toEqual([{ ...comment, isLiked: true, likesCount: 3 }])
    expect(list.pageParams).toEqual([undefined, "cursor"])
    expect(cache.getQueryData<EngagementState>(engagementKey("viewer", "p"))).toMatchObject({
      isLiked: true,
      likesCount: 5,
      commentsCount: 2,
      confirmedComments: [{ ...comment, isLiked: true, likesCount: 3 }],
    })
    expect(cache.getQueryData(commentsKey("other-viewer", "p"))).toEqual({ unchanged: true })
    cache.clear()
  })
  it("surfaces comment unlike failures without changing confirmed comment state", async () => {
    const cache = new QueryClient()
    const previous = { pages: [{ items: [{ id: "c", isLiked: true, likesCount: 3 }] }] }
    cache.setQueryData(commentsKey("viewer", "p"), previous)
    vi.mocked(client.DELETE).mockResolvedValueOnce({
      error: {},
      response: new Response(null, { status: 503 }),
    } as never)
    await expect(setCommentLike("p", "c", false)).rejects.toThrow("Could not update comment like")
    expect(client.DELETE).toHaveBeenCalledWith("/api/v1/posts/{postId}/comments/{commentId}/like", {
      params: { path: { postId: "p", commentId: "c" } },
    })
    expect(cache.getQueryData(commentsKey("viewer", "p"))).toEqual(previous)
    cache.clear()
  })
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
    await applyPostLike(cache, "viewer", "p", result)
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
