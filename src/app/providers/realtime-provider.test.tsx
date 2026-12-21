import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { RealtimeProvider } from "@/app/providers/realtime-provider"

const h = vi.hoisted(() => ({
  state: null as unknown,
  effect: undefined as (() => () => void) | undefined,
  me: vi.fn(),
  refresh: vi.fn(),
  cache: { setQueryData: vi.fn(), cancelQueries: vi.fn(), removeQueries: vi.fn() },
  transports: [] as { socket: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn> }[],
  notifications: [] as {
    connect: ReturnType<typeof vi.fn>
    disconnect: ReturnType<typeof vi.fn>
    updateToken: ReturnType<typeof vi.fn>
    refresh: ReturnType<typeof vi.fn>
    refreshToken: () => Promise<string | null>
  }[],
  instances: [] as {
    userId: string
    start: ReturnType<typeof vi.fn>
    dispose: ReturnType<typeof vi.fn>
    refresh: ReturnType<typeof vi.fn>
    updateToken: ReturnType<typeof vi.fn>
    refreshToken: () => Promise<string | null>
  }[],
  token: "token-A" as string | null,
}))
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: () => [
    h.state,
    (value: unknown) => {
      h.state = value
    },
  ],
  useEffect: (effect: () => () => void) => {
    h.effect = effect
  },
}))
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => h.cache }))
vi.mock("@/features/auth/api/use-me", () => ({ fetchCurrentUser: () => h.me() }))
vi.mock("@/shared/lib/auth/session", () => ({
  getAccessToken: () => h.token,
  clearAccessToken: () => {
    h.token = null
    window.dispatchEvent(new Event("auth-changed"))
  },
}))
vi.mock("@/shared/lib/auth/refresh-session", () => ({
  refreshSession: (before: (t: string) => void) => h.refresh(before),
}))
vi.mock("@/entities/messenger/api/messenger-client", () => ({
  MessengerClient: class {
    start = vi.fn()
    dispose = vi.fn()
    refresh = vi.fn()
    updateToken = vi.fn()
    constructor(
      public userId: string,
      _socket: unknown,
      public refreshToken: () => Promise<string | null>,
    ) {
      h.instances.push(this)
    }
  },
}))
vi.mock("@/shared/lib/realtime/gateway-session", () => ({
  GatewaySocketSession: class {
    socket = vi.fn((namespace: string) => ({ namespace }))
    dispose = vi.fn()
    constructor() {
      h.transports.push(this)
    }
  },
}))
vi.mock("@/features/notifications/lib/notification-socket", () => ({
  NotificationSocket: class {
    connect = vi.fn()
    disconnect = vi.fn()
    updateToken = vi.fn()
    refresh = vi.fn()
    constructor(
      _socket: unknown,
      _handlers: unknown,
      public refreshToken: () => Promise<string | null>,
    ) {
      h.notifications.push(this)
    }
  },
}))
vi.mock("@/features/notifications/lib/notification-cache", () => ({ notificationHandlers: () => ({}) }))
vi.mock("@/features/notifications/api/notifications-api", () => ({
  notificationsQueryKeys: { all: ["notifications"] },
}))
const me = (userId: string) => ({ userId })
async function settle() {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}
function start() {
  RealtimeProvider({ children: "app" })
  return h.effect!()
}
function change(token: string | null) {
  h.token = token
  window.dispatchEvent(new Event("auth-changed"))
}
beforeEach(() => {
  h.state = null
  h.instances = []
  h.transports = []
  h.notifications = []
  h.token = "token-A"
  h.me.mockReset().mockResolvedValue(me("A"))
  h.refresh.mockReset()
  h.cache.cancelQueries.mockReset()
  h.cache.removeQueries.mockReset()
  vi.stubGlobal("window", new EventTarget())
  vi.stubGlobal("document", Object.assign(new EventTarget(), { visibilityState: "visible" }))
})
afterEach(() => vi.unstubAllGlobals())

