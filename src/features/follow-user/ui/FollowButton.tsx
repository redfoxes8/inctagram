"use client"

import { useRef } from "react"
import { useFollowUser } from "@/features/follow-user/api/follow-user"
import { Button } from "@/shared/ui"

export function FollowButton({ userId, isFollowing }: { userId: string; isFollowing: boolean }) {
  const mutation = useFollowUser(userId)
  const locked = useRef(false)
  return (
    <div>
      <Button
        type="button"
        variant={isFollowing ? "outlined" : "primary"}
        disabled={mutation.isPending}
        aria-busy={mutation.isPending}
        onClick={async () => {
          if (locked.current) return
          locked.current = true
          try {
            await mutation.mutateAsync(!isFollowing)
          } catch {
            /* The error below preserves the last confirmed state. */
          } finally {
            locked.current = false
          }
        }}
      >
        {isFollowing ? "Unfollow" : "Follow"}
      </Button>
      {mutation.isError && (
        <p role="alert" className="small_text">
          Could not update subscription. Please try again.
        </p>
      )}
    </div>
  )
}
