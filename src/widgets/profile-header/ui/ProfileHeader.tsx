"use client"

import { useRouter } from "next/navigation"
import { FollowButton } from "@/features/follow-user/ui/FollowButton"
import { useMeQuery } from "@/features/auth/api/use-me"
import * as Avatar from "@radix-ui/react-avatar"
import clsx from "clsx"

import { Button } from "@/shared/ui"
import { Icon } from "@/shared/ui/Icon"

import s from "./ProfileHeader.module.css"
import { ProfileResponse } from "@/entities/user/model/profile.type"

type ProfileHeaderProps = {
  user: ProfileResponse
  isOwner: boolean
}

export const ProfileHeader = ({ user, isOwner }: ProfileHeaderProps) => {
  const router = useRouter()
  const { data: me } = useMeQuery()

  const stats = {
    following: user.followingCount ?? 0,
    followers: user.followersCount ?? 0,
    publications: user.postsCount ?? 0,
  }

  const handleSettingsClick = () => {
    router.push("/settings?part=info")
  }

  return (
    <div className={s.container}>
      <div className={s.userBlock}>
        <Avatar.Root className={s.avatarRoot}>
          <Avatar.Image src={user.avatarUrl || undefined} alt={user.username} className={s.avatarImage} />

          <Avatar.Fallback className={s.avatarFallback} delayMs={600}>
            <Icon name="person-outline" />
          </Avatar.Fallback>
        </Avatar.Root>

        <span className={clsx(s.mobileUserName, "bold_text_16")}>{user.username}</span>
      </div>

      <div className={s.userInfo}>
        <div className={s.user}>
          <div className={s.userNameBlock}>
            <h1 className="h1">{user.username}</h1>

            {user.accountType === "BUSINESS" && (
              <div className={s.verifiedBadge}>
                <Icon name="done-all-outline" className={s.verifiedIcon} />
              </div>
            )}
          </div>

          {me && !isOwner && typeof user.isFollowing === "boolean" && (
            <div className={s.followAction}>
              <FollowButton userId={user.id} isFollowing={user.isFollowing} />
            </div>
          )}
          {isOwner && (
            <Button type="button" variant="secondary" className="h3" onClick={handleSettingsClick}>
              Profile Settings
            </Button>
          )}
          {me && !isOwner && me.userId !== user.id && (
            <Button
              type="button"
              variant="secondary"
              onClick={() => router.push(`/messenger?peer=${encodeURIComponent(user.id)}`)}
            >
              Send message
            </Button>
          )}
        </div>

        <div className={s.statisticsBlock}>
          <div className={s.stat}>
            <span className="bold_text_14">{stats.following}</span>
            <span className="regular_text_14">Following</span>
          </div>

          <div className={s.stat}>
            <span className="bold_text_14">{stats.followers}</span>
            <span className="regular_text_14">Followers</span>
          </div>

          <div className={s.stat}>
            <span className="bold_text_14">{stats.publications}</span>
            <span className="regular_text_14">Publications</span>
          </div>
        </div>

        {user.aboutMe && <p className={s.aboutMe}>{user.aboutMe}</p>}
      </div>
    </div>
  )
}