describe("Realtime session ownership (mocked React lifecycle)", () => {
  it("owns exactly two namespaces in one transport and closes both on logout", async () => {
    const cleanup = start()
    await settle()
    expect(h.transports).toHaveLength(1)
    expect(h.transports[0]?.socket.mock.calls).toEqual([
      ["/messenger", "token-A"],
      ["/notifications", "token-A"],
    ])
    expect(h.notifications[0]?.connect).toHaveBeenCalledTimes(1)
    change(null)
    expect(h.instances[0]?.dispose).toHaveBeenCalledTimes(1)
    expect(h.notifications[0]?.disconnect).toHaveBeenCalledTimes(1)
    expect(h.transports[0]?.dispose).toHaveBeenCalledTimes(1)
    expect(h.cache.cancelQueries).toHaveBeenLastCalledWith({ queryKey: ["notifications"] })
    expect(h.cache.removeQueries).toHaveBeenLastCalledWith({ queryKey: ["notifications"] })
    cleanup()
  })
  it("shares simultaneous namespace refresh failures and reauthenticates both without replacing their data owners", async () => {
    const cleanup = start()
    await settle()
    let finish!: () => void
    h.refresh.mockImplementation(
      (before: (token: string) => void) =>
        new Promise<string>((resolve) => {
          finish = () => {
            before("rotated")
            change("rotated")
            resolve("rotated")
          }
        }),
    )
    const first = h.instances[0]!.refreshToken()
    const second = h.notifications[0]!.refreshToken()
    expect(first).toBe(second)
    expect(h.refresh).toHaveBeenCalledTimes(1)
    finish()
    expect(await first).toBe("rotated")
    expect(await second).toBe("rotated")
    expect(h.instances[0]?.updateToken).toHaveBeenCalledExactlyOnceWith("rotated")
    expect(h.notifications[0]?.updateToken).toHaveBeenCalledExactlyOnceWith("rotated")
    expect(h.instances[0]?.dispose).not.toHaveBeenCalled()
    expect(h.notifications[0]?.disconnect).not.toHaveBeenCalled()
    expect(h.transports).toHaveLength(1)
    expect(h.me).toHaveBeenCalledTimes(2)
    cleanup()
  })
  it("does not leave extra connections after Strict Mode effect replay", async () => {
    start()()
    const cleanup = start()
    await settle()
    expect(h.transports).toHaveLength(1)
    expect(h.instances).toHaveLength(1)
    expect(h.notifications).toHaveLength(1)
    cleanup()
    expect(h.transports[0]?.dispose).toHaveBeenCalledTimes(1)
  })
  it("terminates both channels if identity verification rejects a refreshed session", async () => {
    const cleanup = start()
    await settle()
    h.refresh.mockImplementation(async (before: (token: string) => void) => {
      before("rotated")
      change("rotated")
      return "rotated"
    })
    h.me.mockRejectedValueOnce(Object.assign(new Error("expired session"), { status: 401 }))
    expect(await h.notifications[0]!.refreshToken()).toBeNull()
    expect(h.instances[0]?.dispose).toHaveBeenCalledTimes(1)
    expect(h.notifications[0]?.disconnect).toHaveBeenCalledTimes(1)
    expect(h.transports[0]?.dispose).toHaveBeenCalledTimes(1)
    expect(h.token).toBeNull()
    cleanup()
  })
  it("keeps a single connection across focus/navigation and disposes immediately on logout", async () => {
    const cleanup = start()
    await settle()
    const a = h.instances[0]!
    expect(a.start).toHaveBeenCalledTimes(1)
    window.dispatchEvent(new Event("focus"))
    await settle()
    expect(h.instances).toHaveLength(1)
    change(null)
    expect(a.dispose).toHaveBeenCalledTimes(1)
    expect(h.state).toBeNull()
    cleanup()
  })
  it("replaces accounts without exposing the previous chat instance while /me is loading", async () => {
    const cleanup = start()
    await settle()
    const a = h.instances[0]!
    let complete!: (v: unknown) => void
    h.me.mockReturnValueOnce(
      new Promise((resolve) => {
        complete = resolve
      }),
    )
    change("token-B")
    expect(a.dispose).toHaveBeenCalledTimes(1)
    expect(h.state).toBeNull()
    complete(me("B"))
    await settle()
    expect(h.instances[1]?.userId).toBe("B")
    cleanup()
  })
  it("ignores a late identity response for a replaced token", async () => {
    let complete!: (v: unknown) => void
    h.me.mockReturnValueOnce(
      new Promise((resolve) => {
        complete = resolve
      }),
    )
    const cleanup = start()
    h.me.mockResolvedValueOnce(me("B"))
    change("token-B")
    await settle()
    complete(me("A"))
    await settle()
    expect(h.instances.map((i) => i.userId)).toEqual(["B"])
    cleanup()
  })
  it("rotates a token without destroying drafts or pending sends, then verifies its user", async () => {
    const cleanup = start()
    await settle()
    const a = h.instances[0]!
    h.refresh.mockImplementation(async (before: (t: string) => void) => {
      before("rotated")
      change("rotated")
      return "rotated"
    })
    expect(await a.refreshToken()).toBe("rotated")
    expect(h.instances).toHaveLength(1)
    expect(a.dispose).not.toHaveBeenCalled()
    cleanup()
  })
  it("does not reconnect an old account when refresh overlaps a login in another tab", async () => {
    const cleanup = start()
    await settle()
    const a = h.instances[0]!
    let complete!: (v: unknown) => void
    h.refresh.mockImplementation(async (before: (t: string) => void) => {
      before("rotated")
      change("rotated")
      return "rotated"
    })
    h.me.mockReturnValueOnce(
      new Promise((resolve) => {
        complete = resolve
      }),
    )
    const refreshing = a.refreshToken()
    await settle()
    h.me.mockResolvedValueOnce(me("B"))
    change("token-B")
    await settle()
    complete(me("A"))
    expect(await refreshing).toBeNull()
    expect(h.token).toBe("token-B")
    expect(h.instances.at(-1)?.userId).toBe("B")
    cleanup()
  })
  it("retries identity verification on focus after a transient failure", async () => {
    h.me.mockRejectedValueOnce(new Error("offline"))
    const cleanup = start()
    await settle()
    expect(h.instances).toEqual([])
    window.dispatchEvent(new Event("focus"))
    await settle()
    expect(h.instances[0]?.userId).toBe("A")
    cleanup()
  })
  it("removes focus/session listeners on unmount and ignores outstanding identity resolution", async () => {
    let complete!: (v: unknown) => void
    h.me.mockReturnValueOnce(
      new Promise((resolve) => {
        complete = resolve
      }),
    )
    const cleanup = start()
    cleanup()
    complete(me("A"))
    await settle()
    change("B")
    window.dispatchEvent(new Event("focus"))
    expect(h.instances).toEqual([])
    expect(h.me).toHaveBeenCalledTimes(1)
  })
})
