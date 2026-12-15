"use client"

import Link from "next/link"
import * as Avatar from "@radix-ui/react-avatar"
import { PAGES } from "@/shared/config/pages.config"
import { Icon } from "@/shared/ui/Icon"
import type { RecentSearchUser } from "@/features/search-users/model/recent-searches"
import s from "./SearchUsers.module.css"

export function SearchUserLink({
  user,
  name,
  onVisit,
}: {
  user: RecentSearchUser
  name?: string
  onVisit: (user: RecentSearchUser) => void
}) {
  return (
    <Link href={PAGES.TO_PROFILE(encodeURIComponent(user.userId))} className={s.result} onClick={() => onVisit(user)}>
      <Avatar.Root className={s.avatar}>
        <Avatar.Image src={user.avatarUrl ?? undefined} alt="" className={s.avatarImage} />
        <Avatar.Fallback className={s.fallback}>
          <Icon name="person-outline" />
        </Avatar.Fallback>
      </Avatar.Root>
      <span className={s.userText}>
        <span className={`${s.username} bold_text_14`}>{user.username}</span>
        {name && <span className={`${s.fullName} regular_text_14`}>{name}</span>}
      </span>
    </Link>
  )
}
