import { EventEmitter } from "node:events"
import type { Socket } from "socket.io-client"
import { afterEach, describe, expect, it, vi } from "vitest"
import { NotificationSocket } from "@/features/notifications/lib/notification-socket"
class FakeSocket extends EventEmitter {
  active = true
  connected = false
  auth: object = { accessToken: "old" }
  connect = vi.fn(() => {
    this.connected = true
    this.active = true
    this.emit("connect")
  })
  disconnect = vi.fn(() => {
    const connected = this.connected
    this.connected = false
    this.active = false
    if (connected) this.emit("disconnect", "io client disconnect")
  })
}
const cleanup: (() => void)[] = []
function fixture(refresh = vi.fn(async (): Promise<string | null> => "fresh")) {
  const socket = new FakeSocket()
  const handlers = { onNotification: vi.fn(), onUnseenCount: vi.fn(), onResyncRequired: vi.fn() }
  const client = new NotificationSocket(socket as unknown as Socket, handlers, refresh)
  cleanup.push(() => client.disconnect())
  client.connect()
  return { socket, handlers, client, refresh }
}
async function settle() {
  for (let i = 0; i < 12; i++) await Promise.resolve()
}
afterEach(() => {
  cleanup.splice(0).forEach((fn) => fn())
  vi.useRealTimers()
})
describe("notification namespace lifecycle", () => {
  it("registers once before connect and removes only its own listeners on disposal", () => {
    const { client, socket, handlers } = fixture()
    const unrelated = vi.fn()
    socket.on("notification.created", unrelated)
    client.connect()
    expect(socket.connect).toHaveBeenCalledTimes(1)
    expect(handlers.onResyncRequired).toHaveBeenCalledTimes(1)
    socket.emit("notification.created", { notification: { id: "n" }, unseenCount: 1 })
    expect(handlers.onNotification).toHaveBeenCalledTimes(1)
    client.disconnect()
    client.disconnect()
    socket.emit("notification.created", {})
    expect(handlers.onNotification).toHaveBeenCalledTimes(1)
    expect(unrelated).toHaveBeenCalledTimes(2)
    expect(socket.listenerCount("connect")).toBe(0)
  })
  it("lets the shared Manager handle transport errors without a second retry timer", () => {
    vi.useFakeTimers()
    const { socket } = fixture()
    socket.active = true
    socket.connected = false
    socket.emit("disconnect", "transport close")
    socket.emit("connect_error", new Error("websocket error"))
    expect(vi.getTimerCount()).toBe(0)
  })
  it("uses one server-disconnect retry timer, resynchronizes after reconnect and cancels on logout", async () => {
    vi.useFakeTimers()
    const { socket, client, handlers } = fixture()
    socket.active = false
    socket.connected = false
    socket.emit("disconnect", "io server disconnect")
    socket.emit("connect_error", { data: { code: "SERVICE_UNAVAILABLE" } })
    socket.emit("connect_error", { data: { code: "SERVICE_UNAVAILABLE" } })
    expect(vi.getTimerCount()).toBe(1)
    await vi.advanceTimersByTimeAsync(1300)
    expect(socket.connect).toHaveBeenCalledTimes(2)
    expect(handlers.onResyncRequired).toHaveBeenCalledTimes(2)
    socket.emit("disconnect", "io server disconnect")
    client.disconnect()
    expect(vi.getTimerCount()).toBe(0)
  })
  it.each([{ message: "Unauthorized" }, { message: "diagnostic", data: { code: "UNAUTHORIZED" } }])(
    "renews authorization once for %j",
    async (error) => {
      let finish!: (v: string | null) => void
      const refresh = vi.fn(
        () =>
          new Promise<string | null>((resolve) => {
            finish = resolve
          }),
      )
      const { socket, client } = fixture(refresh)
      socket.emit("connect_error", error)
      socket.emit("connect_error", error)
      await settle()
      expect(refresh).toHaveBeenCalledTimes(1)
      client.updateToken("fresh")
      expect(socket.connect).toHaveBeenCalledTimes(1)
      finish("fresh")
      await settle()
      expect(socket.auth).toEqual({ accessToken: "fresh" })
      expect(socket.connect).toHaveBeenCalledTimes(2)
    },
  )
  it("stops after the refresh cookie is rejected and ignores refresh completing after logout", async () => {
    vi.useFakeTimers()
    let finish!: (v: string | null) => void
    const { socket, client } = fixture(
      vi.fn(
        () =>
          new Promise<string | null>((resolve) => {
            finish = resolve
          }),
      ),
    )
    socket.emit("connect_error", new Error("Unauthorized"))
    await settle()
    finish(null)
    await settle()
    client.refresh()
    expect(socket.connect).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
    socket.emit("connect_error", new Error("Unauthorized"))
    await settle()
    client.disconnect()
    finish("fresh")
    await settle()
    expect(socket.connect).toHaveBeenCalledTimes(1)
  })
  it("retries a temporary JWT refresh failure on focus and never loops with a stale JWT", async () => {
    const refresh = vi.fn(async (): Promise<string | null> => "fresh")
    refresh.mockRejectedValueOnce(new Error("offline"))
    const { client, socket } = fixture(refresh)
    socket.emit("connect_error", new Error("Unauthorized"))
    await settle()
    expect(socket.connect).toHaveBeenCalledTimes(1)
    client.refresh()
    await settle()
    expect(refresh).toHaveBeenCalledTimes(2)
    expect(socket.connect).toHaveBeenCalledTimes(2)
    expect(socket.auth).toEqual({ accessToken: "fresh" })
  })
  it("performs one namespace handshake on rotation and no reconnect for an unchanged token", () => {
    const { client, socket } = fixture()
    client.updateToken("old")
    expect(socket.connect).toHaveBeenCalledTimes(1)
    client.updateToken("new")
    client.updateToken("new")
    expect(socket.connect).toHaveBeenCalledTimes(2)
    expect(socket.listenerCount("notification.created")).toBe(1)
    expect(socket.auth).toEqual({ accessToken: "new" })
  })
})
