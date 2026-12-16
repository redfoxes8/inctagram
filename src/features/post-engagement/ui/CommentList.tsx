"use client"

import { useId, useRef, useState } from "react"
import Link from "next/link"
import * as Avatar from "@radix-ui/react-avatar"
import { Icon } from "@/shared/ui/Icon"
import { formatCommentDate } from "@/shared/lib/utils/dateFormatters"
import type { CommentThread } from "@/features/post-engagement/model/comment"
import { CommentComposer } from "./CommentComposer"
import { CommentLikeButton } from "./CommentLikeButton"
import s from "./PostEngagement.module.css"

type ThreadProps = {
  node: CommentThread
  viewerId: string
  replyingTo: string | null
  onAnswer: (id: string | null) => void
}

function Thread({ node, viewerId, replyingTo, onAnswer }: ThreadProps) {
  const { comment, replies } = node
  const formId = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const answering = replyingTo === comment.id
  const authorName = comment.author.username ?? "User"
  const closeAnswer = () => {
    onAnswer(null)
    trigger.current?.focus({ preventScroll: true })
  }
  return (
    <li className={s.thread} data-comment-id={comment.id} data-parent-comment-id={comment.parentCommentId ?? undefined}>
      <div className={s.comment} data-comment-row={comment.id}>
        <Link href={`/profile/${comment.author.userId}`} aria-label={`${authorName} profile`}>
          <Avatar.Root className={s.avatar}>
            <Avatar.Image src={comment.author.avatarUrl ?? undefined} alt="" />
            <Avatar.Fallback>
              <Icon name="person-outline" />
            </Avatar.Fallback>
          </Avatar.Root>
        </Link>
        <div className={s.commentBody}>
          <p>
            <Link href={`/profile/${comment.author.userId}`} className="bold_text_14">
              {authorName}
            </Link>{" "}
            {comment.text}
          </p>
          <div className={s.commentMeta}>
            <time dateTime={comment.createdAt} className={s.commentDate}>
              {formatCommentDate(comment.createdAt)}
            </time>
            <button
              ref={trigger}
              type="button"
              className={s.answerButton}
              aria-expanded={answering}
              aria-controls={answering ? formId : undefined}
              onClick={() => onAnswer(answering ? null : comment.id)}
            >
              Answer
            </button>
            {comment.likesCount > 0 && (
              <span className={s.commentDate} aria-label="Comment likes">
                Like: {comment.likesCount}
              </span>
            )}
          </div>
        </div>
        <CommentLikeButton comment={comment} viewerId={viewerId} />
        {answering && (
          <div id={formId} className={s.replyEditor}>
            <div className={s.replyHeading}>
              <span>Reply to {authorName}</span>
              <button type="button" className={s.answerButton} onClick={closeAnswer} aria-label="Cancel reply">
                Cancel
              </button>
            </div>
            <CommentComposer
              postId={comment.postId}
              viewerId={viewerId}
              parentCommentId={comment.id}
              onPublished={closeAnswer}
            />
          </div>
        )}
      </div>
      {replies.length > 0 && (
        <ul className={s.replies} aria-label={`Replies to ${authorName}`}>
          {replies.map((node) => (
            <Thread key={node.comment.id} node={node} viewerId={viewerId} replyingTo={replyingTo} onAnswer={onAnswer} />
          ))}
        </ul>
      )}
    </li>
  )
}

export function CommentList({
  threads,
  unresolved,
  viewerId,
}: {
  threads: CommentThread[]
  unresolved: CommentThread[]
  viewerId: string
}) {
  const [replyingTo, setReplyingTo] = useState<string | null>(null)
  return (
    <>
      <ul aria-label="Comments">
        {threads.map((node) => (
          <Thread
            key={node.comment.id}
            node={node}
            viewerId={viewerId}
            replyingTo={replyingTo}
            onAnswer={setReplyingTo}
          />
        ))}
      </ul>
      {unresolved.length > 0 && (
        <>
          <p className={s.commentDate} role="status">
            The parent comments of these replies are unavailable.
          </p>
          <ul aria-label="Replies with unavailable parents">
            {unresolved.map((node) => (
              <Thread
                key={node.comment.id}
                node={node}
                viewerId={viewerId}
                replyingTo={replyingTo}
                onAnswer={setReplyingTo}
              />
            ))}
          </ul>
        </>
      )}
    </>
  )
}
