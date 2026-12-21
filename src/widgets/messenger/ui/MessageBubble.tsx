import { isOwnMessage, type Conversation, type Message } from "@/entities/messenger/model/types"
import { formatMessageTime } from "@/widgets/messenger/lib/format-message-time"
import { PeerAvatar } from "@/widgets/messenger/ui/PeerAvatar"
import s from "./Messenger.module.css"

export function MessageBubble({
  message,
  currentUserId,
  peer,
}: {
  message: Message
  currentUserId: string
  peer?: Conversation["peer"]
}) {
  const outgoing = isOwnMessage(message, currentUserId)
  return (
    <li data-message-id={message.id} data-direction={outgoing ? "outgoing" : "incoming"} className={s.message}>
      {!outgoing && <PeerAvatar peer={peer ?? { username: null, avatarUrl: null }} className={s.messageAvatar} />}
      <div className={s.bubble}>
        <p>{message.text}</p>
        <time dateTime={message.createdAt} title={new Date(message.createdAt).toLocaleString()}>
          {formatMessageTime(message.createdAt)}
        </time>
      </div>
    </li>
  )
}
