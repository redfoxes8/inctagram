"use client"

import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query"
import { client } from "@/shared/api/client"
import type { SchemaSetFollowResponseDto, SchemaGetProfileResponseDto } from "@/shared/api/schema"
import { getProfileQueryKey } from "@/entities/user/model/query-keys"

export async function setFollow(userId: string, following: boolean) {
  const options = { params: { path: { userId } } }
  const result = following
    ? await client.PUT("/api/v1/users/{userId}/follow", options)
    : await client.DELETE("/api/v1/users/{userId}/follow", options)
  if (result.error || !result.data) throw new Error("Could not update subscription. Please try again.")
  return result.data
}

export async function applyFollowResult(cache: QueryClient, result: SchemaSetFollowResponseDto) {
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
    cache.invalidateQueries({ queryKey: ["following-feed"] }),
  ])
}

export function useFollowUser(userId: string) {
  const cache = useQueryClient()
  return useMutation({
    mutationKey: ["follow-user", userId],
    mutationFn: (following: boolean) => setFollow(userId, following),
    onSuccess: (result) => applyFollowResult(cache, result),
    retry: false,
  })
}
