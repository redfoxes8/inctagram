import type { InfiniteData } from "@tanstack/react-query"
import type { SchemaFollowingFeedPostDto, SchemaFollowingFeedResponseDto } from "@/shared/api/schema"

export const FOLLOWING_FEED_KEY = ["following-feed"] as const
export const getFollowingFeedKey = (viewerId: string, pageSize: number) =>
  [...FOLLOWING_FEED_KEY, viewerId, pageSize] as const
export type FollowingFeedData = InfiniteData<SchemaFollowingFeedResponseDto, string | undefined>

export function patchFollowingPosts(
  data: FollowingFeedData | undefined,
  matches: (post: SchemaFollowingFeedPostDto) => boolean,
  patch: Partial<SchemaFollowingFeedPostDto>,
) {
  if (!data || !Array.isArray(data.pages)) return data
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      posts: page.posts.map((post) => (matches(post) ? { ...post, ...patch } : post)),
    })),
  }
}
