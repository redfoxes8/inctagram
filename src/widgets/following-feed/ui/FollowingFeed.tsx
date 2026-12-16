"use client"

import { useFollowingFeed } from "@/entities/post/api/use-following-feed"
import Link from "next/link"
import { uniqueBy } from "@/shared/lib/pagination/cursor"
import { useInfiniteScroll } from "@/shared/lib/hooks"
import { Button } from "@/shared/ui"
import { FollowingPostCard } from "./FollowingPostCard"
import s from "./FollowingFeed.module.css"

export function FollowingFeed({
  viewerId,
  onPostClick,
}: {
  viewerId: string
  onPostClick: (postId: string, trigger?: HTMLElement) => void
}) {
  const query = useFollowingFeed(viewerId)
  const posts = uniqueBy(query.data?.pages.flatMap((page) => page.posts) ?? [], (post) => post.id)
  const loadMore = () => {
    if (query.hasNextPage && !query.isFetching) void query.fetchNextPage({ cancelRefetch: false })
  }
  const { ref } = useInfiniteScroll({
    fetchNextPage: loadMore,
    hasNextPage: Boolean(query.hasNextPage) && !query.isError,
    isFetchingNextPage: query.isFetching,
  })
  return (
    <section className={s.feed} aria-label="Following feed" aria-busy={query.isFetching}>
      {query.isLoading && (
        <div className={s.skeleton} role="status">
          Loading feed...
        </div>
      )}
      {query.isError && !query.data && (
        <div role="alert">
          <p>Could not load your feed.</p>
          <Button type="button" variant="outlined" disabled={query.isFetching} onClick={() => void query.refetch()}>
            Retry feed
          </Button>
        </div>
      )}
      {query.isSuccess && !posts.length && (
        <div className={s.empty}>
          <h1 className="h1">Your feed is empty</h1>
          <p>Follow people to see their publications here.</p>
          <Button asChild>
            <Link href="/search">Search users</Link>
          </Button>
        </div>
      )}
      {posts.map((post) => (
        <FollowingPostCard key={post.id} post={post} viewerId={viewerId} onPostClick={onPostClick} />
      ))}
      {query.isError && query.data && (
        <div role="alert">
          <p>Could not load more publications.</p>
          <Button type="button" variant="outlined" disabled={query.isFetching} onClick={loadMore}>
            Retry loading more
          </Button>
        </div>
      )}
      <div ref={ref} className={s.loadingTrigger}>
        {query.isFetchingNextPage && <p role="status">Loading more publications...</p>}
        {query.hasNextPage && !query.isError && (
          <Button type="button" variant="ghost" disabled={query.isFetching} onClick={loadMore}>
            Load more publications
          </Button>
        )}
        {!query.hasNextPage && posts.length > 0 && <p className="small_text">All publications loaded</p>}
      </div>
    </section>
  )
}
