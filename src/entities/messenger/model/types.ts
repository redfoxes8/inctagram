export type Message = {
  id: string
  conversationId: string
  senderId: string
  clientMessageId: string
  seq: string
  text: string
  createdAt: string
}

export type MessageCreated = { eventId: string; conversationId: string; message: Message }

export function isOwnMessage(message: Pick<Message, "senderId">, currentUserId: string): boolean {
  return message.senderId === currentUserId
}

export type Conversation = {
  id: string
  peer: {
    userId: string
    username: string | null
    avatarUrl: string | null
    state: "ACTIVE" | "BLOCKED" | "DELETED" | "UNAVAILABLE"
  }
  lastSeq: string
  lastActivityAt: string
  lastMessage: Message | null
}

export type HistoryPage = {
  items: Message[]
  latestSeq: string
  throughSeq: string
  nextBeforeSeq: string | null
  nextAfterSeq: string | null
}
export type ErrorCode = "BAD_REQUEST" | "UNAUTHORIZED" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT" | "SERVICE_UNAVAILABLE"
export type Ack<T> = { ok: true; data: T } | { ok: false; error: { code: ErrorCode; message: string } }
export type Pending = {
  conversationId: string
  peerUserId: string
  senderId: string
  clientMessageId: string
  text: string
  revision: number
  status: "sending" | "uncertain" | "failed"
  error?: string
}
export type Chat = {
  messages: Message[]
  continuousSeq: string
  initialized: boolean
  loading: boolean
  nextBeforeSeq: string | null
  error?: string
  draft: string
  revision: number
}
export type MessengerState = {
  status: "connecting" | "ready" | "reconnecting" | "unauthorized" | "offline"
  conversations: Conversation[]
  chats: Record<string, Chat>
  pending: Pending[]
  nextCursor: string | null
  listing: boolean
  listed: boolean
  error?: string
}

export const emptyChat = (): Chat => ({
  messages: [],
  continuousSeq: "0",
  initialized: false,
  loading: false,
  nextBeforeSeq: null,
  draft: "",
  revision: 0,
})

export function validText(text: string): boolean {
  if (!text.trim() || Array.from(text).length > 2000 || text.includes("\0")) return false
  // Iterating code points leaves only unpaired surrogates in this range.
  return !Array.from(text).some((point) => {
    const code = point.codePointAt(0)!
    return code >= 0xd800 && code <= 0xdfff
  })
}

export function mergeMessages(current: Message[], incoming: Message[]): Message[] {
  return [...new Map([...current, ...incoming].map((message) => [message.id, message])).values()].sort((a, b) =>
    BigInt(a.seq) < BigInt(b.seq) ? -1 : BigInt(a.seq) > BigInt(b.seq) ? 1 : a.id.localeCompare(b.id),
  )
}

export function advanceSeq(position: string, messages: Message[]): string {
  let seq = BigInt(position)
  for (const message of messages) {
    if (BigInt(message.seq) === seq + BigInt(1)) seq += BigInt(1)
  }
  return seq.toString()
}

export function pendingMatches(
  pending: Pending,
  message: Pick<Message, "conversationId" | "senderId" | "clientMessageId">,
): boolean {
  return (
    pending.conversationId === message.conversationId &&
    pending.senderId === message.senderId &&
    pending.clientMessageId === message.clientMessageId
  )
}

export function visibleConversations(conversations: Conversation[]): Conversation[] {
  return conversations.filter((conversation) => BigInt(conversation.lastSeq) > BigInt(0))
}
