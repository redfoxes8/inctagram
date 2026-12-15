"use client"

import { useCallback, useEffect } from "react"
import { useRouter, usePathname, useSearchParams } from "next/navigation"
import { ProfileHeader } from "@/widgets/profile-header"
import { PostFeed } from "@/widgets/post-feed"
import { PostModal } from "@/widgets/post-modal/ui"
import { useMeQuery } from "@/features/auth/api/use-me"
import { useProfileQuery } from "@/entities/user/api/use-profile"
import { ProfileResponse } from "@/entities/user/model/profile.type"
import s from "./ProfilePage.module.css"
import { PostItem } from "@/entities/post/model/post.types"
import { revalidateFeed, revalidateProfile } from "@/shared/api/actions"
import { queryClient } from "@/shared/api/query-client"
import { getProfileSettingsQueryKey } from "@/features/profile-settings/api/profile-settings-api"

export type ProfilePageProps = {
  userId: string
  postId?: string
  serverProfile: ProfileResponse
  serverPost?: PostItem | null
}

export const ProfilePage = ({
  userId: propUserId,
  postId: initialPostId,
  serverProfile,
  serverPost,
}: ProfilePageProps) => {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()

  const { data: me } = useMeQuery()

  const profileQuery = useProfileQuery({
    userId: propUserId,
    initialData: serverProfile,
  })

  const { data: profile, refetch } = profileQuery
  // A server-rendered guest profile has no follow state. Refresh when auth resolves.
  useEffect(() => {
    if (me?.userId) void refetch()
  }, [me?.userId, refetch])

  const isOwner = Boolean(me?.userId && propUserId && me.userId === propUserId)

  const selectedPostId = searchParams.get("postId") || initialPostId || undefined

  const handlePostClick = useCallback(
    (postId: string) => {
      router.push(`${pathname}?postId=${postId}`, { scroll: false })
    },
    [pathname, router],
  )

  const handlePostModalClose = useCallback(() => {
    router.push(pathname, { scroll: false })
  }, [pathname, router])

  const handlePostUpdate = useCallback(async () => {
    await revalidateProfile(propUserId)
    await revalidateFeed()

    await queryClient.invalidateQueries({
      queryKey: ["posts"],
      refetchType: "all",
    })
    await queryClient.invalidateQueries({
      queryKey: getProfileSettingsQueryKey(propUserId),
      refetchType: "all",
    })

    router.refresh()
  }, [propUserId, router])

  if (!profile) {
    return (
      <div className={s.userNotFound}>
        <h3 className="h3">Профиль не найден</h3>
        <p>Не удалось получить данные для ID: {propUserId}</p>
      </div>
    )
  }

  return (
    <div className={s.container}>
      {profileQuery.isError && (
        <div role="alert">
          <p>Could not refresh profile.</p>
          <button type="button" disabled={profileQuery.isFetching} onClick={() => void refetch()}>
            Retry
          </button>
        </div>
      )}
      <ProfileHeader user={profile} isOwner={isOwner} />
      <PostFeed userId={propUserId} isOwner={isOwner} pageSize={8} handlePostClick={handlePostClick} />

      {selectedPostId && (
        <PostModal
          postId={selectedPostId}
          initialPost={serverPost}
          isOpen={!!selectedPostId}
          onClose={handlePostModalClose}
          currentUser={me}
          authorProfile={profile}
          onEditSuccess={handlePostUpdate}
          onDeleteSuccess={handlePostUpdate}
        />
      )}
    </div>
  )
}
