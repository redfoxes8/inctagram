"use client"

import { client } from "@/shared/api/client"
import { infiniteQueryOptions, type QueryClient } from "@tanstack/react-query"
import type { SchemaLikeStateDto } from "@/shared/api/schema"
import { nextCursor } from "@/shared/lib/pagination/cursor"
import { FOLLOWING_FEED_KEY, patchFollowingPosts, type FollowingFeedData } from "@/entities/post/model/following-feed"

export const engagementKey = (viewerId: string, postId: string) => ["post-engagement", viewerId, postId] as const
export const commentsKey = (viewerId: string, postId: string) => ["post-comments", viewerId, postId] as const
export type EngagementState = SchemaLikeStateDto & { commentsCount?: number }

export async function loadPostLikeState(postId: string): Promise<SchemaLikeStateDto> {
  const { data, error } = await client.GET("/api/v1/posts/{postId}", { params: { path: { postId } } })
  if (error || !data || typeof data.isLiked !== "boolean") throw new Error("Could not load likes. Please try again.")
  return { isLiked: data.isLiked, likesCount: data.likesCount }
}

export async function setPostLike(postId: string, liked: boolean) {
  const options = { params: { path: { postId } } }
  const result = liked
    ? await client.PUT("/api/v1/posts/{postId}/like", options)
    : await client.DELETE("/api/v1/posts/{postId}/like", options)
  if (result.error || !result.data) throw new Error("Could not update like. Please try again.")
  return result.data
}

export function applyPostLike(cache: QueryClient, viewerId: string, postId: string, result: SchemaLikeStateDto) {
  cache.setQueryData<EngagementState>(engagementKey(viewerId, postId), (old) => ({ ...old, ...result }))
  cache.setQueriesData<FollowingFeedData>({ queryKey: FOLLOWING_FEED_KEY }, (data) =>
    patchFollowingPosts(data, (post) => post.id === postId, result),
  )
  void cache.invalidateQueries({ queryKey: ["post", postId] })
}

export const commentsOptions = (viewerId: string, postId: string) =>
  infiniteQueryOptions({
    queryKey: commentsKey(viewerId, postId),
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) => {
      const result = await client.GET("/api/v1/posts/{postId}/comments", {
        params: { path: { postId }, query: { pageSize: 20, cursor: pageParam } },
        signal,
      })
      if (result.error || !result.data) throw new Error("Could not load comments. Please try again.")
      return result.data
    },
    getNextPageParam: (last, _pages, _param, params) => nextCursor(last.nextCursor, params),
    retry: false,
  })

export async function publishComment(postId: string, text: string) {
  const result = await client.POST("/api/v1/posts/{postId}/comments", {
    params: { path: { postId } },
    body: { text: text.trim() },
  })
  if (result.error || !result.data) throw new Error("Could not publish comment. Please try again.")
  return result.data
}
