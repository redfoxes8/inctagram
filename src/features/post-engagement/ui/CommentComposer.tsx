"use client"

import { useId, useState } from "react"
import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query"
import { Button, TextArea } from "@/shared/ui"
import { COMMENT_MAX_LENGTH, isCommentValid } from "@/features/post-engagement/model/comment"
import { publishCommentKey, publishCommentOptions } from "@/features/post-engagement/api/post-engagement"
import s from "./PostEngagement.module.css"

export function CommentComposer({
  postId,
  viewerId,
  parentCommentId,
  expanded = true,
  onPublished,
}: {
  postId: string
  viewerId: string
  parentCommentId?: string
  expanded?: boolean
  onPublished?: () => void
}) {
  const cache = useQueryClient()
  const [text, setText] = useState("")
  const errorId = useId()
  const publish = useMutation(publishCommentOptions(cache, viewerId, postId, parentCommentId))
  const publishing = useIsMutating({ mutationKey: publishCommentKey(viewerId, postId), exact: true }) > 0
  return (
    <>
      <form
        className={s.form}
        data-expanded={expanded}
        aria-busy={publishing}
        aria-label={parentCommentId ? "Reply form" : "Comment form"}
        onSubmit={(event) => {
          event.preventDefault()
          if (
            !isCommentValid(text) ||
            cache.isMutating({ mutationKey: publishCommentKey(viewerId, postId), exact: true })
          )
            return
          void publish
            .mutateAsync(text)
            .then(() => {
              setText("")
              onPublished?.()
            })
            .catch(() => {
              /* Keep the draft and expose the mutation error for retry. */
            })
        }}
      >
        <TextArea
          className={s.commentInput}
          rows={1}
          autoFocus={parentCommentId !== undefined}
          aria-label={parentCommentId ? "Add a reply" : "Add a comment"}
          placeholder={parentCommentId ? "Add an answer..." : "Add a comment..."}
          maxLength={COMMENT_MAX_LENGTH}
          value={text}
          onChange={(event) => setText(event.target.value.slice(0, COMMENT_MAX_LENGTH))}
          disabled={publishing}
          aria-invalid={publish.isError}
          aria-describedby={publish.isError ? errorId : undefined}
        />
        <Button type="submit" variant="ghost" disabled={!isCommentValid(text) || publishing}>
          Publish
        </Button>
      </form>
      {publish.isError && (
        <p id={errorId} role="alert" className={s.error}>
          {publish.error.message}
        </p>
      )}
    </>
  )
}
