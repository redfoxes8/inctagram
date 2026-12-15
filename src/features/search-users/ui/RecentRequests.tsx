"use client"

import { useProfileQuery } from "@/entities/user/api/use-profile"
import type { RecentSearchUser } from "@/features/search-users/model/recent-searches"
import { SearchUserLink } from "./SearchUserLink"
import s from "./SearchUsers.module.css"

function RecentUser({ user, onVisit }: { user: RecentSearchUser; onVisit: (user: RecentSearchUser) => void }) {
  const { data: profile } = useProfileQuery({ userId: user.userId })
  const name = [profile?.firstName, profile?.lastName]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" ")
  const currentUser = profile
    ? { userId: user.userId, username: profile.username, avatarUrl: profile.avatarUrl ?? null }
    : user
  return <SearchUserLink user={currentUser} name={name} onVisit={onVisit} />
}

export function RecentRequests({
  users,
  onVisit,
}: {
  users: readonly RecentSearchUser[]
  onVisit: (user: RecentSearchUser) => void
}) {
  return (
    <section className={s.history} aria-labelledby="recent-requests-title">
      <h2 id="recent-requests-title" className="bold_text_16">
        Recent requests
      </h2>
      {users.length ? (
        <ul className={`${s.list} ${s.historyList}`} aria-label="Recent requests">
          {users.map((user) => (
            <li key={user.userId}>
              <RecentUser user={user} onVisit={onVisit} />
            </li>
          ))}
        </ul>
      ) : (
        <div className={s.emptyHistory}>
          <p className="bold_text_14">Oops! This place looks empty!</p>
          <p className="small_text">No recent requests</p>
        </div>
      )}
    </section>
  )
}
