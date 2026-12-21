import type { Socket } from "socket.io-client"
import {
  advanceSeq,
  emptyChat,
  mergeMessages,
  pendingMatches,
  validText,
  type Ack,
  type Chat,
  type Conversation,
  type HistoryPage,
  type Message,
  type MessageCreated,
  type MessengerState,
  type Pending,
} from "@/entities/messenger/model/types"

const initialState = (): MessengerState => ({
  status: "connecting",
  conversations: [],
  chats: {},
  pending: [],
  nextCursor: null,
  listing: false,
  listed: false,
})
const errorText: Record<string, string> = {
  BAD_REQUEST: "Check the message: use 1–2000 characters, without invalid characters.",
  UNAUTHORIZED: "Your session has expired. Please sign in again.",
  FORBIDDEN: "This user is unavailable for messaging.",
  NOT_FOUND: "This conversation is unavailable.",
  CONFLICT: "This message key was already used. Refresh the conversation.",
  SERVICE_UNAVAILABLE: "Messenger is temporarily unavailable. Please retry.",
}
export class MessengerError extends Error {
  constructor(public code: string) {
    super(errorText[code] ?? "The result is unknown. Retry safely with the same message.")
  }
}

// One instance per authenticated session, owned by the application provider.
export class MessengerClient {
  private state = initialState()
  private listeners = new Set<() => void>()
  private disposed = false
  private started = false
  private epoch = 0
  private retryTimer?: ReturnType<typeof setTimeout>
  private retryDelay = 1000
  private refreshing?: Promise<void>
  private listVersion = 0
  private syncs = new Map<string, { epoch: number; task: Promise<void>; live: Message[] }>()
  private active?: string

  constructor(
    public readonly userId: string,
    private socket: Socket,
    private refreshToken: () => Promise<string | null>,
  ) {}

  getSnapshot = () => this.state
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  private patch(update: Partial<MessengerState>) {
    if (this.disposed) return
    this.state = { ...this.state, ...update }
    this.listeners.forEach((listener) => listener())
  }
  private chat(id: string) {
    return this.state.chats[id] ?? emptyChat()
  }
  private patchChat(id: string, update: Partial<Chat>) {
    this.patch({ chats: { ...this.state.chats, [id]: { ...this.chat(id), ...update } } })
  }

