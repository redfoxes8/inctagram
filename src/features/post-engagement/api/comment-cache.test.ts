import { afterEach, describe, expect, it, vi } from "vitest"
import { MutationObserver, QueryClient } from "@tanstack/react-query"
import {
  applyPublishedComment,
  commentsKey,
  commentsOptions,
  engagementKey,
  publishComment,
  publishCommentKey,
  publishCommentOptions,
  type CommentsData,
  type EngagementState,
} from "./post-engagement"
import type { SchemaPostCommentDto } from "@/shared/api/schema"
const commentFixture = (id: string, userId = "viewer", createdAt = "2026-12-15T10:00:00Z"): SchemaPostCommentDto => ({
  id,
  postId: "post",
  parentCommentId: null,
  text: id,
  createdAt,
  author: { userId, username: "Server username", avatarUrl: null },
  likesCount: 0,
  isLiked: false,
})
import { getFollowingFeedKey, type FollowingFeedData } from "@/entities/post/model/following-feed"
vi.mock("@/shared/api/client", () => ({ client: { GET: vi.fn(), POST: vi.fn() } }))
import { client } from "@/shared/api/client"
afterEach(() => vi.resetAllMocks())

const seed = (cache: QueryClient) => {
  cache.setQueryData(engagementKey("viewer", "post"), { isLiked: true, likesCount: 4, commentsCount: 2 })
  cache.setQueryData(getFollowingFeedKey("viewer", 8), {
    pages: [{ posts: [{ id: "post", commentsCount: 2 }], nextCursor: null, hasMore: false }],
    pageParams: [undefined],
  })
}

