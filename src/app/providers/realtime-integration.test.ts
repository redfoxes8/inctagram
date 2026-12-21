import { createServer, type Server as HttpServer } from "node:http"
import { Server, type Socket as ServerSocket } from "socket.io"
import { QueryClient, type InfiniteData } from "@tanstack/react-query"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { GatewaySocketSession } from "@/shared/lib/realtime/gateway-session"
import { MessengerClient } from "@/entities/messenger/api/messenger-client"
import type { Message } from "@/entities/messenger/model/types"
import { NotificationSocket } from "@/features/notifications/lib/notification-socket"
import { notificationHandlers } from "@/features/notifications/lib/notification-cache"
import { notificationsQueryKeys } from "@/features/notifications/api/notifications-api"
import type { GetNotificationsResponse, NotificationItem } from "@/features/notifications/model/types"

vi.mock("@/shared/api/client", () => ({ client: { GET: vi.fn() } }))

// App-level integration of both FSD slices over a real local Socket.IO transport.
// This protocol fixture does not exercise production DB or notification publication.
let http: HttpServer
let server: Server
let url: string
let engines: number
let expectedToken: string
let messages: Message[]
let peers: Map<string, ServerSocket>
let connections: Map<string, number>
const cleanup: (() => void)[] = []
const chat = {
  id: "chat",
  peer: { userId: "B", username: "B", avatarUrl: null, state: "ACTIVE" },
  lastSeq: "0",
  lastActivityAt: "2026-12-21T10:00:00Z",
  lastMessage: null,
}
const message = (seq: string): Message => ({
  id: `m-${seq}`,
  conversationId: "chat",
  senderId: "B",
  clientMessageId: `key-${seq}`,
  seq,
  text: `Message ${seq}`,
  createdAt: "2026-12-21T10:01:00Z",
})
const notification = (id = "notification-1"): NotificationItem => ({
  id,
  type: "SUBSCRIPTION_ACTIVATED" as NotificationItem["type"],
  effectiveAt: "2026-12-21T10:00:00Z",
  createdAt: "2026-12-21T10:00:00Z",
  seenAt: null,
})
const wait = (check: () => void) => vi.waitFor(check, { timeout: 5000, interval: 20 })

beforeEach(async () => {
  engines = 0
  expectedToken = "session-A"
  messages = []
  peers = new Map()
  connections = new Map()
  http = createServer()
  server = new Server(http, { path: "/socket.io", transports: ["websocket"] })
  server.engine.on("connection", () => engines++)
  for (const name of ["/messenger", "/notifications"]) {
    const namespace = server.of(name)
    namespace.use((socket, next) =>
      socket.handshake.auth.accessToken === expectedToken
        ? next()
        : next(Object.assign(new Error("Unauthorized"), { data: { code: "UNAUTHORIZED" } })),
    )
    namespace.on("connection", (socket) => {
      peers.set(name, socket)
      connections.set(name, (connections.get(name) ?? 0) + 1)
      if (name === "/messenger") {
        socket.on("messenger.conversations.list", (_payload, ack) =>
          ack({ ok: true, data: { items: [chat], nextCursor: null } }),
        )
        socket.on("messenger.messages.list", (payload, ack) => {
          const after = payload.afterSeq ?? "0"
          const items = messages.filter((m) => BigInt(m.seq) > BigInt(after))
          ack({
            ok: true,
            data: {
              items,
              latestSeq: messages.at(-1)?.seq ?? "0",
              throughSeq: messages.at(-1)?.seq ?? "0",
              nextBeforeSeq: null,
              nextAfterSeq: null,
            },
          })
        })
        socket.emit("messenger.ready", {})
      }
    })
  }
  await new Promise<void>((resolve, reject) => {
    http.once("error", reject)
    http.listen(0, "127.0.0.1", () => resolve())
  })
  const address = http.address()
  if (!address || typeof address === "string") throw new Error("No listener")
  url = `http://127.0.0.1:${address.port}`
})
afterEach(async () => {
  cleanup
    .splice(0)
    .reverse()
    .forEach((fn) => fn())
  await new Promise<void>((resolve) => server.close(() => resolve()))
})
function clients() {
  const transport = new GatewaySocketSession(url)
  const cache = new QueryClient()
  cache.setQueryData<InfiniteData<GetNotificationsResponse>>(notificationsQueryKeys.history(), {
    pages: [{ items: [] }],
    pageParams: [undefined],
  })
  const messengerSocket = transport.socket("/messenger", "session-A")
  const notificationSocket = transport.socket("/notifications", "session-A")
  const refresh = vi.fn(async () => expectedToken)
  const messenger = new MessengerClient("A", messengerSocket, refresh)
  const notifications = new NotificationSocket(notificationSocket, notificationHandlers(cache), refresh)
  cleanup.push(() => {
    messenger.dispose()
    notifications.disconnect()
    transport.dispose()
    cache.clear()
  })
  notifications.connect()
  messenger.start()
  return { transport, cache, messenger, notifications, messengerSocket, notificationSocket, refresh }
}
async function connected(f: ReturnType<typeof clients>) {
  await wait(() => {
    expect(f.messenger.getSnapshot().status).toBe("ready")
    expect(f.notificationSocket.connected).toBe(true)
    expect(server.engine.clientsCount).toBe(1)
  })
}

