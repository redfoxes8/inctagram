"use client"

import { useState } from "react"
import * as DropdownMenu from "@radix-ui/react-dropdown-menu"
import { toast } from "sonner"
import { useFollowUser } from "@/features/follow-user/api/follow-user"
import { useFollowState } from "@/features/follow-user/model/use-follow-state"
import { Icon } from "@/shared/ui/Icon"
import s from "./FollowMenu.module.css"

export function FollowMenu({
  authorId,
  viewerId,
  isFollowing,
  postId,
}: {
  authorId: string
  viewerId: string
  isFollowing: boolean
  postId: string
}) {
  const [open, setOpen] = useState(false)
  const following = useFollowState(viewerId, authorId, isFollowing)
  const mutation = useFollowUser(authorId, "feed")
  const [error, setError] = useState("")
  return (
    <div>
      <DropdownMenu.Root open={open} onOpenChange={setOpen}>
        <DropdownMenu.Trigger asChild>
          <button type="button" className={s.trigger} aria-label="Post options" aria-busy={mutation.isPending}>
            <Icon name="more-horizontal-outline" />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content className={s.content} sideOffset={-6} align="end">
            {viewerId !== authorId && (
              <DropdownMenu.Item
                className={s.item}
                disabled={mutation.isPending}
                onSelect={(event) => {
                  event.preventDefault()
                  setError("")
                  void mutation
                    .mutateAsync(!following)
                    .then(() => setOpen(false))
                    .catch(() => setError("Could not update subscription. Please try again."))
                }}
              >
                <Icon name={following ? "person-remove-outline" : "person-add-outline"} />
                {following ? "Unfollow" : "Follow"}
              </DropdownMenu.Item>
            )}
            <DropdownMenu.Item
              className={s.item}
              onSelect={() => {
                const url = `${window.location.origin}/profile/${authorId}?postId=${postId}`
                void navigator.clipboard
                  .writeText(url)
                  .then(() => toast.success("Link copied"))
                  .catch(() => toast.error("Could not copy link"))
              }}
            >
              <Icon name="copy-outline" />
              Copy Link
            </DropdownMenu.Item>
            {error && (
              <p role="alert" className={s.error}>
                {error}
              </p>
            )}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  )
}