describe("published comment cache", () => {
  it("publishes a real reply with parentCommentId and keeps its association in both caches without double counting", async () => {
    const cache = new QueryClient()
    seed(cache)
    const reply = { ...commentFixture("reply"), parentCommentId: "parent" }
    cache.setQueryData(commentsKey("viewer", "post"), {
      pages: [{ items: [commentFixture("parent", "other")], commentsCount: 2, nextCursor: null }],
      pageParams: [undefined],
    })
    vi.mocked(client.POST).mockResolvedValueOnce({
      data: reply,
      response: new Response(null, { status: 201 }),
    } as never)
    const observer = new MutationObserver(cache, publishCommentOptions(cache, "viewer", "post", "parent"))
    await observer.mutate("  Answer text  ")
    expect(client.POST).toHaveBeenCalledWith("/api/v1/posts/{postId}/comments", {
      params: { path: { postId: "post" } },
      body: { text: "Answer text", parentCommentId: "parent" },
    })
    await applyPublishedComment(cache, "viewer", reply)
    expect(cache.getQueryData<EngagementState>(engagementKey("viewer", "post"))).toMatchObject({
      commentsCount: 3,
      confirmedComments: [reply],
    })
    expect(
      cache.getQueryData<CommentsData>(commentsKey("viewer", "post"))!.pages[0]?.items.find((c) => c.id === "reply"),
    ).toEqual(reply)
    cache.clear()
  })

  it("keeps the reply draft and confirmed totals after a backend rejection, then retries the same parent", async () => {
    const cache = new QueryClient()
    seed(cache)
    const observer = new MutationObserver(cache, publishCommentOptions(cache, "viewer", "post", "parent"))
    vi.mocked(client.POST).mockResolvedValueOnce({
      error: { message: "Reply requires a visible parent on the same post" },
      response: new Response(null, { status: 400 }),
    } as never)
    await expect(observer.mutate("draft")).rejects.toThrow("Could not publish")
    expect(observer.getCurrentResult().variables).toBe("draft")
    expect(cache.getQueryData(engagementKey("viewer", "post"))).toEqual({
      isLiked: true,
      likesCount: 4,
      commentsCount: 2,
    })
    vi.mocked(client.POST).mockResolvedValueOnce({
      data: { ...commentFixture("reply"), parentCommentId: "parent" },
      response: new Response(null, { status: 201 }),
    } as never)
    await observer.mutate("draft")
    expect(cache.getQueryData<EngagementState>(engagementKey("viewer", "post"))!.commentsCount).toBe(3)
    cache.clear()
  })

  it("rejects an empty parent and a server response that replaced the reply with a root comment", async () => {
    await expect(publishComment("post", "text", "")).rejects.toThrow("Choose a comment")
    expect(client.POST).not.toHaveBeenCalled()
    vi.mocked(client.POST).mockResolvedValueOnce({
      data: commentFixture("wrong-root"),
      response: new Response(null, { status: 201 }),
    } as never)
    await expect(publishComment("post", "text", "parent")).rejects.toThrow("did not link the answer")
  })

  it("increments the latest confirmed total instead of an older page total, patching the post snapshot once", async () => {
    const cache = new QueryClient()
    seed(cache)
    cache.setQueryData(engagementKey("viewer", "post"), { isLiked: true, likesCount: 4, commentsCount: 5 })
    cache.setQueryData(["post", "post"], { id: "post", likesCount: 4, isLiked: true, commentsCount: 5 })
    cache.setQueryData(commentsKey("viewer", "post"), {
      pages: [{ items: [], commentsCount: 2, nextCursor: null }],
      pageParams: [undefined],
    })
    await applyPublishedComment(cache, "viewer", commentFixture("new"))
    await applyPublishedComment(cache, "viewer", commentFixture("new"))
    expect(cache.getQueryData(engagementKey("viewer", "post"))).toMatchObject({
      commentsCount: 6,
      likesCount: 4,
      isLiked: true,
    })
    expect(cache.getQueryData(["post", "post"])).toEqual({ id: "post", likesCount: 4, isLiked: true, commentsCount: 6 })
    expect(cache.getQueryData<CommentsData>(commentsKey("viewer", "post"))!.pages[0]).toMatchObject({
      commentsCount: 6,
    })
    expect(
      cache.getQueryData<FollowingFeedData>(getFollowingFeedKey("viewer", 8))!.pages[0]?.posts[0]?.commentsCount,
    ).toBe(6)
    cache.clear()
  })

  it("inserts only server data once, preserving other posts/viewers and pagination", async () => {
    const cache = new QueryClient()
    seed(cache)
    const c = commentFixture("new")
    cache.setQueryData(commentsKey("viewer", "post"), {
      pages: [
        {
          items: [commentFixture("older", "viewer", "2026-12-14T00:00:00Z")],
          commentsCount: 2,
          nextCursor: "server-cursor",
        },
        { items: [commentFixture("other", "other")], commentsCount: 2, nextCursor: null },
      ],
      pageParams: [undefined, "server-cursor"],
    })
    cache.setQueryData(commentsKey("viewer", "other-post"), { keep: true })
    cache.setQueryData(engagementKey("another-viewer", "post"), { commentsCount: 99 })
    await applyPublishedComment(cache, "viewer", c)
    await applyPublishedComment(cache, "viewer", c)
    const list = cache.getQueryData<CommentsData>(commentsKey("viewer", "post"))!
    expect(list.pages.map((p) => p.items.map((c) => c.id))).toEqual([["new", "older"], ["other"]])
    expect(list.pageParams).toEqual([undefined, "server-cursor"])
    expect(list.pages[0]).toMatchObject({ nextCursor: "server-cursor", commentsCount: 3 })
    expect(list.pages[0]!.items[0]).toEqual(c)
    expect(cache.getQueryData(engagementKey("viewer", "post"))).toMatchObject({
      isLiked: true,
      likesCount: 4,
      commentsCount: 3,
      confirmedComments: [c],
    })
    expect(
      cache.getQueryData<FollowingFeedData>(getFollowingFeedKey("viewer", 8))!.pages[0]!.posts[0]!.commentsCount,
    ).toBe(3)
    expect(cache.getQueryState(getFollowingFeedKey("viewer", 8))!.isInvalidated).toBe(false)
    expect(cache.getQueryData(commentsKey("viewer", "other-post"))).toEqual({ keep: true })
    expect(cache.getQueryData(engagementKey("another-viewer", "post"))).toEqual({ commentsCount: 99 })
    cache.clear()
  })
  it("retains the confirmed response without inventing pagination when the list is not loaded", async () => {
    const cache = new QueryClient()
    seed(cache)
    await applyPublishedComment(cache, "viewer", commentFixture("new"))
    expect(cache.getQueryData(commentsKey("viewer", "post"))).toBeUndefined()
    expect(cache.getQueryData<EngagementState>(engagementKey("viewer", "post"))!.confirmedComments).toEqual([
      commentFixture("new"),
    ])
    vi.mocked(client.GET).mockResolvedValueOnce({
      data: { items: [commentFixture("new")], commentsCount: 7, nextCursor: null },
      response: new Response(),
    } as never)
    await cache.fetchInfiniteQuery(commentsOptions("viewer", "post", cache))
    expect(cache.getQueryData<EngagementState>(engagementKey("viewer", "post"))!.commentsCount).toBe(7)
    expect(
      cache.getQueryData<FollowingFeedData>(getFollowingFeedKey("viewer", 8))!.pages[0]!.posts[0]!.commentsCount,
    ).toBe(7)
    cache.clear()
  })
  it("does not send invalid text", async () => {
    for (const text of ["", "  \n", "x".repeat(301)])
      await expect(publishComment("post", text)).rejects.toThrow("1 and 300")
    expect(client.POST).not.toHaveBeenCalled()
  })
  it("normalizes a transport failure into a retryable user-facing error", async () => {
    vi.mocked(client.POST).mockRejectedValueOnce(new TypeError("Failed to fetch"))
    await expect(publishComment("post", "draft")).rejects.toThrow("Could not publish comment. Please try again.")
  })
  it("keeps confirmed cache after a failed mutation, then updates it on retry", async () => {
    const cache = new QueryClient()
    seed(cache)
    const observer = new MutationObserver(cache, publishCommentOptions(cache, "viewer", "post"))
    vi.mocked(client.POST).mockResolvedValueOnce({ error: {}, response: new Response(null, { status: 503 }) } as never)
    await expect(observer.mutate("draft")).rejects.toThrow("Could not publish")
    expect(observer.getCurrentResult().variables).toBe("draft")
    expect(cache.getQueryData(engagementKey("viewer", "post"))).toEqual({
      isLiked: true,
      likesCount: 4,
      commentsCount: 2,
    })
    vi.mocked(client.POST).mockResolvedValueOnce({
      data: commentFixture("saved"),
      response: new Response(null, { status: 201 }),
    } as never)
    await observer.mutate("draft")
    expect(observer.getCurrentResult().isSuccess).toBe(true)
    expect(cache.getQueryData<EngagementState>(engagementKey("viewer", "post"))!.commentsCount).toBe(3)
    expect(cache.isMutating({ mutationKey: publishCommentKey("viewer", "post"), exact: true })).toBe(0)
    cache.clear()
  })
})
