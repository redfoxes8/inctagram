import { Manager, type Socket } from "socket.io-client"

/** One transport per authenticated application session, with independently authenticated namespaces. */
export class GatewaySocketSession {
  private readonly manager: Manager
  private readonly sockets = new Map<string, Socket>()
  private disposed = false

  constructor(gatewayUrl = process.env.NEXT_PUBLIC_GATEWAY_URL ?? "https://main-gateway-service.nymbi.org") {
    this.manager = new Manager(new URL(gatewayUrl).origin, {
      path: "/socket.io",
      transports: ["websocket"],
      autoConnect: false,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 30000,
    })
  }

  socket(namespace: "/messenger" | "/notifications", accessToken: string): Socket {
    if (this.disposed) throw new Error("Realtime session has ended")
    if (this.sockets.has(namespace)) throw new Error(`Namespace ${namespace} already has an owner`)
    const socket = this.manager.socket(namespace, { auth: { accessToken } })
    this.sockets.set(namespace, socket)
    return socket
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    // Socket.disconnect() closes the transport only after the final active namespace leaves.
    for (const socket of this.sockets.values()) socket.disconnect()
    this.sockets.clear()
  }
}
