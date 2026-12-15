"use client"

import { useState, type ReactNode } from "react"
import Link from "next/link"
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { Button, TextArea } from "@/shared/ui"
import { Icon } from "@/shared/ui/Icon"
import { uniqueBy } from "@/shared/lib/pagination/cursor"
import {
  applyPostLike,
  commentsKey,
  commentsOptions,
  engagementKey,
  loadPostLikeState,
  publishComment,
  setPostLike,
  type EngagementState,
} from "@/features/post-engagement/api/post-engagement"
import s from "./PostEngagement.module.css"

export function PostEngagement({
  postId,
  ownerId,
  viewerId,
  likesCount,
  isLiked,
  commentsCount,
  children,
}: {
  postId: string
  ownerId: string
  viewerId: string
  likesCount: number
  isLiked?: boolean
  commentsCount?: number
  children?: ReactNode
}) {
  const cache = useQueryClient()
  const [showComments, setShowComments] = useState(false)
  const [text, setText] = useState("")
  const engagement = useQuery({
    queryKey: engagementKey(viewerId, postId),
    initialData: { likesCount, isLiked: isLiked ?? false, commentsCount },
    queryFn: async () => ({ ...(await loadPostLikeState(postId)), commentsCount }),
    enabled: isLiked === undefined,
    staleTime: 0,
    refetchOnMount: true,
    retry: false,
  })
  const state = engagement.data
  const comments = useInfiniteQuery({ ...commentsOptions(viewerId, postId), enabled: showComments })
  const like = useMutation({
    mutationKey: ["post-like", viewerId, postId],
    mutationFn: (liked: boolean) => setPostLike(postId, liked),
    onSuccess: (result) => applyPostLike(cache, viewerId, postId, result),
    retry: false,
  })
  const publish = useMutation({
    mutationFn: (value: string) => publishComment(postId, value),
    onSuccess: async () => {
      setText("")
      setShowComments(true)
      cache.setQueryData<EngagementState>(engagementKey(viewerId, postId), (old) => {
        const previous = old?.commentsCount ?? comments.data?.pages[0]?.commentsCount
        return old ? { ...old, commentsCount: previous === undefined ? undefined : previous + 1 } : old
      })
      await cache.invalidateQueries({ queryKey: commentsKey(viewerId, postId) })
    },
    retry: false,
  })
  const items = uniqueBy(comments.data?.pages.flatMap((page) => page.items) ?? [], (comment) => comment.id)
  const count = comments.data?.pages[0]?.commentsCount ?? state.commentsCount ?? commentsCount
  return (
    <div className={s.container}>
      <div className={s.actions}>
        <button
          type="button"
          className={s.iconButton}
          aria-label={state.isLiked ? "Unlike" : "Like"}
          aria-pressed={state.isLiked}
          disabled={like.isPending || engagement.isFetching || engagement.isError}
          onClick={() => {
            if (!cache.isMutating({ mutationKey: ["post-like", viewerId, postId] })) like.mutate(!state.isLiked)
          }}
        >
          <Icon name={state.isLiked ? "heart" : "heart-outline"} />
        </button>
        <button
          type="button"
          className={s.iconButton}
          aria-label="View comments"
          aria-expanded={showComments}
          onClick={() => setShowComments(!showComments)}
        >
          <Icon name="message-circle-outline" />
        </button>
        <button
          type="button"
          className={s.iconButton}
          aria-label="Share publication"
          onClick={() => {
            void navigator.clipboard
              .writeText(`${window.location.origin}/profile/${ownerId}?postId=${postId}`)
              .then(() => toast.success("Link copied"))
              .catch(() => toast.error("Could not copy link"))
          }}
        >
          <Icon name="paper-plane-outline" />
        </button>
      </div>
      {children}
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
      <p className="regular_text_14">
        {state.likesCount} <strong>Like{state.likesCount === 1 ? "" : "s"}</strong>
      </p>
      <button
        type="button"
        className={s.commentsToggle}
        aria-expanded={showComments}
        onClick={() => setShowComments(!showComments)}
      >
        {count === undefined ? "View comments" : `View all Comments (${count})`}
      </button>
      {showComments && (
        <div className={s.comments}>
          {comments.isLoading && <p role="status">Loading comments...</p>}
          <ul aria-label="Comments">
            {items.map((comment) => (
              <li key={comment.id}>
                <Link href={`/profile/${comment.author.userId}`} className="bold_text_14">
                  {comment.author.username ?? "View profile"}
                </Link>{" "}
                {comment.text}
              </li>
            ))}
          </ul>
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
      <form
        className={s.form}
        data-expanded={showComments}
        onSubmit={(event) => {
          event.preventDefault()
          if (text.trim() && !publish.isPending) publish.mutate(text)
        }}
      >
        <TextArea
          className={s.commentInput}
          rows={1}
          aria-label="Add a comment"
          placeholder="Add a Comment..."
          maxLength={300}
          value={text}
          onChange={(event) => setText(event.target.value)}
          disabled={publish.isPending}
        />
        <Button type="submit" variant="ghost" disabled={!text.trim() || publish.isPending}>
          Publish
        </Button>
      </form>
      {publish.isError && (
        <p role="alert" className={s.error}>
          {publish.error.message}
        </p>
      )}
    </div>
  )
}
