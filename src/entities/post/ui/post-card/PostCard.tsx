"use client"

import { memo, useMemo, useState } from "react"
import Image from "next/image"
import { formatDistanceToNow } from "date-fns"
import clsx from "clsx"
import { PostMedia } from "@/entities/post/ui/post-card/PostMedia"
import s from "./PostCard.module.css"
import { useRouter } from "next/navigation"
import { PostItem } from "@/entities/post/model/post.types"

export type PostCardProps = {
  post: PostItem
  onPostClick?: (postId: string) => void
  variant?: "feed" | "profile" | "grid"
  showAuthor?: boolean
  showDescription?: boolean
}

export const PostCard = memo(function PostCard({
  post,
  onPostClick,
  variant = "feed",
  showAuthor = true,
  showDescription = true,
}: PostCardProps) {
  const navigate = useRouter()
  const [isExpanded, setIsExpanded] = useState(false)

  const imagesList = post.images || []

  const handlePostClick = () => {
    onPostClick?.(post.id)
  }

  const handleProfileClick = (e: React.MouseEvent) => {
    e.stopPropagation()
    const targetId = post.owner?.id || post.ownerId

    if (!targetId) return

    navigate.push(`/profile/${targetId}`)
  }

  const TEXT_LIMIT = 90
  const isLongText = (post.description?.length ?? 0) > TEXT_LIMIT

  const formattedTime = useMemo(
    () =>
      post.createdAt ? formatDistanceToNow(new Date(post.createdAt), { addSuffix: true }).replace("about ", "") : "",
    [post.createdAt],
  )

  const renderDescription = () => {
    const description = post.description || ""

    if (!showDescription) return null

    if (!isLongText) return <p className="regular_text 14">{description}</p>

    if (isExpanded) {
      return (
        <p className="regular_text 14">
          {description}{" "}
          <button
            onClick={(e) => {
              e.stopPropagation()
              setIsExpanded(false)
            }}
            className={s.toggle_text_btn}
          >
            <span className="regular_link">Hide</span>
          </button>
        </p>
      )
    }

    return (
      <p className="regular_text 14">
        {description.slice(0, TEXT_LIMIT)}...{" "}
        <button
          onClick={(e) => {
            e.stopPropagation()
            setIsExpanded(true)
          }}
          className={s.toggle_text_btn}
        >
          <span className="regular_link">Show more</span>
        </button>
      </p>
    )
  }

  if (variant === "grid" || variant === "profile") {
    const image = imagesList[0]
    if (!image?.url) {
      return <div className={clsx(s.card, s.emptyCard)}>No image</div>
    }

    return (
      <div
        className={clsx(s.card, s.gridCard)}
        role="button"
        tabIndex={0}
        onClick={handlePostClick}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault()
            handlePostClick()
          }
        }}
      >
        <div className={s.imageWrapper}>
          <Image
            src={image.url}
            alt={post.description ?? "Post image"}
            fill
            priority
            sizes="(max-width:768px) 100vw, 50vw"
            className={s.image}
          />
        </div>
      </div>
    )
  }

  // Вариант для ленты (полный вид)
  return (
    <article
      className={s.card}
      onClick={handlePostClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault()
          handlePostClick()
        }
      }}
    >
      <PostMedia images={imagesList} onOpen={handlePostClick} />

      <div className={s.info_side}>
        {showAuthor && (
          <div className={s.profile_header} onClick={handleProfileClick}>
            <div className={s.avatar_wrapper}>
              {post.owner?.avatarUrl ? (
                <Image src={post.owner.avatarUrl} alt="avatar" className={s.avatar} width={40} height={40} />
              ) : (
                <div className={s.avatar_placeholder} />
              )}
            </div>
            <span className="h3">{post.owner?.username || "UserName"}</span>
          </div>
        )}

        <span className={s.time_stamp}>{formattedTime}</span>

        {renderDescription()}
      </div>
    </article>
  )
})

PostCard.displayName = "PostCard"
