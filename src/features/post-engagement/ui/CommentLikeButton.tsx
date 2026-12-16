"use client"

import { useId } from "react"
import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query"
import type { SchemaPostCommentDto } from "@/shared/api/schema"
import { Icon } from "@/shared/ui/Icon"
import { applyCommentLike, setCommentLike } from "@/features/post-engagement/api/post-engagement"
import s from "./PostEngagement.module.css"

export function CommentLikeButton({ comment, viewerId }: { comment: SchemaPostCommentDto; viewerId: string }) {
  const cache = useQueryClient()
  const errorId = useId()
  const mutationKey = ["comment-like", viewerId, comment.postId, comment.id]
  const pending = useIsMutating({ mutationKey, exact: true }) > 0
  const mutation = useMutation({
    mutationKey,
    mutationFn: (liked: boolean) => setCommentLike(comment.postId, comment.id, liked),
    onSuccess: (result) => applyCommentLike(cache, viewerId, comment.postId, comment.id, result),
    retry: false,
  })
  return (
    <>
      <button
        type="button"
        className={`${s.iconButton} ${s.commentLike}`}
        aria-label={comment.isLiked ? "Unlike comment" : "Like comment"}
        aria-pressed={comment.isLiked}
        aria-describedby={mutation.isError ? errorId : undefined}
        disabled={pending}
        onClick={() => {
          if (!cache.isMutating({ mutationKey, exact: true })) mutation.mutate(!comment.isLiked)
        }}
      >
        <Icon name={comment.isLiked ? "heart" : "heart-outline"} />
      </button>
      {mutation.isError && (
        <p id={errorId} role="alert" className={`${s.error} ${s.commentLikeError}`}>
          {mutation.error.message}
        </p>
      )}
    </>
  )
}
