"use client"

import * as Avatar from "@radix-ui/react-avatar"
import { Icon } from "@/shared/ui/Icon"
import clsx from "clsx"
import s from "./PostModal.module.css"
import { PostActions } from "@/widgets/post-actions/ui/PostActions"
import type { EditPostData } from "@/features/posts/edit-post/model/edit-post.types"
import { PublicationFollowMenu } from "@/features/follow-user/ui/FollowMenu"

type PostHeaderProps = {
  authorName: string
  authorAvatar?: string
  isPostOwner: boolean
  editData?: EditPostData
  postId: string
  authorId: string
  viewerId?: string | null
  onEditSuccess: () => void
  onDeleteSuccess: () => void
}

export const PostHeader = ({
  authorName,
  authorAvatar,
  isPostOwner,
  editData,
  postId,
  authorId,
  viewerId,
  onEditSuccess,
  onDeleteSuccess,
}: PostHeaderProps) => {
  return (
    <div className={s.user}>
      <div className={s.userInfo}>
        <Avatar.Root className={s.avatarRoot}>
          <Avatar.Image src={authorAvatar} alt={authorName} className={s.avatarImage} />
          <Avatar.Fallback className={s.avatarFallback}>
            <Icon name="person-outline" />
          </Avatar.Fallback>
        </Avatar.Root>
        <span className={clsx("h3", s.userName)}>{authorName}</span>
      </div>

      {editData && (
        <PostActions
          postId={postId}
          isOwner={isPostOwner}
          editData={editData}
          triggerClassName={s.actionsTrigger}
          align="end"
          onEditSuccess={onEditSuccess}
          onDeleteSuccess={onDeleteSuccess}
        />
      )}
      {!editData && viewerId && <PublicationFollowMenu authorId={authorId} viewerId={viewerId} postId={postId} />}
    </div>
  )
}