describe("real Socket.IO Manager with Messenger and bell namespaces", () => {
  it("delivers message and notification concurrently once over one physical WebSocket", async () => {
    const f = clients()
    await connected(f)
    const saved = message("1")
    messages.push(saved)
    server
      .of("/messenger")
      .emit("messenger.message.created", { eventId: "event-1", conversationId: "chat", message: saved })
    const payload = { notification: notification(), unseenCount: 1 }
    server.of("/notifications").emit("notification.created", payload)
    server
      .of("/messenger")
      .emit("messenger.message.created", { eventId: "event-2", conversationId: "chat", message: saved })
    server.of("/notifications").emit("notification.created", payload)
    await wait(() => {
      expect(f.messenger.getSnapshot().chats.chat?.messages).toEqual([saved])
      expect(f.cache.getQueryData(notificationsQueryKeys.unseenCount())).toEqual({ unseenCount: 1 })
      expect(
        f.cache
          .getQueryData<InfiniteData<GetNotificationsResponse>>(notificationsQueryKeys.history())
          ?.pages.flatMap((p) => p.items),
      ).toEqual([notification()])
    })
    expect(f.messengerSocket.io).toBe(f.notificationSocket.io)
    expect(engines).toBe(1)
    expect(peers.get("/messenger")?.conn).toBe(peers.get("/notifications")?.conn)
    expect(peers.get("/notifications")?.conn.transport.name).toBe("websocket")
    expect(f.messengerSocket.listeners("messenger.message.created")).toHaveLength(1)
    expect(f.notificationSocket.listeners("notification.created")).toHaveLength(1)
  })
  it("keeps bell connected when Messenger leaves or its namespace is disposed", async () => {
    const f = clients()
    await connected(f)
    const engineId = peers.get("/notifications")!.conn
    f.messenger.activate(undefined)
    f.messenger.dispose()
    server.of("/notifications").emit("notifications.unseen-count", { unseenCount: 2 })
    await wait(() => expect(f.cache.getQueryData(notificationsQueryKeys.unseenCount())).toEqual({ unseenCount: 2 }))
    expect(f.notificationSocket.connected).toBe(true)
    expect(server.engine.clientsCount).toBe(1)
    expect(peers.get("/notifications")?.conn).toBe(engineId)
    expect(engines).toBe(1)
    f.notifications.disconnect()
    f.transport.dispose()
    await wait(() => expect(server.engine.clientsCount).toBe(0))
  })
  it("reconnects a server-disconnected Messenger namespace without disturbing bell or the transport", async () => {
    const f = clients()
    await connected(f)
    messages.push(message("1"))
    await f.messenger.sync("chat")
    f.messenger.activate("chat")
    await f.messenger.sync("chat")
    const engineId = peers.get("/notifications")!.conn
    peers.get("/messenger")!.disconnect(false)
    messages.push(message("2"))
    server.of("/notifications").emit("notifications.unseen-count", { unseenCount: 3 })
    await wait(() => {
      expect(f.messenger.getSnapshot().chats.chat?.continuousSeq).toBe("2")
      expect(f.messenger.getSnapshot().status).toBe("ready")
      expect(connections.get("/messenger")).toBe(2)
    })
    expect(f.cache.getQueryData(notificationsQueryKeys.unseenCount())).toEqual({ unseenCount: 3 })
    expect(connections.get("/notifications")).toBe(1)
    expect(peers.get("/notifications")!.conn).toBe(engineId)
    expect(engines).toBe(1)
  })
  it("recovers both namespaces once after the physical transport fails", async () => {
    const f = clients()
    await connected(f)
    peers.get("/messenger")!.disconnect(true)
    await wait(() => {
      expect(connections.get("/messenger")).toBe(2)
      expect(connections.get("/notifications")).toBe(2)
      expect(f.messenger.getSnapshot().status).toBe("ready")
      expect(f.notificationSocket.connected).toBe(true)
      expect(server.engine.clientsCount).toBe(1)
    })
    expect(engines).toBe(2)
    expect(f.messengerSocket.listeners("messenger.message.created")).toHaveLength(1)
    expect(f.notificationSocket.listeners("notification.created")).toHaveLength(1)
  })
  it("reauthenticates each namespace with the new JWT without adding namespace owners", async () => {
    const f = clients()
    await connected(f)
    f.messenger.setDraft("chat", "Keep this text")
    expectedToken = "renewed-A"
    f.messenger.updateToken(expectedToken)
    f.notifications.updateToken(expectedToken)
    await wait(() => {
      expect(peers.get("/messenger")?.handshake.auth.accessToken).toBe("renewed-A")
      expect(peers.get("/notifications")?.handshake.auth.accessToken).toBe("renewed-A")
      expect(f.messenger.getSnapshot().status).toBe("ready")
      expect(f.notificationSocket.connected).toBe(true)
      expect(server.engine.clientsCount).toBe(1)
    })
    expect(f.messenger.getSnapshot().chats.chat?.draft).toBe("Keep this text")
    expect(f.refresh).not.toHaveBeenCalled()
    expect(() => f.transport.socket("/messenger", expectedToken)).toThrow("already has an owner")
  })
  it("does not accumulate cached Managers or connections over logout/login cycles", async () => {
    const first = clients()
    await connected(first)
    first.messenger.dispose()
    first.notifications.disconnect()
    first.transport.dispose()
    await wait(() => expect(server.engine.clientsCount).toBe(0))
    const second = clients()
    await connected(second)
    expect(second.messengerSocket.io).not.toBe(first.messengerSocket.io)
    expect(second.messengerSocket.io).toBe(second.notificationSocket.io)
    expect(engines).toBe(2)
    expect(() => first.transport.socket("/notifications", "session-A")).toThrow("ended")
  })
})
