"use client"

import { client } from "@/shared/api/client"
import { infiniteQueryOptions, mutationOptions, type InfiniteData, type QueryClient } from "@tanstack/react-query"
import type { SchemaLikeStateDto, SchemaPostCommentDto, SchemaPostCommentPageDto } from "@/shared/api/schema"
import { isCommentValid, mergeComments } from "@/features/post-engagement/model/comment"
import { nextCursor } from "@/shared/lib/pagination/cursor"
import { FOLLOWING_FEED_KEY, patchFollowingPosts, type FollowingFeedData } from "@/entities/post/model/following-feed"
import { getPostQueryKey } from "@/entities/post/api/use-post"
import type { PostItem } from "@/entities/post/model/post.types"

export const engagementKey = (viewerId: string, postId: string) => ["post-engagement", viewerId, postId] as const
export const commentsKey = (viewerId: string, postId: string) => ["post-comments", viewerId, postId] as const
export type EngagementState = SchemaLikeStateDto & {
  commentsCount?: number
  confirmedComments?: SchemaPostCommentDto[]
}
export type CommentsData = InfiniteData<SchemaPostCommentPageDto, string | undefined>

const hasLikeState = (data: unknown): data is SchemaLikeStateDto => {
  if (!data || typeof data !== "object") return false
  const state = data as Partial<SchemaLikeStateDto>
  return typeof state.isLiked === "boolean" && Number.isInteger(state.likesCount) && Number(state.likesCount) >= 0
}

export async function loadPostLikeState(postId: string, signal?: AbortSignal): Promise<SchemaLikeStateDto> {
  const { data, error } = await client.GET("/api/v1/posts/{postId}", { params: { path: { postId } }, signal })
  if (error || !hasLikeState(data)) throw new Error("Could not load likes. Please try again.")
  return { isLiked: data.isLiked, likesCount: data.likesCount }
}

export async function setPostLike(postId: string, liked: boolean) {
  const options = { params: { path: { postId } } }
  const result = liked
    ? await client.PUT("/api/v1/posts/{postId}/like", options)
    : await client.DELETE("/api/v1/posts/{postId}/like", options)
  if (result.error || !hasLikeState(result.data)) throw new Error("Could not update like. Please try again.")
  return result.data
}

export async function setCommentLike(postId: string, commentId: string, liked: boolean) {
  const options = { params: { path: { postId, commentId } } }
  const result = liked
    ? await client.PUT("/api/v1/posts/{postId}/comments/{commentId}/like", options)
    : await client.DELETE("/api/v1/posts/{postId}/comments/{commentId}/like", options)
  if (result.error || !hasLikeState(result.data)) throw new Error("Could not update comment like. Please try again.")
  return result.data
}

export async function applyCommentLike(
  cache: QueryClient,
  viewerId: string,
  postId: string,
  commentId: string,
  result: SchemaLikeStateDto,
) {
  await cache.cancelQueries({ queryKey: commentsKey(viewerId, postId) })
  const patch = (comment: SchemaPostCommentDto) => (comment.id === commentId ? { ...comment, ...result } : comment)
  cache.setQueryData<CommentsData>(commentsKey(viewerId, postId), (old) =>
    old
      ? {
          ...old,
          pages: old.pages.map((page) => ({ ...page, items: page.items.map(patch) })),
        }
      : undefined,
  )
  cache.setQueryData<EngagementState>(engagementKey(viewerId, postId), (old) =>
    old
      ? {
          ...old,
          confirmedComments: old.confirmedComments?.map(patch),
        }
      : undefined,
  )
}

async function cancelPostReads(cache: QueryClient, viewerId: string, postId: string) {
  await Promise.all([
    cache.cancelQueries({ queryKey: engagementKey(viewerId, postId) }),
    cache.cancelQueries({ queryKey: getPostQueryKey(postId) }),
    cache.cancelQueries({ queryKey: [...FOLLOWING_FEED_KEY, viewerId] }),
  ])
}

export async function applyPostLike(cache: QueryClient, viewerId: string, postId: string, result: SchemaLikeStateDto) {
  await cancelPostReads(cache, viewerId, postId)
  cache.setQueryData<EngagementState>(engagementKey(viewerId, postId), (old) => ({ ...old, ...result }))
  cache.setQueriesData<FollowingFeedData>({ queryKey: [...FOLLOWING_FEED_KEY, viewerId] }, (data) =>
    patchFollowingPosts(data, (post) => post.id === postId, result),
  )
  cache.setQueryData<PostItem>(getPostQueryKey(postId), (old) => (old ? { ...old, ...result } : undefined))
}

