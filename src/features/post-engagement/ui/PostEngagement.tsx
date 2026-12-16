"use client"

import { useState, useEffect, type ReactNode } from "react"
import { formatPostDate } from "@/shared/lib/utils/dateFormatters"
import { buildCommentThreads, mergeComments } from "@/features/post-engagement/model/comment"
import { useInfiniteQuery, useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { Button } from "@/shared/ui"
import { Icon } from "@/shared/ui/Icon"
import {
  applyPostLike,
  commentsOptions,
  engagementKey,
  loadPostLikeState,
  setPostLike,
  type EngagementState,
} from "@/features/post-engagement/api/post-engagement"
import s from "./PostEngagement.module.css"
import { CommentList } from "./CommentList"
import { CommentComposer } from "./CommentComposer"
import { copyLink } from "@/shared/lib/utils/copy-link"

type PostEngagementProps = {
  postId: string
  ownerId: string
  viewerId: string
  likesCount: number
  isLiked?: boolean
  commentsCount?: number
  children?: ReactNode
  variant?: "card" | "publication"
  onOpenPost?: (trigger: HTMLButtonElement) => void
  createdAt?: string
}

export function PostEngagement(props: PostEngagementProps) {
  return <PostEngagementContent key={`${props.viewerId}:${props.postId}`} {...props} />
}

function PostEngagementContent({
  postId,
  ownerId,
  viewerId,
  likesCount,
  isLiked,
  commentsCount,
  children,
  variant = "card",
  onOpenPost,
  createdAt,
}: PostEngagementProps) {
  const cache = useQueryClient()
  const [showComments, setShowComments] = useState(variant === "publication")
  const engagement = useQuery({
    queryKey: engagementKey(viewerId, postId),
    initialData: { likesCount, isLiked: isLiked ?? false, commentsCount },
    queryFn: async ({ signal }) => {
      const likes = await loadPostLikeState(postId, signal)
      const confirmed = cache.getQueryData<EngagementState>(engagementKey(viewerId, postId))
      return { ...confirmed, ...likes, commentsCount: confirmed?.commentsCount ?? commentsCount }
    },
    enabled: isLiked === undefined,
    staleTime: 0,
    refetchOnMount: true,
    retry: false,
  })
  const state = engagement.data
  const comments = useInfiniteQuery({ ...commentsOptions(viewerId, postId, cache), enabled: showComments })
  const like = useMutation({
    mutationKey: ["post-like", viewerId, postId],
    mutationFn: (liked: boolean) => setPostLike(postId, liked),
    onSuccess: (result) => applyPostLike(cache, viewerId, postId, result),
    retry: false,
  })
  const liking = useIsMutating({ mutationKey: ["post-like", viewerId, postId], exact: true }) > 0
  const items = mergeComments(
    viewerId,
    state.confirmedComments ?? [],
    comments.data?.pages.flatMap((page) => page.items) ?? [],
  )
  const count = state.commentsCount ?? comments.data?.pages[0]?.commentsCount ?? commentsCount
  const threads = buildCommentThreads(viewerId, items)
  const { fetchNextPage, hasNextPage, isFetching, isError } = comments
  const missingParents = threads.unresolved.length > 0
  useEffect(() => {
    if (showComments && missingParents && hasNextPage && !isFetching && !isError) {
      void fetchNextPage({ cancelRefetch: false })
    }
  }, [showComments, missingParents, hasNextPage, isFetching, isError, fetchNextPage])
  return (
    <div className={s.container} data-variant={variant}>
      <div className={s.actions}>
        <button
          type="button"
          className={s.iconButton}
          aria-label={state.isLiked ? "Unlike" : "Like"}
          aria-pressed={state.isLiked}
          disabled={liking || engagement.isFetching || engagement.isError}
          onClick={() => {
            if (!cache.isMutating({ mutationKey: ["post-like", viewerId, postId] })) like.mutate(!state.isLiked)
          }}
        >
          <Icon name={state.isLiked ? "heart" : "heart-outline"} />
        </button>
        {variant === "card" && (
          <button
            type="button"
            className={s.iconButton}
            aria-label="View comments"
            aria-expanded={onOpenPost ? undefined : showComments}
            aria-haspopup={onOpenPost ? "dialog" : undefined}
            onClick={(event) => (onOpenPost ? onOpenPost(event.currentTarget) : setShowComments(true))}
          >
            <Icon name="message-circle-outline" />
          </button>
        )}
        <button
          type="button"
          className={s.iconButton}
          aria-label="Share publication"
          onClick={() => {
            void copyLink(`/profile/${ownerId}?postId=${postId}`)
              .then(() => toast.success("Link copied"))
              .catch(() => toast.error("Could not copy link"))
          }}
        >
          <Icon name="paper-plane-outline" />
        </button>
        {variant === "publication" && (
          <button
            type="button"
            className={`${s.iconButton} ${s.bookmark}`}
            disabled
            aria-label="Save publication (unavailable)"
            title="Saving publications is not available yet"
          >
            <Icon name="bookmark-outline" />
          </button>
        )}
      </div>
      {variant === "card" && children}
      {engagement.isError && (
        <div role="alert">
          <p>Could not load likes.</p>
          <Button type="button" variant="ghost" onClick={() => void engagement.refetch()}>
            Retry likes
          </Button>
        </div>
      )}
      {like.isError && (
        <p role="alert" className={s.error}>
          {like.error.message}
        </p>
      )}
      <div className={s.totals}>
        <p className="regular_text_14" aria-label="Publication likes">
          {state.likesCount} <strong>Like{state.likesCount === 1 ? "" : "s"}</strong>
        </p>
        {variant === "publication" && count !== undefined && (
          <p className="regular_text_14" aria-label="Publication comments">
            {count} <strong>Comment{count === 1 ? "" : "s"}</strong>
          </p>
        )}
      </div>
      <button
        type="button"
        className={s.commentsToggle}
        aria-expanded={onOpenPost ? undefined : showComments}
        aria-haspopup={onOpenPost ? "dialog" : undefined}
        onClick={(event) => (onOpenPost ? onOpenPost(event.currentTarget) : setShowComments(!showComments))}
      >
        {count === undefined ? "View comments" : `View all Comments (${count})`}
      </button>
      {showComments && (
        <div className={s.comments}>
          {variant === "publication" && children}
          {comments.isLoading && <p role="status">Loading comments...</p>}
          <CommentList
            threads={threads.roots}
            unresolved={!hasNextPage || isError ? threads.unresolved : []}
            viewerId={viewerId}
          />
          {missingParents && hasNextPage && !isError && <p role="status">Loading parent comments...</p>}
          {comments.isError && (
            <div role="alert">
              <p>Could not load comments.</p>
              <Button
                type="button"
                variant="ghost"
                disabled={comments.isFetching}
                onClick={() =>
                  comments.isFetchNextPageError
                    ? void comments.fetchNextPage({ cancelRefetch: false })
                    : void comments.refetch()
                }
              >
                Retry comments
              </Button>
            </div>
          )}
          {comments.hasNextPage && !comments.isError && (
            <Button
              type="button"
              variant="ghost"
              disabled={comments.isFetching}
              onClick={() => void comments.fetchNextPage({ cancelRefetch: false })}
            >
              Load more comments
            </Button>
          )}
        </div>
      )}
      {createdAt && (
        <time dateTime={createdAt} className={s.commentDate}>
          {formatPostDate(createdAt)}
        </time>
      )}
      <CommentComposer
        postId={postId}
        viewerId={viewerId}
        expanded={showComments}
        onPublished={() => setShowComments(true)}
      />
    </div>
  )
}
