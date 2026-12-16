"use client"

import Link from "next/link"
import * as Avatar from "@radix-ui/react-avatar"
import { formatDistanceToNow } from "date-fns"
import { PostMedia } from "@/entities/post/ui/post-card/PostMedia"
import { FollowMenu } from "@/features/follow-user/ui/FollowMenu"
import { PostEngagement } from "@/features/post-engagement/ui/PostEngagement"
import type { SchemaFollowingFeedPostDto } from "@/shared/api/schema"
import { Icon } from "@/shared/ui/Icon"
import s from "./FollowingFeed.module.css"

export function FollowingPostCard({
  post,
  viewerId,
  onPostClick,
}: {
  post: SchemaFollowingFeedPostDto
  viewerId: string
  onPostClick: (postId: string, trigger?: HTMLElement) => void
}) {
  const authorName = post.author.username ?? "View profile"
  const date = formatDistanceToNow(new Date(post.createdAt), { addSuffix: true }).replace("about ", "")
  return (
    <article
      className={s.card}
      data-post-id={post.id}
      data-author-id={post.ownerId}
      aria-label={`Publication by ${authorName}`}
    >
      <header className={s.header}>
        <Link href={`/profile/${post.author.userId}`} className={s.author}>
          <Avatar.Root className={s.avatar}>
            <Avatar.Image src={post.author.avatarUrl ?? undefined} alt="" className={s.avatarImage} />
            <Avatar.Fallback className={s.avatarFallback}>
              <Icon name="person-outline" />
            </Avatar.Fallback>
          </Avatar.Root>
          <span className={s.authorName}>{authorName}</span>
        </Link>
        <span className={s.dot} aria-hidden="true">
          ·
        </span>
        <time dateTime={post.createdAt} className={s.time}>
          {date}
        </time>
        <div className={s.menu}>
          <FollowMenu authorId={post.ownerId} viewerId={viewerId} postId={post.id} isFollowing={post.isFollowing} />
        </div>
      </header>
      <PostMedia images={post.images} onOpen={(trigger) => onPostClick(post.id, trigger)} className={s.media} />
      <PostEngagement
        postId={post.id}
        ownerId={post.ownerId}
        viewerId={viewerId}
        isLiked={post.isLiked}
        likesCount={post.likesCount}
        commentsCount={post.commentsCount}
        onOpenPost={(trigger) => onPostClick(post.id, trigger)}
      >
        {post.description && (
          <p className={s.caption}>
            <Link href={`/profile/${post.author.userId}`} className="bold_text_14">
              {authorName}
            </Link>{" "}
            {post.description}
          </p>
        )}
      </PostEngagement>
      <time dateTime={post.createdAt} className={s.mobileDate}>
        {date}
      </time>
    </article>
  )
}
