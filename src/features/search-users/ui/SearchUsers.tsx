"use client"

import { useEffect, useState } from "react"
import { useMeQuery } from "@/features/auth/api/use-me"
import { useSearchUsers } from "@/features/search-users/api/search-users"
import { useInfiniteScroll } from "@/shared/lib/hooks"
import { uniqueBy } from "@/shared/lib/pagination/cursor"
import { useRecentSearches } from "@/features/search-users/model/use-recent-searches"
import { SearchUserLink } from "./SearchUserLink"
import { RecentRequests } from "./RecentRequests"
import { Button, Input } from "@/shared/ui"
import { Icon } from "@/shared/ui/Icon"
import s from "./SearchUsers.module.css"

export function SearchUsers() {
  const { data: me } = useMeQuery()
  const history = useRecentSearches(me?.userId)
  const [input, setInput] = useState("")
  const [debounced, setDebounced] = useState("")
  const username = input.trim()
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(username), 350)
    return () => clearTimeout(timer)
  }, [username])
  // Changing the input immediately detaches the old query, cancelling its signal.
  const ready = username === debounced && Boolean(me)
  const query = useSearchUsers(ready ? debounced : "")
  const users = ready ? uniqueBy(query.data?.pages.flatMap((page) => page.items) ?? [], (user) => user.userId) : []
  const loadMore = () => {
    if (ready && !query.isFetching && query.hasNextPage) void query.fetchNextPage({ cancelRefetch: false })
  }
  const { ref } = useInfiniteScroll({
    fetchNextPage: loadMore,
    hasNextPage: ready && Boolean(query.hasNextPage) && !query.isError,
    isFetchingNextPage: query.isFetching,
  })

  if (!me) return null

  return (
    <section className={s.container} aria-labelledby="search-title">
      <h1 id="search-title" className="h1">
        Search
      </h1>
      <Input
        className={s.searchInput}
        id="username-search"
        aria-label="Search by username"
        type="search"
        placeholder="Search"
        autoComplete="off"
        maxLength={100}
        value={input}
        onChange={(event) => setInput(event.target.value)}
        leftIcon={<Icon name="search-outline" />}
      />
      {!username ? (
        <RecentRequests users={history.users} onVisit={history.remember} />
      ) : (
        <div className={s.results} aria-live="polite" aria-busy={!ready || query.isFetching}>
          {username && (!ready || query.isLoading) && <p role="status">Searching...</p>}
          <ul className={s.list} aria-label="Users">
            {users.map((user) => (
              <li key={user.userId}>
                <SearchUserLink user={user} onVisit={history.remember} />
              </li>
            ))}
          </ul>
          {ready && query.isError && (
            <div role="alert">
              <p>Could not load users. Please try again.</p>
              <Button
                type="button"
                variant="outlined"
                disabled={query.isFetching}
                onClick={() => (query.isFetchNextPageError ? loadMore() : void query.refetch())}
              >
                Retry
              </Button>
            </div>
          )}
          <div ref={ref}>
            {query.isFetchingNextPage && <p role="status">Loading more users...</p>}
            {ready && query.hasNextPage && !query.isError && (
              <Button type="button" variant="ghost" disabled={query.isFetching} onClick={loadMore}>
                Load more users
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
