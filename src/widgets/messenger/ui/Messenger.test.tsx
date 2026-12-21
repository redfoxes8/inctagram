import { renderToStaticMarkup } from "react-dom/server"
import type { ComponentProps } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { Messenger } from "@/widgets/messenger/ui/Messenger"
import { emptyChat, type Conversation, type Message, type MessengerState } from "@/entities/messenger/model/types"
import s from "./Messenger.module.css"

const h = vi.hoisted(() => ({ state: null as unknown as MessengerState, params: "", client: { userId: "A" } }))
vi.mock("@/entities/messenger/model/context", () => ({
  useMessengerClient: () => h.client,
  useMessengerState: () => h.state,
}))
vi.mock("@/features/auth/api/use-me", () => ({ useMeQuery: () => ({ data: { userId: h.client.userId } }) }))
vi.mock("@/features/search-users/api/search-users", () => ({ useSearchUsers: () => ({}) }))
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(h.params),
  useRouter: () => ({ replace: vi.fn() }),
}))
vi.mock("next/link", () => ({ default: ({ children, ...props }: ComponentProps<"a">) => <a {...props}>{children}</a> }))

const message = (id: string, senderId = "B", text = "Message text"): Message => ({
  id,
  senderId,
  text,
  conversationId: "chat",
  clientMessageId: `key-${id}`,
  seq: id,
  createdAt: new Date(2026, 11, 21, 17, 33).toISOString(),
})
const conversation = (id = "chat"): Conversation => ({
  id,
  peer: { userId: "B", username: "fixture_peer", avatarUrl: null, state: "ACTIVE" },
  lastSeq: "1",
  lastActivityAt: new Date(2026, 11, 21, 17, 33).toISOString(),
  lastMessage: message("1", "A", "My latest message"),
})
function state(messages: Message[] = []): MessengerState {
  return {
    status: "ready",
    conversations: [conversation()],
    chats: { chat: { ...emptyChat(), initialized: true, messages } },
    pending: [],
    nextCursor: null,
    listing: false,
    listed: true,
  }
}
function render() {
  return renderToStaticMarkup(<Messenger />)
}
beforeEach(() => {
  h.client.userId = "A"
  h.state = state()
  h.params = ""
})

describe("Messenger visual states (server-rendered UI)", () => {
  it("shows the centered chooser, list preview and timestamp without a peer header or composer", () => {
    const html = render()
    expect(html).toContain("Choose who you would like to talk to")
    expect(html).toContain("You: My latest message")
    expect(html).toContain('aria-label="Conversations"')
    expect(html).toContain("<time")
    expect(html).not.toContain("<textarea")
    expect(html).not.toContain("<header")
  })
  it("keeps an opened empty chat visually blank, with its peer header and bottom composer", () => {
    h.params = "conversation=chat"
    h.state.conversations[0] = { ...conversation(), lastSeq: "0", lastMessage: null }
    const html = render()
    expect(html).toContain("<header")
    expect(html).toContain("fixture_peer")
    expect(html).toContain('aria-label="Back to conversations"')
    expect(html).toContain('rows="1"')
    expect(html).toContain(`class="${s.srOnly}">No messages yet.`)
    expect(html).not.toContain("data-message-id")
    expect(html).toMatch(/<button(?=[^>]*type="submit")(?=[^>]*disabled)[^>]*>/)
  })
  it("shows peer avatars only on incoming bubbles and puts the clock inside each bubble", () => {
    h.params = "conversation=chat"
    h.state = state([message("1"), message("2", "A")])
    const html = render()
    expect(html.match(/data-message-id=/g)).toHaveLength(2)
    expect(html.split(s.messageAvatar!)).toHaveLength(2)
    const history = html.slice(html.indexOf('aria-label="Message history"'))
    expect(history.match(/>17:33<\/time>/g)).toHaveLength(2)
    expect(html).toContain('data-message-id="1" data-direction="incoming"')
    expect(html).toContain('data-message-id="2" data-direction="outgoing"')
    expect(html).not.toContain("mic-outline")
    expect(html).not.toContain("done-all-outline")
  })
  it("renders the same persisted messages in opposite directions for the two participants", () => {
    const saved = [message("1", "A", "From A"), message("2", "B", "From B")]
    h.params = "conversation=chat"
    h.state = state(saved)
    const first = render()
    expect(first).toContain('data-message-id="1" data-direction="outgoing"')
    expect(first).toContain('data-message-id="2" data-direction="incoming"')

    h.client.userId = "B"
    h.state.conversations[0] = {
      ...conversation(),
      peer: { userId: "A", username: "first_user", avatarUrl: null, state: "ACTIVE" },
      lastMessage: saved[1]!,
    }
    const second = render()
    expect(second).toContain('data-message-id="1" data-direction="incoming"')
    expect(second).toContain('data-message-id="2" data-direction="outgoing"')
    expect(second).toContain("You: From B")
    expect(second.split(s.messageAvatar!)).toHaveLength(2)
  })
  it("preserves long, unbroken and multiline messages and renders markup as plain text", () => {
    h.params = "conversation=chat"
    const text = "x".repeat(1950) + "\n<script>alert(1)</script>"
    h.state = state([message("1", "B", text)])
    const html = render()
    expect(html).toContain("x".repeat(1950))
    expect(html).toContain("\n&lt;script&gt;alert(1)&lt;/script&gt;")
    expect(html).not.toContain("<script>")
  })
  it("keeps send validation, pending state and a later draft when the composer is restyled", () => {
    h.params = "conversation=chat"
    h.state.chats.chat!.draft = "   "
    expect(render()).toMatch(/<button(?=[^>]*type="submit")(?=[^>]*disabled)[^>]*>/)
    h.state.chats.chat!.draft = "A new draft"
    expect(render()).not.toMatch(/<button(?=[^>]*type="submit")(?=[^>]*disabled)[^>]*>/)
    h.state.pending = [
      {
        conversationId: "chat",
        peerUserId: "B",
        senderId: "A",
        clientMessageId: "pending-key",
        text: "Previous message",
        revision: 1,
        status: "uncertain",
        error: "Timeout",
      },
    ]
    const html = render()
    expect(html).toContain("A new draft</textarea>")
    expect(html).toContain("Retry same message")
    expect(html).toMatch(/<button(?=[^>]*type="submit")(?=[^>]*disabled)[^>]*>/)
  })
})
