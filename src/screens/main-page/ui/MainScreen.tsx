"use client"

import { Suspense, useCallback, useMemo, useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { PostModal } from "@/widgets/post-modal/ui"
import { useMeQuery } from "@/features/auth/api/use-me"
import { revalidateAllPosts } from "@/shared/api/actions"
import { queryClient } from "@/shared/api/query-client"
import s from "./MainScreen.module.css"
import type { PostItem, UsersCountResponse } from "@/entities/post/model/post.types"
import { PostCard } from "@/entities/post/ui"
import { FollowingFeed } from "@/widgets/following-feed/ui/FollowingFeed"

type MainScreenProps = {
  totalUsers: UsersCountResponse
  serverPosts: PostItem[]
}

function MainContent({ totalUsers, serverPosts }: MainScreenProps) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { data: currentUser, isLoading: isAuthLoading } = useMeQuery()

  const [selectedPostId, setSelectedPostId] = useState<string | null | undefined>()
  const [returnFocusTo, setReturnFocusTo] = useState<HTMLElement | null>(null)
  const feedScrollPosition = useRef<{ x: number; y: number } | null>(null)
  const postId = selectedPostId === undefined ? searchParams.get("postId") : selectedPostId

  const initialPost = useMemo(() => {
    if (!postId) return null
    const found = serverPosts.find((post) => post.id === postId)
    return found || null
  }, [postId, serverPosts])
  const handlePostClick = useCallback((postId: string, trigger?: HTMLElement) => {
    setReturnFocusTo(trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null))
    feedScrollPosition.current = { x: window.scrollX, y: window.scrollY }
    setSelectedPostId(postId)
  }, [])

  const handleCloseModal = useCallback(() => {
    setSelectedPostId(null)
    if (searchParams.has("postId")) {
      const params = new URLSearchParams(searchParams.toString())
      params.delete("postId")
      router.replace(params.size ? `/?${params}` : "/", { scroll: false })
    }
  }, [router, searchParams])

  const handlePostChanged = useCallback(
    async (ownerId?: string) => {
      await revalidateAllPosts(ownerId)
      router.refresh()

      await queryClient.invalidateQueries({ queryKey: ["posts"], refetchType: "all" })
      await queryClient.invalidateQueries({ queryKey: ["post"], refetchType: "all" })

      if (ownerId) {
        await queryClient.invalidateQueries({ queryKey: ["profile", ownerId], refetchType: "all" })
      }
    },
    [router],
  )

  const digits = String(totalUsers.totalCount).padStart(6, "0").split("")

  const modal = postId && (
    <PostModal
      postId={postId}
      isOpen
      onClose={handleCloseModal}
      currentUser={currentUser}
      initialPost={initialPost}
      returnFocusTo={returnFocusTo}
      onFocusRestored={() => {
        if (feedScrollPosition.current) window.scrollTo(feedScrollPosition.current.x, feedScrollPosition.current.y)
      }}
      onEditSuccess={handlePostChanged}
      onDeleteSuccess={handlePostChanged}
    />
  )

  if (isAuthLoading) return <p role="status">Loading feed...</p>
  if (currentUser?.userId)
    return (
      <>
        <FollowingFeed viewerId={currentUser.userId} onPostClick={handlePostClick} />
        {modal}
      </>
    )

  return (
    <div className={s.wrapper}>
      <div className={s.head}>
        <span className="h2">Registered users: </span>
        <div className={s.counter}>
          {digits.map((digit, index) => (
            <div key={index} className={s.digitBox}>
              <span className="h2">{digit}</span>
            </div>
          ))}
        </div>
      </div>

      <div className={s.content}>
        {serverPosts.map((post) => (
          <PostCard
            key={post.id}
            post={post}
            onPostClick={handlePostClick}
            variant="feed"
            showAuthor={true}
            showDescription={true}
          />
        ))}
      </div>

      {modal}
    </div>
  )
}

export function MainScreen(props: MainScreenProps) {
  return (
    <Suspense fallback={<div className={s.loading}>Loading...</div>}>
      <MainContent {...props} />
    </Suspense>
  )
}
