"use client"

import { infiniteQueryOptions, useInfiniteQuery } from "@tanstack/react-query"
import { client } from "@/shared/api/client"
import { nextCursor } from "@/shared/lib/pagination/cursor"
import { getFollowingFeedKey } from "@/entities/post/model/following-feed"

export const FOLLOWING_FEED_PAGE_SIZE = 8

export const followingFeedOptions = (viewerId: string, pageSize = FOLLOWING_FEED_PAGE_SIZE) =>
  infiniteQueryOptions({
    queryKey: getFollowingFeedKey(viewerId, pageSize),
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) => {
      const { data, error, response } = await client.GET("/api/v1/posts/following-feed", {
        params: { query: { pageSize, cursor: pageParam } },
        signal,
      })
      if (error || !data)
        throw Object.assign(new Error("Could not load your feed. Please try again."), { status: response.status })
      return data
    },
    getNextPageParam: (last, _pages, _param, params) =>
      last.hasMore ? nextCursor(last.nextCursor, params) : undefined,
    enabled: Boolean(viewerId),
    // Retain the current view for menu actions; profile actions explicitly reset it.
    staleTime: Infinity,
    gcTime: Infinity,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  })

export const useFollowingFeed = (viewerId: string) => useInfiniteQuery(followingFeedOptions(viewerId))
