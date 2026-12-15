"use client"

import { useMemo } from "react"
import { Button } from "@/shared/ui"
import { uniqueBy } from "@/shared/lib/pagination/cursor"
import { useFeedPosts } from "@/entities/post/api/use-feed-posts"
import { Spinner } from "@radix-ui/themes"
import { useInfiniteScroll } from "@/shared/lib/hooks"
import s from "./PostFeed.module.css"
import { SchemaPostResponseDto } from "@/shared/api/schema"
import { PostCard } from "@/entities/post/ui"

type PostFeedProps = {
  userId: string
  isOwner: boolean
  pageSize?: number
  handlePostClick?: (postId: string) => void
}

export const PostFeed = ({ userId, isOwner, pageSize = 8, handlePostClick }: PostFeedProps) => {
  const feedQuery = useFeedPosts({
    pageSize,
    userId,
  })

  const { data, fetchNextPage, hasNextPage, isFetchingNextPage, isLoading, isError } = feedQuery

  const { ref } = useInfiniteScroll({
    fetchNextPage: () => {
      if (!feedQuery.isFetching) void fetchNextPage({ cancelRefetch: false })
    },
    hasNextPage: hasNextPage && !isError,
    isFetchingNextPage: feedQuery.isFetching,
    rootMargin: "0px 0px 30px 0px",
    threshold: 0.1,
  })

  const posts = useMemo(
    () => uniqueBy(data?.pages.flatMap((page) => page.posts ?? []) ?? [], (post) => post.id),
    [data?.pages],
  )

  if (isLoading) {
    return <PostFeedSkeleton count={8} />
  }

  if (isError && !data) {
    return (
      <div className={s.error}>
        <p className="h3">Failed to load posts</p>
        <Button type="button" disabled={feedQuery.isFetching} onClick={() => void feedQuery.refetch()}>
          Retry
        </Button>
      </div>
    )
  }

  if (posts.length === 0) {
    return (
      <div className={s.empty}>
        <p className="h3">No publications yet</p>
      </div>
    )
  }

  return (
    <div className={s.feed}>
      <div className={s.gridContainer}>
        {posts.map((post: SchemaPostResponseDto) => (
          <PostCard
            key={post.id}
            post={post}
            onPostClick={handlePostClick}
            variant="grid"
            showAuthor={false}
            showDescription={false}
          />
        ))}
      </div>

      {isError && (
        <div role="alert">
          <p>Failed to load posts.</p>
          <Button
            type="button"
            disabled={feedQuery.isFetching}
            onClick={() => {
              if (feedQuery.isFetchNextPageError) void fetchNextPage({ cancelRefetch: false })
              else void feedQuery.refetch()
            }}
          >
            Retry
          </Button>
        </div>
      )}
      {hasNextPage && !isError && (
        <Button
          type="button"
          variant="ghost"
          disabled={feedQuery.isFetching}
          onClick={() => void fetchNextPage({ cancelRefetch: false })}
        >
          Load more publications
        </Button>
      )}
      <div ref={ref} className={s.loadingTrigger}>
        {isFetchingNextPage && (
          <div className={s.loadingMore}>
            <Spinner size="1" />
            <span>Loading more posts...</span>
          </div>
        )}

        {!hasNextPage && !isFetchingNextPage && posts.length > 0 && (
          <p className={s.endMessage}>All publications loaded</p>
        )}
      </div>
    </div>
  )
}

function PostFeedSkeleton({ count }: { count: number }) {
  return (
    <div className={`${s.gridContainer} ${s.skeletonGrid}`}>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className={s.skeleton} />
      ))}
    </div>
  )
}
