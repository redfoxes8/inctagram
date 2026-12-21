import { afterEach, describe, expect, it, vi } from "vitest"
import type { Socket } from "socket.io-client"
import { MessengerClient } from "@/entities/messenger/api/messenger-client"
import {
  advanceSeq,
  emptyChat,
  isOwnMessage,
  mergeMessages,
  validText,
  visibleConversations,
  type Ack,
  type Conversation,
  type HistoryPage,
  type Message,
} from "@/entities/messenger/model/types"

const conversation = (id = "chat", peer = "B"): Conversation => ({
  id,
  peer: { userId: peer, username: peer, avatarUrl: null, state: "ACTIVE" },
  lastSeq: "0",
  lastActivityAt: "2026-12-20T10:00:00Z",
  lastMessage: null,
})
const message = (seq: string, extra: Partial<Message> = {}): Message => ({
  id: `m-${seq}`,
  conversationId: "chat",
  senderId: "A",
  clientMessageId: `key-${seq}`,
  seq,
  text: `text ${seq}`,
  createdAt: `2026-12-20T10:01:00Z`,
  ...extra,
})
const page = (items: Message[], extra: Partial<HistoryPage> = {}): HistoryPage => ({
  items,
  latestSeq: items.at(-1)?.seq ?? "0",
  throughSeq: items.at(-1)?.seq ?? "0",
  nextBeforeSeq: null,
  nextAfterSeq: null,
  ...extra,
})
const ok = <T>(data: T): Ack<T> => ({ ok: true, data })
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((a, b) => {
    resolve = a
    reject = b
  })
  return { promise, resolve, reject }
}
async function settle() {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

class FakeSocket {
  handlers = new Map<string, Set<(...args: never[]) => void>>()
  active = true
  auth: object = {}
  connect = vi.fn()
  disconnect = vi.fn()
  on(name: string, fn: (...args: never[]) => void) {
    const set = this.handlers.get(name) ?? new Set()
    set.add(fn)
    this.handlers.set(name, set)
  }
  off(name: string, fn: (...args: never[]) => void) {
    this.handlers.get(name)?.delete(fn)
  }
  fire(name: string, ...args: unknown[]) {
    this.handlers.get(name)?.forEach((fn) => fn(...(args as never[])))
  }
  timeout(ms: number) {
    expect(ms).toBe(10000)
    return this
  }
  emitWithAck = vi.fn(async (event: string, payload: Record<string, unknown>): Promise<unknown> => {
    if (event === "messenger.conversations.list")
      return ok({ items: [conversation(), conversation("other", "C")], nextCursor: null })
    if (event === "messenger.conversation.open")
      return ok({ conversation: conversation("chat", String(payload.peerUserId)) })
    if (event === "messenger.messages.list") return ok(page([]))
    if (event === "messenger.message.send")
      return ok({
        message: message("1", { clientMessageId: String(payload.clientMessageId), text: String(payload.text) }),
      })
    throw new Error("Unexpected request " + event)
  })
}
const clients: MessengerClient[] = []
function fixture(refresh = vi.fn(async () => "new-token"), userId = "A") {
  const socket = new FakeSocket()
  const client = new MessengerClient(userId, socket as unknown as Socket, refresh)
  clients.push(client)
  client.start()
  return { client, socket, refresh }
}
async function ready() {
  const f = fixture()
  f.socket.fire("messenger.ready", {})
  await settle()
  return f
}
afterEach(() => {
  clients.splice(0).forEach((c) => c.dispose())
  vi.useRealTimers()
})

describe("Messenger client: simulated Socket.IO ACK/live/history lifecycle", () => {
  it("preserves mirrored sender ownership through ACK, live echo, reconnect and a fresh history load", async () => {
    const saved: Message[] = []
    function participant(userId: string, peerId: string) {
      const session = fixture(undefined, userId)
      session.socket.emitWithAck.mockImplementation(async (event, payload) => {
        if (event === "messenger.conversations.list")
          return ok({ items: [conversation("chat", peerId)], nextCursor: null })
        if (event === "messenger.conversation.open") return ok({ conversation: conversation("chat", peerId) })
        if (event === "messenger.messages.list")
          return ok(page(saved.filter((item) => BigInt(item.seq) > BigInt(String(payload.afterSeq ?? "0")))))
        throw new Error("Unexpected request " + event)
      })
      session.socket.fire("messenger.ready", {})
      return session
    }
    const a = participant("A", "B")
    const b = participant("B", "A")
    await settle()
    await Promise.all([a.client.sync("chat"), b.client.sync("chat")])
    function publish(item: Message) {
      for (const session of [a, b])
        session.socket.fire("messenger.message.created", { eventId: item.id, conversationId: "chat", message: item })
    }
    async function send(session: typeof a, text: string, eventFirst: boolean) {
      session.client.setDraft("chat", text)
      const ack = deferred<unknown>()
      session.socket.emitWithAck.mockImplementationOnce(() => ack.promise)
      const sending = session.client.send("chat")
      const pending = session.client.getSnapshot().pending[0]!
      const item = message(String(saved.length + 1), {
        senderId: session.client.userId,
        clientMessageId: pending.clientMessageId,
        text,
      })
      saved.push(item)
      if (eventFirst) publish(item)
      ack.resolve(ok({ message: item }))
      await sending
      publish(item)
      await settle()
      expect(session.client.getSnapshot().pending).toEqual([])
    }
    const directions = (client: MessengerClient) =>
      client.getSnapshot().chats.chat?.messages.map((item) => isOwnMessage(item, client.userId))
    await send(a, "From A", true)
    await send(b, "From B", false)
    expect(directions(a.client)).toEqual([true, false])
    expect(directions(b.client)).toEqual([false, true])

    b.client.activate("chat")
    await settle()
    b.socket.fire("disconnect", "transport close")
    saved.push(message("3", { senderId: "A", text: "While B is offline" }))
    a.socket.fire("messenger.message.created", { eventId: "m-3", conversationId: "chat", message: saved[2] })
    b.socket.fire("messenger.ready", {})
    await settle()
    expect(directions(b.client)).toEqual([false, true, false])

    const reloaded = participant("B", "A")
    await settle()
    await reloaded.client.open("A")
    await reloaded.client.sync("chat")
    expect(reloaded.client.getSnapshot().chats.chat?.messages).toEqual(saved)
    expect(directions(a.client)).toEqual([true, false, true])
    expect(directions(reloaded.client)).toEqual([false, true, false])
  })
  it("retains pending keys and drafts when a shared session rotates the other namespace's token", async () => {
    const { client, socket } = await ready()
    client.setDraft("chat", "Unconfirmed text")
    const oldAck = deferred<unknown>()
    socket.emitWithAck.mockImplementationOnce(() => oldAck.promise)
    const send = client.send("chat")
    const key = client.getSnapshot().pending[0]!.clientMessageId
    client.updateToken("renewed-session")
    expect(socket.auth).toEqual({ accessToken: "renewed-session" })
    expect(client.getSnapshot().pending[0]?.status).toBe("uncertain")
    expect(client.getSnapshot().chats.chat?.draft).toBe("Unconfirmed text")
    oldAck.resolve(ok({ message: message("1", { clientMessageId: key }) }))
    await send
    socket.fire("messenger.ready", {})
    await settle()
    await client.retry(client.getSnapshot().pending[0]!)
    expect(
      socket.emitWithAck.mock.calls
        .filter(([event]) => event === "messenger.message.send")
        .map(([, payload]) => payload.clientMessageId),
    ).toEqual([key, key])
    expect(client.getSnapshot().chats.chat?.messages).toHaveLength(1)
    const connects = socket.connect.mock.calls.length
    client.updateToken("renewed-session")
    expect(socket.connect).toHaveBeenCalledTimes(connects)
  })
  it("does not lose an event queued between applying the last history page and releasing the sync lock", async () => {
    const { client, socket } = await ready()
    socket.emitWithAck.mockResolvedValueOnce(ok(page([message("1")])))
    await client.sync("chat")
    let queued = false
    const unsubscribe = client.subscribe(() => {
      if (queued || client.getSnapshot().chats.chat?.continuousSeq !== "2") return
      queued = true
      queueMicrotask(() => socket.fire("messenger.message.created", { conversationId: "chat", message: message("3") }))
    })
    socket.emitWithAck.mockResolvedValueOnce(ok(page([message("2")])))
    await client.sync("chat")
    await settle()
    expect(client.getSnapshot().chats.chat?.messages.map((m) => m.seq)).toEqual(["1", "2", "3"])
    expect(client.getSnapshot().chats.chat?.continuousSeq).toBe("3")
    unsubscribe()
  })
  it("keeps an opened empty chat out of the list until a message is persisted, including a stale reopen", async () => {
    const { client } = await ready()
    await client.open("B")
    expect(visibleConversations(client.getSnapshot().conversations)).toEqual([])
    expect(client.getSnapshot().conversations.some((c) => c.id === "chat")).toBe(true)
    client.setDraft("chat", "First message")
    await client.send("chat")
    await client.open("B")
    expect(visibleConversations(client.getSnapshot().conversations).map((c) => c.id)).toEqual(["chat"])
    expect(client.getSnapshot().conversations.find((c) => c.id === "chat")?.lastMessage?.text).toBe("First message")
  })
  it("registers listeners once even if start is called again and never restarts a disposed session", () => {
    const { client, socket } = fixture()
    client.start()
    expect(socket.connect).toHaveBeenCalledTimes(1)
    for (const set of socket.handlers.values()) expect(set.size).toBe(1)
    client.dispose()
    client.dispose()
    client.start()
    expect(socket.connect).toHaveBeenCalledTimes(1)
    expect(socket.disconnect).toHaveBeenCalledTimes(1)
  })
  it("buffers and deduplicates live events until the fixed catch-up snapshot finishes", async () => {
    const { client, socket } = await ready()
    socket.emitWithAck.mockResolvedValueOnce(ok(page([message("1")])))
    await client.sync("chat")
    const lastPage = deferred<unknown>()
    const original = socket.emitWithAck.getMockImplementation()!
    socket.emitWithAck.mockImplementation((event, payload) => {
      if (event === "messenger.messages.list" && payload.afterSeq === "1")
        return Promise.resolve(ok(page([message("2")], { throughSeq: "3", nextAfterSeq: "2" })))
      if (event === "messenger.messages.list" && payload.afterSeq === "2") return lastPage.promise
      return original(event, payload)
    })
    const syncing = client.sync("chat")
    await settle()
    socket.fire("messenger.message.created", { eventId: "delivery-1", conversationId: "chat", message: message("4") })
    socket.fire("messenger.message.created", { eventId: "delivery-2", conversationId: "chat", message: message("4") })
    socket.fire("messenger.message.created", { eventId: "delivery-3", conversationId: "chat", message: message("3") })
    expect(client.getSnapshot().chats.chat?.messages.map((m) => m.seq)).toEqual(["1", "2"])
    expect(client.getSnapshot().chats.chat?.continuousSeq).toBe("2")
    lastPage.resolve(ok(page([message("3")], { latestSeq: "4", throughSeq: "3" })))
    await syncing
    expect(client.getSnapshot().chats.chat?.messages.map((m) => m.seq)).toEqual(["1", "2", "3", "4"])
    expect(client.getSnapshot().chats.chat?.continuousSeq).toBe("4")
  })
  it("continues a new catch-up from the continuous cursor when buffered live delivery reveals another gap", async () => {
    const { client, socket } = await ready()
    socket.emitWithAck.mockResolvedValueOnce(ok(page([message("1")])))
    await client.sync("chat")
    const original = socket.emitWithAck.getMockImplementation()!
    const requests: Record<string, unknown>[] = []
    socket.emitWithAck.mockImplementation(async (event, payload) => {
      if (event !== "messenger.messages.list") return original(event, payload)
      requests.push(payload)
      if (payload.afterSeq === "1") {
        socket.fire("messenger.message.created", { conversationId: "chat", message: message("4") })
        return ok(page([message("2")], { latestSeq: "4", throughSeq: "2" }))
      }
      if (payload.afterSeq === "2") return ok(page([message("3")], { throughSeq: "4", nextAfterSeq: "3" }))
      return ok(page([message("4")], { throughSeq: "4" }))
    })
    await client.sync("chat")
    await settle()
    expect(requests).toEqual([
      { conversationId: "chat", pageSize: 50, afterSeq: "1" },
      { conversationId: "chat", pageSize: 50, afterSeq: "2" },
      { conversationId: "chat", pageSize: 50, afterSeq: "3", throughSeq: "4" },
    ])
    expect(client.getSnapshot().chats.chat?.messages.map((m) => m.seq)).toEqual(["1", "2", "3", "4"])
  })
  it("retains buffered events over a second disconnect and ignores the interrupted ACK", async () => {
    const { client, socket } = await ready()
    socket.emitWithAck.mockResolvedValueOnce(ok(page([message("1")])))
    await client.sync("chat")
    const oldPage = deferred<unknown>()
    const original = socket.emitWithAck.getMockImplementation()!
    const positions: unknown[] = []
    socket.emitWithAck.mockImplementation(async (event, payload) => {
      if (event !== "messenger.messages.list") return original(event, payload)
      positions.push(payload.afterSeq)
      if (payload.afterSeq === "1") return oldPage.promise
      return ok(page([message("3")]))
    })
    client.activate("chat")
    await settle()
    socket.fire("messenger.message.created", { conversationId: "chat", message: message("2") })
    expect(client.getSnapshot().chats.chat?.continuousSeq).toBe("1")
    socket.fire("disconnect", "transport close")
    expect(client.getSnapshot().chats.chat?.continuousSeq).toBe("2")
    socket.fire("messenger.ready", {})
    await settle()
    oldPage.resolve(ok(page([message("2")])))
    await settle()
    expect(positions).toEqual(["1", "2"])
    expect(client.getSnapshot().chats.chat?.messages.map((m) => m.seq)).toEqual(["1", "2", "3"])
    expect(client.getSnapshot().chats.chat?.loading).toBe(false)
  })
  it("cancels a queued history request when its connection is replaced before the microtask starts", async () => {
    const { client, socket } = await ready()
    client.activate("chat")
    socket.fire("disconnect", "transport close")
    socket.fire("messenger.ready", {})
    await settle()
    expect(
      socket.emitWithAck.mock.calls.filter(([event]) => event === "messenger.messages.list").map(([, p]) => p),
    ).toEqual([
      { conversationId: "chat", pageSize: 50 },
      { conversationId: "chat", pageSize: 50, afterSeq: "0" },
    ])
  })
  it("retains a buffered gap after a failed catch-up and fills it on manual retry", async () => {
    const { client, socket } = await ready()
    socket.emitWithAck.mockResolvedValueOnce(ok(page([message("1")])))
    await client.sync("chat")
    const failed = deferred<unknown>()
    socket.emitWithAck.mockImplementationOnce(() => failed.promise)
    const syncing = client.sync("chat")
    await settle()
    socket.fire("messenger.message.created", { conversationId: "chat", message: message("3") })
    failed.reject(new Error("timeout"))
    await syncing
    expect(client.getSnapshot().chats.chat?.messages.map((m) => m.seq)).toEqual(["1", "3"])
    expect(client.getSnapshot().chats.chat?.continuousSeq).toBe("1")
    expect(client.getSnapshot().chats.chat?.error).toBeTruthy()
    socket.emitWithAck.mockResolvedValueOnce(ok(page([message("2"), message("3")])))
    await client.sync("chat")
    expect(client.getSnapshot().chats.chat?.continuousSeq).toBe("3")
    expect(client.getSnapshot().chats.chat?.messages.map((m) => m.seq)).toEqual(["1", "2", "3"])
  })
  it("stops at nextAfterSeq null despite latestSeq increasing beyond the fixed snapshot", async () => {
    const { client, socket } = await ready()
    await client.sync("chat")
    socket.emitWithAck.mockClear().mockResolvedValueOnce(ok(page([message("1")], { throughSeq: "1", latestSeq: "20" })))
    await client.sync("chat")
    expect(socket.emitWithAck).toHaveBeenCalledExactlyOnceWith("messenger.messages.list", {
      conversationId: "chat",
      pageSize: 50,
      afterSeq: "0",
    })
    expect(client.getSnapshot().chats.chat?.continuousSeq).toBe("1")
  })
  it("retains an uncertain send after an UNAUTHORIZED ACK and retries the same key after ready", async () => {
    const { client, socket, refresh } = await ready()
    client.setDraft("chat", "Needs fresh JWT")
    socket.emitWithAck.mockResolvedValueOnce({ ok: false, error: { code: "UNAUTHORIZED", message: "diagnostic" } })
    await client.send("chat")
    await settle()
    const pending = client.getSnapshot().pending[0]!
    expect(pending.status).toBe("uncertain")
    expect(client.getSnapshot().chats.chat?.draft).toBe("Needs fresh JWT")
    expect(refresh).toHaveBeenCalledTimes(1)
    socket.fire("messenger.ready", {})
    await settle()
    await client.retry(pending)
    expect(
      socket.emitWithAck.mock.calls
        .filter(([event]) => event === "messenger.message.send")
        .map(([, p]) => p.clientMessageId),
    ).toEqual([pending.clientMessageId, pending.clientMessageId])
  })
  it.each(["BLOCKED", "DELETED", "UNAVAILABLE"] as const)(
    "keeps %s peer history readable and forbids send",
    async (state) => {
      const { client, socket } = await ready()
      const c = conversation()
      c.peer.state = state
      if (state !== "BLOCKED") {
        c.peer.username = null
        c.peer.avatarUrl = null
      }
      socket.emitWithAck.mockResolvedValueOnce(ok({ items: [c], nextCursor: null }))
      await client.list()
      socket.emitWithAck.mockResolvedValueOnce(ok(page([message("1")])))
      await client.sync("chat")
      client.setDraft("chat", "Do not send")
      await client.send("chat")
      expect(client.getSnapshot().chats.chat?.messages).toHaveLength(1)
      expect(socket.emitWithAck.mock.calls.some(([event]) => event === "messenger.message.send")).toBe(false)
    },
  )
  it("reuses the canonical conversation returned by repeated profile/search opens", async () => {
    const { client } = await ready()
    expect(await client.open("B")).toBe("chat")
    expect(await client.open("B")).toBe("chat")
    expect(client.getSnapshot().conversations.filter((c) => c.peer.userId === "B")).toHaveLength(1)
  })
  it("preserves a newer live preview when a conversation list snapshot arrives late", async () => {
    const { client, socket } = await ready()
    const saved = message("1")
    socket.fire("messenger.message.created", { conversationId: "chat", message: saved })
    await settle()
    expect(client.getSnapshot().conversations.find((c) => c.id === "chat")?.lastMessage).toEqual(saved)
  })
  it("invalidates an old list cursor and ignores an in-flight old page after live activity", async () => {
    const { client, socket } = await ready()
    socket.emitWithAck.mockResolvedValueOnce(ok({ items: [conversation()], nextCursor: "old-cursor" }))
    await client.list()
    const oldPage = deferred<unknown>()
    socket.emitWithAck.mockImplementationOnce(() => oldPage.promise)
    const more = client.list(true)
    socket.emitWithAck.mockResolvedValueOnce(ok({ items: [conversation("new", "D")], nextCursor: "fresh-cursor" }))
    socket.fire("messenger.message.created", {
      conversationId: "new",
      message: message("1", { conversationId: "new" }),
    })
    await settle()
    oldPage.resolve(ok({ items: [conversation("obsolete", "E")], nextCursor: "obsolete-cursor" }))
    await more
    expect(client.getSnapshot().nextCursor).toBe("fresh-cursor")
    expect(client.getSnapshot().conversations.some((c) => c.id === "obsolete")).toBe(false)
    expect(client.getSnapshot().conversations.some((c) => c.id === "new")).toBe(true)
    expect(
      socket.emitWithAck.mock.calls
        .filter(([e]) => e === "messenger.conversations.list")
        .slice(-2)
        .map(([, p]) => p.cursor),
    ).toEqual(["old-cursor", null])
  })
  it("waits for messenger.ready and keeps exactly one set of listeners across reconnects", async () => {
    const { client, socket } = fixture()
    expect(socket.emitWithAck).not.toHaveBeenCalled()
    socket.fire("messenger.ready", {})
    await settle()
    socket.fire("disconnect", "transport close")
    socket.fire("messenger.ready", {})
    await settle()
    for (const set of socket.handlers.values()) expect(set.size).toBe(1)
    expect(client.getSnapshot().status).toBe("ready")
    client.dispose()
    for (const set of socket.handlers.values()) expect(set.size).toBe(0)
  })
  it.each(["event-first", "ack-first"])(
    "deduplicates %s including duplicate publication and history overlap",
    async (order) => {
      const { client, socket } = await ready()
      await client.sync("chat")
      client.setDraft("chat", "Hello")
      const ack = deferred<unknown>()
      socket.emitWithAck.mockImplementationOnce(() => ack.promise)
      const send = client.send("chat")
      const pending = client.getSnapshot().pending[0]!
      const saved = message("1", { clientMessageId: pending.clientMessageId, text: "Hello" })
      if (order === "event-first") socket.fire("messenger.message.created", { message: saved, conversationId: "chat" })
      ack.resolve(ok({ message: saved }))
      await send
      socket.fire("messenger.message.created", { message: saved, conversationId: "chat" })
      socket.emitWithAck.mockResolvedValueOnce(ok(page([saved])))
      await client.sync("chat")
      expect(client.getSnapshot().chats.chat?.messages).toEqual([saved])
      expect(client.getSnapshot().pending).toEqual([])
      expect(client.getSnapshot().chats.chat?.draft).toBe("")
    },
  )
  it("keeps the original key AND original text after a timeout, without clearing later draft", async () => {
    const { client, socket } = await ready()
    client.setDraft("chat", "First")
    socket.emitWithAck.mockRejectedValueOnce(new Error("ACK timeout"))
    await client.send("chat")
    const pending = client.getSnapshot().pending[0]!
    expect(pending.status).toBe("uncertain")
    expect(client.getSnapshot().chats.chat?.draft).toBe("First")
    client.setDraft("chat", "Second")
    await client.retry(pending)
    const sends = socket.emitWithAck.mock.calls.filter(([event]) => event === "messenger.message.send")
    expect(sends).toHaveLength(2)
    expect(sends[1]?.[1]).toEqual(sends[0]?.[1])
    expect(sends[1]?.[1]?.text).toBe("First")
    expect(client.getSnapshot().chats.chat?.draft).toBe("Second")
    expect(client.getSnapshot().pending).toEqual([])
  })
  it("does not resurrect a pending send when its event arrived before an ACK timeout", async () => {
    const { client, socket } = await ready()
    client.setDraft("chat", "Hello")
    const ack = deferred<unknown>()
    socket.emitWithAck.mockImplementationOnce(() => ack.promise)
    const send = client.send("chat")
    const pending = client.getSnapshot().pending[0]!
    socket.fire("messenger.message.created", {
      message: message("1", { clientMessageId: pending.clientMessageId }),
      conversationId: "chat",
    })
    ack.reject(new Error("timeout"))
    await send
    expect(client.getSnapshot().pending).toEqual([])
    expect(client.getSnapshot().chats.chat?.messages).toHaveLength(1)
  })
  it("keeps draft on a definitive rejection and permits correction only after dismissal", async () => {
    const { client, socket } = await ready()
    client.setDraft("chat", "Hello")
    socket.emitWithAck.mockResolvedValueOnce({ ok: false, error: { code: "FORBIDDEN", message: "diagnostic" } })
    await client.send("chat")
    const pending = client.getSnapshot().pending[0]!
    expect(pending.status).toBe("failed")
    expect(pending.error).toContain("unavailable")
    expect(client.getSnapshot().chats.chat?.draft).toBe("Hello")
    client.dismiss(pending)
    expect(client.getSnapshot().pending).toEqual([])
  })
  it("prevents a second send while uncertain, but preserves an edited draft", async () => {
    const { client, socket } = await ready()
    client.setDraft("chat", "First")
    socket.emitWithAck.mockRejectedValueOnce(new Error("timeout"))
    await client.send("chat")
    const pending = client.getSnapshot().pending[0]!
    client.dismiss(pending)
    client.setDraft("chat", "Second")
    await client.send("chat")
    expect(client.getSnapshot().pending).toHaveLength(1)
    expect(socket.emitWithAck.mock.calls.filter(([e]) => e === "messenger.message.send")).toHaveLength(1)
  })
  it("loads recent history then uses an exclusive beforeSeq for previous messages", async () => {
    const { client, socket } = await ready()
    socket.emitWithAck.mockResolvedValueOnce(ok(page([message("51"), message("52")], { nextBeforeSeq: "51" })))
    await client.sync("chat")
    socket.emitWithAck.mockResolvedValueOnce(ok(page([message("49"), message("50")])))
    await client.older("chat")
    expect(socket.emitWithAck.mock.calls.at(-1)?.[1]).toEqual({ conversationId: "chat", pageSize: 50, beforeSeq: "51" })
    expect(client.getSnapshot().chats.chat?.messages.map((m) => m.seq)).toEqual(["49", "50", "51", "52"])
    expect(client.getSnapshot().chats.chat?.continuousSeq).toBe("52")
  })
  it("reconnects from the continuous cursor with a fixed throughSeq even if live events jump ahead", async () => {
    const { client, socket } = await ready()
    socket.emitWithAck.mockResolvedValueOnce(ok(page([message("1")])))
    await client.sync("chat")
    client.activate("chat")
    await settle()
    socket.fire("disconnect", "transport close")
    const original = socket.emitWithAck.getMockImplementation()!
    const afterRequests: Record<string, unknown>[] = []
    socket.emitWithAck.mockImplementation(async (event, payload) => {
      if (event === "messenger.messages.list") {
        afterRequests.push(payload)
        if (payload.afterSeq === "1") {
          socket.fire("messenger.message.created", { conversationId: "chat", message: message("4") })
          return ok(page([message("2")], { latestSeq: "4", throughSeq: "3", nextAfterSeq: "2" }))
        }
        if (payload.afterSeq === "2") return ok(page([message("3")], { latestSeq: "4", throughSeq: "3" }))
        return ok(page([], { latestSeq: "4", throughSeq: "4" }))
      }
      return original(event, payload)
    })
    socket.fire("messenger.ready", {})
    await settle()
    expect(afterRequests.slice(0, 2)).toEqual([
      { conversationId: "chat", pageSize: 50, afterSeq: "1" },
      { conversationId: "chat", pageSize: 50, afterSeq: "2", throughSeq: "3" },
    ])
    expect(client.getSnapshot().chats.chat?.messages.map((m) => m.seq)).toEqual(["1", "2", "3", "4"])
    expect(client.getSnapshot().chats.chat?.continuousSeq).toBe("4")
  })
  it("recovers a lost final event on focus/manual refresh without polling", async () => {
    const { client, socket } = await ready()
    await client.sync("chat")
    client.activate("chat")
    await settle()
    const original = socket.emitWithAck.getMockImplementation()!
    socket.emitWithAck.mockImplementation(async (e, p) =>
      e === "messenger.messages.list" ? ok(page([message("1")])) : original(e, p),
    )
    client.refresh()
    await settle()
    expect(client.getSnapshot().chats.chat?.messages.map((m) => m.seq)).toEqual(["1"])
    expect(socket.emitWithAck.mock.calls.filter(([e]) => e === "messenger.messages.list").at(-1)?.[1]?.afterSeq).toBe(
      "0",
    )
  })
  it("routes incoming messages to an inactive chat while retaining independent drafts", async () => {
    const { client, socket } = await ready()
    client.setDraft("chat", "Draft B")
    client.setDraft("other", "Draft C")
    client.activate("other")
    await settle()
    socket.fire("messenger.message.created", { conversationId: "chat", message: message("1") })
    await settle()
    expect(client.getSnapshot().chats.chat?.messages).toHaveLength(1)
    expect(client.getSnapshot().chats.other?.messages).toEqual([])
    expect(client.getSnapshot().chats.chat?.draft).toBe("Draft B")
    expect(client.getSnapshot().chats.other?.draft).toBe("Draft C")
  })
  it("ignores a late history response after disposal/account switch and removes all old data", async () => {
    const { client, socket } = await ready()
    const late = deferred<unknown>()
    socket.emitWithAck.mockImplementationOnce(() => late.promise)
    const sync = client.sync("chat")
    client.setDraft("chat", "private draft")
    client.dispose()
    const other = fixture()
    other.socket.fire("messenger.ready", {})
    await settle()
    late.resolve(ok(page([message("1")])))
    await sync
    expect(client.getSnapshot().chats).toEqual({})
    expect(other.client.getSnapshot().chats).toEqual({})
    expect(socket.disconnect).toHaveBeenCalled()
  })
  it("retains the send key over disconnect and permits safe retry only after readiness", async () => {
    const { client, socket } = await ready()
    client.setDraft("chat", "Offline")
    const late = deferred<unknown>()
    socket.emitWithAck.mockImplementationOnce(() => late.promise)
    const send = client.send("chat")
    const key = client.getSnapshot().pending[0]!.clientMessageId
    socket.fire("disconnect", "transport close")
    expect(client.getSnapshot().pending[0]?.status).toBe("uncertain")
    late.reject(new Error("disconnect"))
    await send
    socket.fire("messenger.ready", {})
    await settle()
    await client.retry(client.getSnapshot().pending[0]!)
    const sends = socket.emitWithAck.mock.calls.filter(([e]) => e === "messenger.message.send")
    expect(sends.map(([, p]) => p.clientMessageId)).toEqual([key, key])
    expect(client.getSnapshot().pending).toEqual([])
  })
  it("uses one manual backoff timer for server disconnect / unavailable, cancelling on disposal", async () => {
    vi.useFakeTimers()
    const { client, socket } = fixture()
    socket.active = false
    socket.fire("disconnect", "io server disconnect")
    socket.fire("connect_error", { data: { code: "SERVICE_UNAVAILABLE" } })
    socket.fire("connect_error", { data: { code: "SERVICE_UNAVAILABLE" } })
    expect(vi.getTimerCount()).toBe(1)
    await vi.advanceTimersByTimeAsync(1300)
    expect(socket.connect).toHaveBeenCalledTimes(2)
    socket.fire("disconnect", "io server disconnect")
    client.dispose()
    expect(vi.getTimerCount()).toBe(0)
  })
  it("refreshes authorization once and installs auth before reconnect; stops for a completed session", async () => {
    vi.useFakeTimers()
    const { client, socket, refresh } = fixture()
    socket.fire("connect_error", { data: { code: "UNAUTHORIZED" } })
    socket.fire("connect_error", { data: { code: "UNAUTHORIZED" } })
    await settle()
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(socket.auth).toEqual({ accessToken: "new-token" })
    refresh.mockResolvedValueOnce(null as unknown as string)
    socket.fire("connect_error", { data: { code: "UNAUTHORIZED" } })
    await settle()
    expect(client.getSnapshot().status).toBe("unauthorized")
    expect(vi.getTimerCount()).toBe(0)
  })
  it("does not allow self chat or invalid text to reach the wire", async () => {
    const { client, socket } = await ready()
    await expect(client.open("A")).rejects.toThrow("yourself")
    for (const text of ["", "   ", "\n\t", "\0", "\ud800", "a".repeat(2001)]) {
      client.setDraft("chat", text)
      await client.send("chat")
    }
    expect(
      socket.emitWithAck.mock.calls.some(
        ([event]) => event === "messenger.message.send" || event === "messenger.conversation.open",
      ),
    ).toBe(false)
  })
  it("deduplicates identical client keys only within their sender AND conversation", async () => {
    const { client, socket } = await ready()
    client.setDraft("chat", "Mine")
    const ack = deferred<unknown>()
    socket.emitWithAck.mockImplementationOnce(() => ack.promise)
    const send = client.send("chat")
    const key = client.getSnapshot().pending[0]!.clientMessageId
    socket.fire("messenger.message.created", {
      conversationId: "chat",
      message: message("1", { senderId: "B", clientMessageId: key }),
    })
    expect(client.getSnapshot().pending).toHaveLength(1)
    socket.fire("messenger.message.created", {
      conversationId: "other",
      message: message("1", { id: "other-message", conversationId: "other", clientMessageId: key }),
    })
    expect(client.getSnapshot().pending).toHaveLength(1)
    ack.resolve(ok({ message: message("2", { clientMessageId: key }) }))
    await send
    expect(client.getSnapshot().chats.chat?.messages).toHaveLength(2)
  })
})

describe("Messenger message model", () => {
  it("counts Unicode code points and keeps valid text verbatim", () => {
    expect(validText("😀".repeat(2000))).toBe(true)
    expect(validText("😀".repeat(2001))).toBe(false)
    expect(validText("  hello\n")).toBe(true)
    expect(validText("\udfff")).toBe(false)
  })
  it("orders BigInt sequences numerically, not lexicographically or as lossy Numbers", () => {
    const messages = [message("9007199254740993"), message("10"), message("2"), message("9007199254740992")]
    expect(mergeMessages([], messages).map((m) => m.seq)).toEqual(["2", "10", "9007199254740992", "9007199254740993"])
    expect(advanceSeq("9007199254740991", mergeMessages([], messages))).toBe("9007199254740993")
  })
  it("does not advance over holes", () => {
    expect(advanceSeq("1", [message("3")])).toBe("1")
    expect(advanceSeq("1", mergeMessages([message("3")], [message("2")]))).toBe("3")
    expect(emptyChat().continuousSeq).toBe("0")
  })
})
