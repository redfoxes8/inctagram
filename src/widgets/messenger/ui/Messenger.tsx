"use client"

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import Link from "next/link"
import { MessengerClient } from "@/entities/messenger/api/messenger-client"
import { useMessengerClient, useMessengerState } from "@/entities/messenger/model/context"
import {
  emptyChat,
  isOwnMessage,
  validText,
  visibleConversations,
  type Conversation,
} from "@/entities/messenger/model/types"
import { useSearchUsers } from "@/features/search-users/api/search-users"
import { useMeQuery } from "@/features/auth/api/use-me"
import { Button, Input } from "@/shared/ui"
import { Icon } from "@/shared/ui/Icon"
import { formatConversationActivity } from "@/widgets/messenger/lib/format-message-time"
import { PeerAvatar } from "@/widgets/messenger/ui/PeerAvatar"
import { MessageBubble } from "@/widgets/messenger/ui/MessageBubble"
import s from "./Messenger.module.css"

export function Messenger() {
  const client = useMessengerClient()
  const { data: me } = useMeQuery()
  return client ? (
    <MessengerContent key={client.userId} client={client} />
  ) : (
    <p role="status">{me ? "Connecting to Messenger…" : "Sign in to connect to Messenger."}</p>
  )
}

function MessengerContent({ client }: { client: MessengerClient }) {
  const state = useMessengerState(client)
  const params = useSearchParams()
  const router = useRouter()
  const peer = params.get("peer")
  const withUser = params.get("with")
  const id = params.get("conversation") ?? undefined
  const hasConversation = state.conversations.some((c) => c.id === id)
  const dialogs = visibleConversations(state.conversations)
  const [openingError, setOpeningError] = useState("")
  const [attempt, setAttempt] = useState(0)
  const [input, setInput] = useState("")
  const [debounced, setDebounced] = useState("")
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(input.trim()), 350)
    return () => clearTimeout(timer)
  }, [input])
  const searchReady = input.trim() === debounced && Boolean(debounced)
  const search = useSearchUsers(searchReady ? debounced : "")
  const users = searchReady
    ? [
        ...new Map(
          (search.data?.pages.flatMap((page) => page.items) ?? [])
            .filter((user) => user.userId !== client.userId)
            .map((user) => [user.userId, user]),
        ).values(),
      ]
    : []

  useEffect(() => {
    if (!peer || state.status !== "ready") return
    let cancelled = false
    void client
      .open(peer)
      .then((conversationId) => {
        if (!cancelled) {
          setOpeningError("")
          router.replace(
            `/messenger?conversation=${encodeURIComponent(conversationId)}&with=${encodeURIComponent(peer)}`,
          )
        }
      })
      .catch((error: Error) => {
        if (!cancelled) setOpeningError(error.message)
      })
    return () => {
      cancelled = true
    }
  }, [client, peer, state.status, attempt, router])
  useEffect(() => {
    if (peer || !id || !withUser || state.status !== "ready" || hasConversation) return
    // Restore peer metadata on a deep-link reload, even beyond the first list page.
    let cancelled = false
    void client
      .open(withUser)
      .then((restoredId) => {
        if (!cancelled && restoredId !== id)
          router.replace(
            `/messenger?conversation=${encodeURIComponent(restoredId)}&with=${encodeURIComponent(withUser)}`,
          )
      })
      .catch((error: Error) => {
        if (!cancelled) setOpeningError(error.message)
      })
    return () => {
      cancelled = true
    }
  }, [client, peer, id, withUser, state.status, hasConversation, router])
  useEffect(() => {
    client.activate(id)
    return () => client.activate(undefined)
  }, [client, id])
  const conversation = state.conversations.find((c) => c.id === id)

  return (
    <section className={s.page} aria-labelledby="messenger-title">
      <h1 id="messenger-title" className="h1">
        Messenger
      </h1>
      {state.status !== "ready" && (
        <div role="status" className={s.connection}>
          {state.status === "unauthorized"
            ? "Your session has expired."
            : state.status === "connecting"
              ? "Connecting…"
              : "Reconnecting… Your text is saved in this session."}
          {state.status === "unauthorized" ? (
            <Link href="/login">Sign in</Link>
          ) : (
            <Button variant="ghost" onClick={client.reconnect}>
              Retry connection
            </Button>
          )}
        </div>
      )}
      {state.error && (
        <div role="alert" className={s.error}>
          {state.error}
          <Button variant="ghost" onClick={() => void client.list()}>
            Retry conversations
          </Button>
        </div>
      )}
      <div className={`${s.messenger} ${id || peer ? s.withChat : s.unselected}`}>
        <aside className={s.sidebar} aria-label="Conversations and user search">
          <div className={s.search}>
            <div className={s.searchField}>
              <Icon name="search-outline" className={s.searchIcon} width={20} height={20} />
              <Input
                className={s.searchInput}
                type="search"
                aria-label="Search users by username"
                placeholder="Input search"
                value={input}
                maxLength={100}
                onChange={(event) => setInput(event.target.value)}
              />
            </div>
          </div>
          <div className={s.dialogs}>
            {input.trim() && (
              <section aria-label="User search results" className={s.searchResults}>
                <h2 className="bold_text_14">Users</h2>
                {(!searchReady || search.isLoading) && <p role="status">Searching…</p>}
                {searchReady && search.isError && (
                  <p role="alert">
                    Could not search users.{" "}
                    <Button variant="ghost" onClick={() => void search.refetch()}>
                      Retry search
                    </Button>
                  </p>
                )}
                {searchReady && search.isSuccess && users.length === 0 && <p>No users found.</p>}
                <ul className={s.list}>
                  {users.map((user) => (
                    <li key={user.userId}>
                      <Link className={s.row} href={`/messenger?peer=${encodeURIComponent(user.userId)}`}>
                        <PeerAvatar peer={user} />
                        <span>{user.username}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
                {searchReady && search.hasNextPage && (
                  <Button variant="ghost" disabled={search.isFetching} onClick={() => void search.fetchNextPage()}>
                    Load more users
                  </Button>
                )}
              </section>
            )}
            <h2 className={input.trim() ? `${s.listTitle} bold_text_14` : s.srOnly}>Conversations</h2>
            {!state.listed && state.listing && <p role="status">Loading conversations…</p>}
            {state.listed && dialogs.length === 0 && (
              <p className={s.empty}>No conversations yet. Search for a user to send your first message.</p>
            )}
            <ul className={s.list} aria-label="Conversations">
              {dialogs.map((c) => (
                <li key={c.id}>
                  <Link
                    href={`/messenger?conversation=${encodeURIComponent(c.id)}&with=${encodeURIComponent(c.peer.userId)}`}
                    className={`${s.row} ${c.id === id ? s.selected : ""}`}
                    aria-current={c.id === id ? "true" : undefined}
                  >
                    <PeerAvatar peer={c.peer} />
                    <span className={s.rowText}>
                      <span className={s.rowTop}>
                        <span className={s.username} title={c.peer.username ?? "Unavailable user"}>
                          {c.peer.username ?? "Unavailable user"}
                        </span>
                        <time
                          className={s.activity}
                          dateTime={c.lastActivityAt}
                          title={new Date(c.lastActivityAt).toLocaleString()}
                        >
                          {formatConversationActivity(c.lastActivityAt)}
                        </time>
                      </span>
                      <span className={s.preview}>
                        {c.lastMessage && isOwnMessage(c.lastMessage, client.userId) ? "You: " : ""}
                        {c.lastMessage?.text ?? "No messages yet"}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            {state.nextCursor && (
              <Button variant="ghost" disabled={state.listing} onClick={() => void client.list(true)}>
                Load more conversations
              </Button>
            )}
          </div>
        </aside>
        <div className={s.chatArea}>
          {peer ? (
            <div className={s.empty}>
              <Link href="/messenger">Back to conversations</Link>
              {openingError ? (
                <p role="alert">
                  {openingError}
                  <Button variant="ghost" disabled={state.status !== "ready"} onClick={() => setAttempt((n) => n + 1)}>
                    Retry open
                  </Button>
                </p>
              ) : (
                <p role="status">Opening conversation…</p>
              )}
            </div>
          ) : id ? (
            <>
              <ConversationView key={id} client={client} id={id} conversation={conversation} />
              {!conversation && openingError && (
                <p role="alert" className={s.error}>
                  {openingError}
                </p>
              )}
            </>
          ) : (
            <p className={s.placeholder}>Choose who you would like to talk to</p>
          )}
        </div>
      </div>
    </section>
  )
}

function ConversationView({
  client,
  id,
  conversation,
}: {
  client: MessengerClient
  id: string
  conversation?: Conversation
}) {
  const state = useMessengerState(client)
  const chat = state.chats[id] ?? emptyChat()
  const pending = state.pending.find((p) => p.conversationId === id)
  const viewport = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const sticky = useRef(true)
  const prepend = useRef<{ height: number; top: number; anchor?: { id: string; offset: number } } | null>(null)
  const initializedScroll = useRef(false)
  const [readingAbove, setReadingAbove] = useState(false)
  useLayoutEffect(() => {
    const input = inputRef.current
    if (!input) return
    input.style.height = "24px"
    input.style.height = `${Math.min(96, input.scrollHeight)}px`
  }, [chat.draft])
  useEffect(() => {
    const el = viewport.current
    if (!el) return
    // Keep a reader who was at the end there when the viewport/keyboard changes size.
    // Otherwise shrinking a previously non-scrolling history leaves a stale sticky flag.
    const observer = new ResizeObserver(() => {
      if (sticky.current) el.scrollTop = el.scrollHeight
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    const el = viewport.current
    if (!el) return
    if (prepend.current && chat.loading) return
    if (prepend.current) {
      const saved = prepend.current
      const anchor = [...el.querySelectorAll<HTMLElement>("[data-message-id]")].find(
        (node) => node.dataset.messageId === saved.anchor?.id,
      )
      el.scrollTop =
        anchor && saved.anchor
          ? el.scrollTop + anchor.getBoundingClientRect().top - el.getBoundingClientRect().top - saved.anchor.offset
          : saved.top + el.scrollHeight - saved.height
      prepend.current = null
    } else if (sticky.current || (!initializedScroll.current && chat.initialized)) {
      el.scrollTop = el.scrollHeight
      initializedScroll.current = chat.initialized
    }
  }, [chat.messages, chat.initialized, chat.loading])
  const available = conversation?.peer.state === "ACTIVE" && conversation.peer.userId !== client.userId
  const canSend = available && state.status === "ready" && validText(chat.draft) && !pending
  const draftLength = Array.from(chat.draft).length
  const showCount = draftLength >= 1800 || (Boolean(chat.draft.trim()) && !validText(chat.draft))
  const older = async () => {
    const el = viewport.current
    if (el) {
      const top = el.getBoundingClientRect().top
      const anchor = [...el.querySelectorAll<HTMLElement>("[data-message-id]")].find(
        (node) => node.getBoundingClientRect().bottom > top,
      )
      prepend.current = {
        height: el.scrollHeight,
        top: el.scrollTop,
        ...(anchor?.dataset.messageId
          ? { anchor: { id: anchor.dataset.messageId, offset: anchor.getBoundingClientRect().top - top } }
          : {}),
      }
    }
    await client.older(id)
  }
  return (
    <>
      <header className={s.chatHeader}>
        <Link href="/messenger" className={s.back} aria-label="Back to conversations">
          <Icon name="arrow-back-outline" />
        </Link>
        {conversation && (
          <>
            <PeerAvatar peer={conversation.peer} />
            <Link
              className={s.peerName}
              href={`/profile/${encodeURIComponent(conversation.peer.userId)}`}
              title={conversation.peer.username ?? "Unavailable user"}
            >
              {conversation.peer.username ?? "Unavailable user"}
            </Link>
          </>
        )}
        <Button
          variant="ghost"
          className={s.refresh}
          aria-label="Refresh messages"
          title="Refresh messages"
          disabled={state.status !== "ready" || chat.loading}
          onClick={() => void client.sync(id)}
        >
          <span aria-hidden="true">↻</span>
        </Button>
      </header>
      <div
        ref={viewport}
        className={s.history}
        role="region"
        aria-label="Message history"
        tabIndex={0}
        onScroll={() => {
          const el = viewport.current!
          sticky.current = el.scrollHeight - el.scrollTop - el.clientHeight < 72
          setReadingAbove(!sticky.current)
        }}
      >
        {chat.nextBeforeSeq && (
          <Button variant="ghost" disabled={chat.loading || state.status !== "ready"} onClick={() => void older()}>
            Load previous messages
          </Button>
        )}
        {chat.loading && <p role="status">Loading messages…</p>}
        {chat.error && (
          <p role="alert" className={s.error}>
            {chat.error}
            <Button variant="ghost" disabled={state.status !== "ready"} onClick={() => void client.sync(id)}>
              Retry history
            </Button>
          </p>
        )}
        {chat.initialized && !chat.messages.length && (
          <p role="status" className={s.srOnly}>
            No messages yet. Send the first message.
          </p>
        )}
        <ol className={s.messages}>
          {chat.messages.map((message) => (
            <MessageBubble key={message.id} message={message} currentUserId={client.userId} peer={conversation?.peer} />
          ))}
        </ol>
      </div>
      {readingAbove && (
        <Button
          variant="ghost"
          onClick={() => {
            sticky.current = true
            if (viewport.current) viewport.current.scrollTop = viewport.current.scrollHeight
            setReadingAbove(false)
          }}
        >
          Go to latest messages
        </Button>
      )}
      {conversation && !available && (
        <p role="status" className={s.error}>
          This user is unavailable for messaging. You can still read the history.
        </p>
      )}
      {pending && (
        <div className={s.pending} role="status">
          <span>
            {pending.status === "sending" ? "Sending…" : (pending.error ?? "Delivery is unconfirmed. Retry safely.")}
          </span>
          <p className={s.pendingText}>{pending.text}</p>
          {pending.status !== "sending" && (
            <Button variant="ghost" disabled={state.status !== "ready"} onClick={() => void client.retry(pending)}>
              Retry same message
            </Button>
          )}
          {pending.status === "failed" && (
            <Button variant="ghost" onClick={() => client.dismiss(pending)}>
              Edit message
            </Button>
          )}
        </div>
      )}
      <form
        className={`${s.composer} ${showCount ? s.withCount : ""}`}
        onSubmit={(event) => {
          event.preventDefault()
          if (canSend) void client.send(id)
        }}
      >
        <label className={s.composeLabel}>
          <span className={s.srOnly}>Message</span>
          <textarea
            ref={inputRef}
            aria-label="Message"
            placeholder="Type Message..."
            rows={1}
            value={chat.draft}
            disabled={!available}
            aria-invalid={Boolean(chat.draft) && !validText(chat.draft)}
            aria-describedby="message-count"
            onChange={(event) => client.setDraft(id, event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault()
                if (canSend) void client.send(id)
              }
            }}
          />
          <span id="message-count" className={showCount ? s.count : s.srOnly}>
            {draftLength}/2000
          </span>
        </label>
        <Button className={s.send} type="submit" variant="ghost" disabled={!canSend}>
          Send message
        </Button>
      </form>
    </>
  )
}