export const commentsOptions = (viewerId: string, postId: string, cache?: QueryClient) =>
  infiniteQueryOptions({
    queryKey: commentsKey(viewerId, postId),
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) => {
      const result = await client.GET("/api/v1/posts/{postId}/comments", {
        params: { path: { postId }, query: { pageSize: 20, cursor: pageParam } },
        signal,
      })
      if (result.error || !result.data) throw new Error("Could not load comments. Please try again.")
      if (cache && !signal.aborted) applyCommentsCount(cache, viewerId, postId, result.data.commentsCount)
      return result.data
    },
    getNextPageParam: (last, _pages, _param, params) => nextCursor(last.nextCursor, params),
    retry: false,
  })

export async function publishComment(postId: string, text: string, parentCommentId?: string) {
  if (!isCommentValid(text)) throw new Error("Enter a comment between 1 and 300 characters.")
  if (parentCommentId !== undefined && !parentCommentId.trim()) throw new Error("Choose a comment to answer.")
  const result = await client
    .POST("/api/v1/posts/{postId}/comments", {
      params: { path: { postId } },
      body: { text: text.trim(), ...(parentCommentId !== undefined ? { parentCommentId } : {}) },
    })
    .catch(() => {
      throw new Error("Could not publish comment. Please try again.")
    })
  if (result.error || !result.data) {
    throw new Error("Could not publish comment. Please try again.")
  }
  if (parentCommentId !== undefined && result.data.parentCommentId !== parentCommentId) {
    throw new Error("The server did not link the answer to the selected comment. Your text has been kept.")
  }
  return result.data
}

export function applyCommentsCount(cache: QueryClient, viewerId: string, postId: string, commentsCount: number) {
  cache.setQueryData<EngagementState>(engagementKey(viewerId, postId), (old) =>
    old ? { ...old, commentsCount } : undefined,
  )
  cache.setQueriesData<FollowingFeedData>({ queryKey: [...FOLLOWING_FEED_KEY, viewerId] }, (data) =>
    patchFollowingPosts(data, (post) => post.id === postId, { commentsCount }),
  )
  cache.setQueryData<PostItem>(getPostQueryKey(postId), (old) => (old ? { ...old, commentsCount } : undefined))
}

export async function applyPublishedComment(cache: QueryClient, viewerId: string, comment: SchemaPostCommentDto) {
  const postId = comment.postId
  await Promise.all([
    cache.cancelQueries({ queryKey: commentsKey(viewerId, postId) }),
    cancelPostReads(cache, viewerId, postId),
  ])
  const previous = cache.getQueryData<EngagementState>(engagementKey(viewerId, postId))
  const list = cache.getQueryData<CommentsData>(commentsKey(viewerId, postId))
  const duplicate =
    previous?.confirmedComments?.some((item) => item.id === comment.id) ||
    list?.pages.some((page) => page.items.some((item) => item.id === comment.id))
  const feedPost = cache
    .getQueriesData<FollowingFeedData>({ queryKey: [...FOLLOWING_FEED_KEY, viewerId] })
    .flatMap(([, data]) => data?.pages.flatMap((page) => page.posts) ?? [])
    .find((post) => post.id === postId)
  const detail = cache.getQueryData<PostItem>(getPostQueryKey(postId))
  const count =
    previous?.commentsCount ?? list?.pages[0]?.commentsCount ?? feedPost?.commentsCount ?? detail?.commentsCount
  const commentsCount = count === undefined ? undefined : count + (duplicate ? 0 : 1)
  cache.setQueryData<EngagementState>(engagementKey(viewerId, postId), (old) => ({
    isLiked: old?.isLiked ?? feedPost?.isLiked ?? detail?.isLiked ?? false,
    likesCount: old?.likesCount ?? feedPost?.likesCount ?? detail?.likesCount ?? 0,
    ...old,
    commentsCount,
    // Keep confirmed responses visible even if the subsequent list read fails.
    confirmedComments: mergeComments(viewerId, old?.confirmedComments ?? [], [comment]),
  }))
  cache.setQueryData<CommentsData>(commentsKey(viewerId, postId), (old) =>
    old
      ? {
          ...old,
          pages: old.pages.map((page, index) => ({
            ...page,
            commentsCount: commentsCount ?? page.commentsCount,
            items:
              index === 0
                ? mergeComments(viewerId, page.items, [comment])
                : page.items.filter((item) => item.id !== comment.id),
          })),
        }
      : undefined,
  )
  if (commentsCount !== undefined) applyCommentsCount(cache, viewerId, postId, commentsCount)
  // Rebuild cursors and reconcile the total with the server, preserving loaded pages.
  await cache.invalidateQueries({ queryKey: commentsKey(viewerId, postId) })
}

export const publishCommentKey = (viewerId: string, postId: string) => ["publish-comment", viewerId, postId] as const
export const publishCommentOptions = (cache: QueryClient, viewerId: string, postId: string, parentCommentId?: string) =>
  mutationOptions({
    mutationKey: publishCommentKey(viewerId, postId),
    mutationFn: (text: string) => publishComment(postId, text, parentCommentId),
    onSuccess: (comment) => applyPublishedComment(cache, viewerId, comment),
    retry: false,
  })
