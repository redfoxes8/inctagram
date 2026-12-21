import * as Avatar from "@radix-ui/react-avatar"
import { Icon } from "@/shared/ui/Icon"
import s from "./Messenger.module.css"

export function PeerAvatar({
  peer,
  className = "",
}: {
  peer: { username: string | null; avatarUrl: string | null }
  className?: string
}) {
  return (
    <Avatar.Root className={`${s.avatar} ${className}`}>
      <Avatar.Image src={peer.avatarUrl ?? undefined} className={s.avatarImage} alt="" />
      <Avatar.Fallback className={s.avatarFallback}>
        <Icon name="person-outline" />
      </Avatar.Fallback>
    </Avatar.Root>
  )
}
