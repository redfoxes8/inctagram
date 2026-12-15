"use client"

import { useCallback, useSyncExternalStore } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { getFollowStateStore } from "@/entities/user/model/follow-state"

export function useFollowState(viewerId: string, authorId: string, initialFollowing: boolean): boolean {
  const store = getFollowStateStore(useQueryClient())
  const subscribe = useCallback(
    (listener: () => void) => store.subscribe(viewerId, authorId, listener),
    [store, viewerId, authorId],
  )
  const getSnapshot = useCallback(
    () => store.get(viewerId, authorId) ?? initialFollowing,
    [store, viewerId, authorId, initialFollowing],
  )
  const getServerSnapshot = useCallback(() => initialFollowing, [initialFollowing])
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}
