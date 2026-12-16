"use client"

import { useState } from "react"
import * as DropdownMenu from "@radix-ui/react-dropdown-menu"
import { toast } from "sonner"
import { useProfileQuery } from "@/entities/user/api/use-profile"
import { useFollowUser } from "@/features/follow-user/api/follow-user"
import { useFollowState } from "@/features/follow-user/model/use-follow-state"
import { Icon } from "@/shared/ui/Icon"
import s from "./FollowMenu.module.css"
import { copyLink } from "@/shared/lib/utils/copy-link"

export function FollowMenu({
  authorId,
  viewerId,
  isFollowing,
  postId,
  subscriptionLoading,
  onRetrySubscription,
}: {
  authorId: string
  viewerId: string
  isFollowing?: boolean
  postId: string
  subscriptionLoading?: boolean
  onRetrySubscription?: () => void
}) {
  const [open, setOpen] = useState(false)
  const initialFollowing = isFollowing
  const following = useFollowState(viewerId, authorId, initialFollowing ?? false)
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
          <DropdownMenu.Content
            className={s.content}
            sideOffset={-6}
            align="end"
            onEscapeKeyDown={(event) => {
              event.preventDefault()
              setOpen(false)
            }}
          >
            {viewerId !== authorId && (
              <DropdownMenu.Item
                className={s.item}
                disabled={mutation.isPending || initialFollowing === undefined}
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
                {initialFollowing === undefined
                  ? subscriptionLoading
                    ? "Loading subscription..."
                    : "Subscription unavailable"
                  : following
                    ? "Unfollow"
                    : "Follow"}
              </DropdownMenu.Item>
            )}
            {viewerId !== authorId && initialFollowing === undefined && onRetrySubscription && (
              <DropdownMenu.Item
                className={s.item}
                onSelect={(event) => {
                  event.preventDefault()
                  onRetrySubscription()
                }}
              >
                Retry subscription
              </DropdownMenu.Item>
            )}
            <DropdownMenu.Item
              className={s.item}
              onSelect={() => {
                void copyLink(`/profile/${authorId}?postId=${postId}`)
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

export function PublicationFollowMenu(props: { authorId: string; viewerId: string; postId: string }) {
  const profile = useProfileQuery({ userId: props.authorId })
  return (
    <FollowMenu
      {...props}
      isFollowing={profile.data?.isFollowing}
      subscriptionLoading={profile.isFetching}
      onRetrySubscription={
        profile.isError
          ? () => {
              void profile.refetch()
            }
          : undefined
      }
    />
  )
}
