import type { Socket } from "socket.io-client"
import type {
  NotificationCreatedWebSocketPayload,
  NotificationsUnseenCountWebSocketPayload,
} from "@/features/notifications/model/types"

export type NotificationHandlers = {
  onNotification: (payload: NotificationCreatedWebSocketPayload) => void
  onUnseenCount: (payload: NotificationsUnseenCountWebSocketPayload) => void
  onResyncRequired: () => void
}

export class NotificationSocket {
  private started = false
  private disposed = false
  private retryTimer?: ReturnType<typeof setTimeout>
  private retryDelay = 1000
  private refreshing?: Promise<void>
  private refreshFailed = false

  constructor(
    private readonly socket: Socket,
    private readonly handlers: NotificationHandlers,
    private readonly refreshToken: () => Promise<string | null>,
  ) {}

  connect() {
    if (this.started || this.disposed) return
    this.started = true
    this.socket.on("connect", this.onConnect)
    this.socket.on("disconnect", this.onDisconnect)
    this.socket.on("connect_error", this.onConnectError)
    this.socket.on("notification.created", this.onNotification)
    this.socket.on("notifications.unseen-count", this.onUnseenCount)
    this.socket.connect()
  }

  private onConnect = () => {
    this.cancelRetry()
    this.retryDelay = 1000
    this.handlers.onResyncRequired()
  }
  private onNotification = (payload: NotificationCreatedWebSocketPayload) => {
    if (!this.disposed) this.handlers.onNotification(payload)
  }
  private onUnseenCount = (payload: NotificationsUnseenCountWebSocketPayload) => {
    if (!this.disposed) this.handlers.onUnseenCount(payload)
  }
  private onDisconnect = (reason: string) => {
    if (reason === "io server disconnect") this.scheduleReconnect()
  }
  private onConnectError = (error: Error & { data?: { code?: string } }) => {
    // The existing notifications contract also uses the legacy Unauthorized message.
    if (error.data?.code === "UNAUTHORIZED" || error.message === "Unauthorized") void this.reauthorize()
    else if (!this.socket.active) this.scheduleReconnect()
  }

  private scheduleReconnect() {
    if (this.disposed || this.retryTimer || this.refreshing) return
    this.retryTimer = setTimeout(
      () => {
        this.retryTimer = undefined
        if (!this.disposed) this.socket.connect()
      },
      this.retryDelay + Math.random() * this.retryDelay * 0.25,
    )
    this.retryDelay = Math.min(30000, this.retryDelay * 2)
  }
  private cancelRetry() {
    clearTimeout(this.retryTimer)
    this.retryTimer = undefined
  }
  private reauthorize() {
    if (this.refreshing || this.disposed) return this.refreshing
    this.cancelRetry()
    this.socket.disconnect()
    this.refreshing = Promise.resolve().then(async () => {
      try {
        const accessToken = await this.refreshToken()
        if (this.disposed || !accessToken) return
        this.socket.auth = { accessToken }
        this.socket.connect()
      } catch {
        // Retry a temporary refresh failure on focus, rather than reconnecting with a stale JWT.
        this.refreshFailed = true
      } finally {
        this.refreshing = undefined
      }
    })
    return this.refreshing
  }

  updateToken(accessToken: string) {
    if (this.disposed || (typeof this.socket.auth === "object" && this.socket.auth.accessToken === accessToken)) return
    this.socket.auth = { accessToken }
    this.refreshFailed = false
    if (!this.started || this.refreshing) return
    this.cancelRetry()
    this.socket.disconnect()
    this.socket.connect()
  }

  refresh = () => {
    if (this.disposed) return
    if (this.refreshFailed) {
      this.refreshFailed = false
      void this.reauthorize()
    } else if (this.socket.connected) this.handlers.onResyncRequired()
  }

  disconnect() {
    if (this.disposed) return
    this.disposed = true
    this.cancelRetry()
    this.socket.off("connect", this.onConnect)
    this.socket.off("disconnect", this.onDisconnect)
    this.socket.off("connect_error", this.onConnectError)
    this.socket.off("notification.created", this.onNotification)
    this.socket.off("notifications.unseen-count", this.onUnseenCount)
    this.socket.disconnect()
  }
}