  start() {
    if (this.started || this.disposed) return
    this.started = true
    this.socket.on("messenger.ready", this.onReady)
    this.socket.on("messenger.message.created", this.onMessage)
    this.socket.on("disconnect", this.onDisconnect)
    this.socket.on("connect_error", this.onConnectError)
    this.socket.connect()
  }
  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.epoch++
    clearTimeout(this.retryTimer)
    this.socket.off("messenger.ready", this.onReady)
    this.socket.off("messenger.message.created", this.onMessage)
    this.socket.off("disconnect", this.onDisconnect)
    this.socket.off("connect_error", this.onConnectError)
    this.socket.disconnect()
    this.syncs.forEach((sync) => {
      sync.live.length = 0
    })
    this.syncs.clear()
    this.state = initialState()
    this.listeners.forEach((listener) => listener())
    this.listeners.clear()
  }
  private onReady = () => {
    clearTimeout(this.retryTimer)
    this.retryTimer = undefined
    this.retryDelay = 1000
    this.epoch++
    this.patch({ status: "ready", error: undefined })
    if (this.active) void this.sync(this.active)
    void this.list()
  }
  private interrupt() {
    this.epoch++
    this.patch({
      status: "reconnecting",
      pending: this.state.pending.map((p) => (p.status === "sending" ? { ...p, status: "uncertain" } : p)),
    })
    // Keep received events even if the request they were buffered behind is interrupted.
    for (const [id, sync] of this.syncs) this.flushLive(id, sync.live)
  }
  private onDisconnect = (reason: string) => {
    this.interrupt()
    if (reason === "io server disconnect") this.scheduleReconnect()
  }
  private onConnectError = (error: Error & { data?: { code?: string } }) => {
    const code = error.data?.code
    if (code === "UNAUTHORIZED") {
      void this.reauthorize()
      return
    }
    this.patch({
      status: "reconnecting",
      error: code === "SERVICE_UNAVAILABLE" ? errorText.SERVICE_UNAVAILABLE : "Connecting to Messenger…",
    })
    if (!this.socket.active) this.scheduleReconnect()
  }
  private scheduleReconnect() {
    if (this.disposed || this.retryTimer) return
    this.retryTimer = setTimeout(
      () => {
        this.retryTimer = undefined
        if (!this.disposed) this.socket.connect()
      },
      this.retryDelay + Math.random() * this.retryDelay * 0.25,
    )
    this.retryDelay = Math.min(30000, this.retryDelay * 2)
  }
  private reauthorize() {
    if (this.refreshing) return this.refreshing
    this.interrupt()
    clearTimeout(this.retryTimer)
    this.retryTimer = undefined
    this.socket.disconnect()
    this.refreshing = Promise.resolve().then(async () => {
      try {
        const token = await this.refreshToken()
        if (this.disposed) return
        if (!token) {
          this.patch({ status: "unauthorized", error: errorText.UNAUTHORIZED })
          return
        }
        this.socket.auth = { accessToken: token }
        this.socket.connect()
      } catch {
        if (!this.disposed) {
          this.patch({ status: "offline", error: "Could not refresh the session. Retry connection." })
        }
      } finally {
        this.refreshing = undefined
      }
    })
    return this.refreshing
  }
  reconnect = () => {
    if (this.disposed) return
    if (this.state.status === "offline" || this.state.status === "unauthorized") {
      void this.reauthorize()
      return
    }
    clearTimeout(this.retryTimer)
    this.retryTimer = undefined
    this.socket.connect()
  }

  updateToken(accessToken: string) {
    if (this.disposed || (typeof this.socket.auth === "object" && this.socket.auth.accessToken === accessToken)) return
    this.socket.auth = { accessToken }
    if (!this.started || this.refreshing) return
    clearTimeout(this.retryTimer)
    this.retryTimer = undefined
    this.interrupt()
    this.socket.disconnect()
    this.socket.connect()
  }

  private async request<T>(event: string, payload: object): Promise<T> {
    if (this.disposed || this.state.status !== "ready") throw new MessengerError("OFFLINE")
    const epoch = this.epoch
    const ack = (await this.socket.timeout(10000).emitWithAck(event, payload)) as Ack<T>
    if (this.disposed || epoch !== this.epoch) throw new MessengerError("STALE")
    if (!ack.ok) {
      if (ack.error.code === "UNAUTHORIZED") void this.reauthorize()
      throw new MessengerError(ack.error.code)
    }
    return ack.data
  }

  async list(more = false) {
    if (this.state.status !== "ready" || (more && (this.state.listing || !this.state.nextCursor))) return
    const version = ++this.listVersion
    this.patch({ listing: true, error: undefined, ...(!more ? { nextCursor: null } : {}) })
    try {
      const page = await this.request<{ items: Conversation[]; nextCursor: string | null }>(
        "messenger.conversations.list",
        { pageSize: 20, cursor: more ? this.state.nextCursor : null },
      )
      if (version !== this.listVersion) return
      this.upsertConversations(page.items)
      this.patch({ nextCursor: page.nextCursor, listed: true })
    } catch (error) {
      if (version === this.listVersion) this.patch({ error: this.describe(error) })
    } finally {
      if (version === this.listVersion) this.patch({ listing: false })
    }
  }

  private upsertConversations(items: Conversation[]) {
    const merged = new Map(this.state.conversations.map((c) => [c.id, c]))
    for (const incoming of items) {
      const current = merged.get(incoming.id)
      // Both open and list snapshots can predate live events; peer state remains authoritative.
      merged.set(
        incoming.id,
        current && BigInt(current.lastSeq) > BigInt(incoming.lastSeq)
          ? {
              ...incoming,
              lastSeq: current.lastSeq,
              lastMessage: current.lastMessage,
              lastActivityAt: current.lastActivityAt,
            }
          : incoming,
      )
    }
    this.patch({
      conversations: [...merged.values()].sort(
        (a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt) || b.id.localeCompare(a.id),
      ),
    })
  }

  async open(peerUserId: string) {
    if (peerUserId === this.userId) throw new Error("You cannot send messages to yourself.")
    const { conversation } = await this.request<{ conversation: Conversation }>("messenger.conversation.open", {
      peerUserId,
    })
    this.upsertConversations([conversation])
    return conversation.id
  }
  activate(id?: string) {
    this.active = id
    if (id && this.state.status === "ready") void this.sync(id)
  }
  refresh = () => {
    if (this.state.status !== "ready") return
    void this.list()
    if (this.active) void this.sync(this.active)
  }

  private merge(id: string, items: Message[]) {
    const chat = this.chat(id)
    const messages = mergeMessages(chat.messages, items)
    this.patchChat(id, {
      messages,
      continuousSeq: chat.initialized ? advanceSeq(chat.continuousSeq, messages) : chat.continuousSeq,
    })
    for (const message of items) {
      const pending = this.state.pending.find((p) => pendingMatches(p, message))
      if (pending) {
        const current = this.chat(id)
        // A successful older send must never erase text typed after it.
        if (current.revision === pending.revision && current.draft === pending.text) this.setDraft(id, "")
        this.patch({ pending: this.state.pending.filter((p) => !pendingMatches(p, message)) })
      }
      this.patch({
        conversations: this.state.conversations
          .map((c) =>
            c.id === id && BigInt(message.seq) > BigInt(c.lastSeq)
              ? { ...c, lastSeq: message.seq, lastActivityAt: message.createdAt, lastMessage: message }
              : c,
          )
          .sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt) || b.id.localeCompare(a.id)),
      })
    }
  }
  private onMessage = ({ message }: MessageCreated) => {
    const sync = this.syncs.get(message.conversationId)
    if (sync?.epoch === this.epoch) sync.live.push(message)
    else this.merge(message.conversationId, [message])
    // Refresh the first page even for unknown/inactive conversations; old cursors expire.
    void this.list()
    const chat = this.chat(message.conversationId)
    if (chat.initialized && BigInt(message.seq) > BigInt(chat.continuousSeq)) void this.sync(message.conversationId)
  }

  private flushLive(id: string, live: Message[]) {
    if (live.length) this.merge(id, live.splice(0))
  }

  sync(id: string): Promise<void> {
    const existing = this.syncs.get(id)
    if (existing?.epoch === this.epoch) return existing.task
    if (this.state.status !== "ready") return Promise.resolve()
    const epoch = this.epoch
    const live: Message[] = []
    let completed = false
    // Install the lock before a request can deliver an overlapping live event.
    const task = Promise.resolve()
      .then(async () => {
        completed = await this.syncHistory(id, epoch)
      })
      .finally(() => {
        if (this.syncs.get(id)?.task !== task) return
        this.syncs.delete(id)
        if (this.disposed || epoch !== this.epoch) return
        // Release the lock and drain together, including events queued by the final history page.
        this.flushLive(id, live)
        this.patchChat(id, { loading: false })
        const chat = this.chat(id)
        const last = chat.messages.at(-1)
        if (completed && last && BigInt(last.seq) > BigInt(chat.continuousSeq)) {
          queueMicrotask(() => {
            void this.sync(id)
          })
        }
      })
    this.syncs.set(id, { epoch, task, live })
    return task
  }
  private async syncHistory(id: string, epoch: number): Promise<boolean> {
    if (this.disposed || epoch !== this.epoch) return false
    this.patchChat(id, { loading: true, error: undefined })
    try {
      if (!this.chat(id).initialized) {
        const page = await this.request<HistoryPage>("messenger.messages.list", { conversationId: id, pageSize: 50 })
        this.merge(id, page.items)
        const baseline = page.items[0] ? (BigInt(page.items[0].seq) - BigInt(1)).toString() : "0"
        this.patchChat(id, {
          initialized: true,
          continuousSeq: advanceSeq(baseline, this.chat(id).messages),
          nextBeforeSeq: page.nextBeforeSeq,
        })
      }
      let afterSeq = this.chat(id).continuousSeq
      let throughSeq: string | undefined
      // Always ask, including when the last live event was lost with no later event.
      do {
        const page = await this.request<HistoryPage>("messenger.messages.list", {
          conversationId: id,
          pageSize: 50,
          afterSeq,
          ...(throughSeq === undefined ? {} : { throughSeq }),
        })
        throughSeq ??= page.throughSeq
        this.merge(id, page.items)
        if (page.nextAfterSeq === null) break
        afterSeq = page.nextAfterSeq
      } while (!this.disposed && epoch === this.epoch)
      return true
    } catch (error) {
      if (epoch === this.epoch) this.patchChat(id, { error: this.describe(error) })
      return false
    }
  }
  async older(id: string) {
    const chat = this.chat(id)
    if (chat.loading || !chat.nextBeforeSeq) return
    const epoch = this.epoch
    this.patchChat(id, { loading: true, error: undefined })
    try {
      const page = await this.request<HistoryPage>("messenger.messages.list", {
        conversationId: id,
        pageSize: 50,
        beforeSeq: chat.nextBeforeSeq,
      })
      this.merge(id, page.items)
      this.patchChat(id, { nextBeforeSeq: page.nextBeforeSeq })
    } catch (error) {
      if (epoch === this.epoch) this.patchChat(id, { error: this.describe(error) })
    } finally {
      if (epoch === this.epoch) this.patchChat(id, { loading: false })
    }
  }
  setDraft(id: string, draft: string) {
    this.patchChat(id, { draft, revision: this.chat(id).revision + 1 })
  }
  async send(id: string) {
    const chat = this.chat(id)
    const conversation = this.state.conversations.find((c) => c.id === id)
    if (
      !conversation ||
      conversation.peer.userId === this.userId ||
      conversation.peer.state !== "ACTIVE" ||
      this.state.status !== "ready" ||
      !validText(chat.draft) ||
      this.state.pending.some((p) => p.conversationId === id)
    )
      return
    const pending: Pending = {
      conversationId: id,
      peerUserId: conversation.peer.userId,
      senderId: this.userId,
      clientMessageId: crypto.randomUUID(),
      text: chat.draft,
      revision: chat.revision,
      status: "sending",
    }
    this.patch({ pending: [...this.state.pending, pending] })
    await this.transmit(pending)
  }
  async retry(pending: Pending) {
    if (pending.status === "sending" || !this.state.pending.includes(pending)) return
    await this.transmit(pending)
  }
  private async transmit(pending: Pending) {
    if (this.state.status !== "ready") return
    const epoch = this.epoch
    this.patch({
      pending: this.state.pending.map((p) => (p === pending ? { ...p, status: "sending", error: undefined } : p)),
    })
    try {
      const { message } = await this.request<{ message: Message }>("messenger.message.send", {
        conversationId: pending.conversationId,
        peerUserId: pending.peerUserId,
        clientMessageId: pending.clientMessageId,
        text: pending.text,
      })
      this.merge(message.conversationId, [message])
      void this.list()
    } catch (error) {
      if (this.disposed || epoch !== this.epoch) return
      const uncertain =
        !(error instanceof MessengerError) ||
        ["SERVICE_UNAVAILABLE", "OFFLINE", "STALE", "UNAUTHORIZED"].includes(error.code)
      this.patch({
        pending: this.state.pending.map((p) =>
          pendingMatches(p, pending)
            ? { ...p, status: uncertain ? "uncertain" : "failed", error: this.describe(error) }
            : p,
        ),
      })
    }
  }
  dismiss(pending: Pending) {
    // Only definitive rejections can be abandoned; uncertain sends retain their key.
    if (pending.status === "failed") this.patch({ pending: this.state.pending.filter((p) => p !== pending) })
  }
  private describe(error: unknown) {
    return error instanceof MessengerError ? error.message : "The result is unknown. Please retry safely."
  }
}
