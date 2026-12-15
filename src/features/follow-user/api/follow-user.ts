"use client"

import { useIsMutating, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query"
import { client } from "@/shared/api/client"
import type { SchemaSetFollowResponseDto, SchemaGetProfileResponseDto } from "@/shared/api/schema"
import { getProfileQueryKey } from "@/entities/user/model/query-keys"
import { getFollowStateStore } from "@/entities/user/model/follow-state"
import { FOLLOWING_FEED_KEY, patchFollowingPosts, type FollowingFeedData } from "@/entities/post/model/following-feed"

export async function setFollow(userId: string, following: boolean) {
  const options = { params: { path: { userId } } }
  const result = following
    ? await client.PUT("/api/v1/users/{userId}/follow", options)
    : await client.DELETE("/api/v1/users/{userId}/follow", options)
  if (result.error || !result.data) throw new Error("Could not update subscription. Please try again.")
  return result.data
}

type FollowSource = "profile" | "feed"

export async function applyFollowResult(
  cache: QueryClient,
  result: SchemaSetFollowResponseDto,
  source: FollowSource = "profile",
) {
  getFollowStateStore(cache).confirm(result.actor.userId, result.target.userId, result.isFollowing)
  cache.setQueriesData<FollowingFeedData>({ queryKey: FOLLOWING_FEED_KEY }, (data) =>
    patchFollowingPosts(data, (post) => post.ownerId === result.target.userId, { isFollowing: result.isFollowing }),
  )
  // Cancel in-flight profile reads before applying authoritative server counts.
  await Promise.all(
    [result.actor, result.target].map((user) => cache.cancelQueries({ queryKey: getProfileQueryKey(user.userId) })),
  )
  for (const user of [result.actor, result.target]) {
    cache.setQueryData<SchemaGetProfileResponseDto>(getProfileQueryKey(user.userId), (profile) =>
      profile
        ? {
            ...profile,
            followersCount: user.followersCount,
            followingCount: user.followingCount,
            ...(user.userId === result.target.userId ? { isFollowing: result.isFollowing } : {}),
          }
        : undefined,
    )
  }
  await Promise.all([
    cache.invalidateQueries({ queryKey: ["profile"] }),
    cache.invalidateQueries({ queryKey: ["me"] }),
    cache.invalidateQueries({ queryKey: ["user-search"] }),
    cache.invalidateQueries({ queryKey: ["following"] }),
    cache.invalidateQueries({ queryKey: ["followers"] }),
    cache.invalidateQueries({ queryKey: ["posts"] }),
    // Only actions inside the retained feed preserve its pages. Profile actions
    // reset pagination, including a cached empty result, for the next visit.
    source === "feed"
      ? cache.invalidateQueries({ queryKey: [...FOLLOWING_FEED_KEY, result.actor.userId], refetchType: "none" })
      : cache.resetQueries({ queryKey: [...FOLLOWING_FEED_KEY, result.actor.userId] }),
  ])
}

export function useFollowUser(userId: string, source: FollowSource = "profile") {
  const cache = useQueryClient()
  const mutationKey = ["follow-user", userId]
  const pending = useIsMutating({ mutationKey, exact: true })
  const mutation = useMutation({
    mutationKey,
    mutationFn: (following: boolean) => setFollow(userId, following),
    onSuccess: (result) => applyFollowResult(cache, result, source),
    retry: false,
  })
  return {
    ...mutation,
    isPending: pending > 0,
    mutateAsync: (following: boolean) => {
      // Check synchronously as well: another card may be clicked before React rerenders.
      if (cache.isMutating({ mutationKey, exact: true })) return Promise.resolve(undefined)
      return mutation.mutateAsync(following)
    },
  }
}
