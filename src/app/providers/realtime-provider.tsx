"use client"

import { useEffect, useState, type ReactNode } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { MessengerClient } from "@/entities/messenger/api/messenger-client"
import { MessengerContext } from "@/entities/messenger/model/context"
import { fetchCurrentUser } from "@/features/auth/api/use-me"
import { clearAccessToken, getAccessToken } from "@/shared/lib/auth/session"
import { refreshSession } from "@/shared/lib/auth/refresh-session"
import { ME_QUERY_KEY } from "@/shared/config/auth.config"
import { GatewaySocketSession } from "@/shared/lib/realtime/gateway-session"
import { NotificationSocket } from "@/features/notifications/lib/notification-socket"
import { notificationHandlers } from "@/features/notifications/lib/notification-cache"
import { notificationsQueryKeys } from "@/features/notifications/api/notifications-api"

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const [messenger, setMessenger] = useState<MessengerClient | null>(null)
  const cache = useQueryClient()
  useEffect(() => {
    let active: {
      messenger: MessengerClient
      notifications: NotificationSocket
      transport: GatewaySocketSession
    } | null = null
    let generation = 0
    let stopped = false
    let knownToken: string | null = null
    const disposeActive = () => {
      active?.messenger.dispose()
      active?.notifications.disconnect()
      active?.transport.dispose()
      active = null
    }
    const resolveSession = async () => {
      const token = getAccessToken()
      if (token === knownToken) return
      knownToken = token
      const version = ++generation
      disposeActive()
      setMessenger(null)
      void cache.cancelQueries({ queryKey: notificationsQueryKeys.all })
      cache.removeQueries({ queryKey: notificationsQueryKeys.all })
      if (!token) return
      try {
        // Confirm identity before exposing data, including after cross-tab account changes.
        const user = await fetchCurrentUser()
        if (stopped || version !== generation || getAccessToken() !== token) return
        if (!user.userId) throw new Error("The session has no user identifier")
        const transport = new GatewaySocketSession()
        let renewal: Promise<string | null> | undefined
        const renew = (): Promise<string | null> => {
          if (renewal) return renewal
          renewal = (async () => {
            const refreshed = await refreshSession((nextToken) => {
              if (!stopped && version === generation) knownToken = nextToken
            })
            if (!refreshed || stopped || version !== generation) return null
            try {
              const current = await fetchCurrentUser()
              if (stopped || version !== generation || getAccessToken() !== refreshed) return null
              if (current.userId !== user.userId) {
                clearAccessToken()
                cache.setQueryData(ME_QUERY_KEY, null)
                return null
              }
            } catch (error) {
              if (stopped || version !== generation || getAccessToken() !== refreshed) return null
              if ((error as { status?: number }).status !== 401) throw error
              clearAccessToken()
              cache.setQueryData(ME_QUERY_KEY, null)
              return null
            }
            // Reauthenticate both namespaces; each refresh initiator reconnects itself after renew resolves.
            instance.updateToken(refreshed)
            notifications.updateToken(refreshed)
            return refreshed
          })().finally(() => {
            renewal = undefined
          })
          return renewal
        }
        const instance = new MessengerClient(user.userId, transport.socket("/messenger", token), renew)
        const notifications = new NotificationSocket(
          transport.socket("/notifications", token),
          notificationHandlers(cache),
          renew,
        )
        active = { messenger: instance, notifications, transport }
        setMessenger(instance)
        notifications.connect()
        instance.start()
      } catch (error) {
        if (stopped || version !== generation) return
        knownToken = null
        if (version === generation && getAccessToken() === token && (error as { status?: number }).status === 401) {
          clearAccessToken()
          cache.setQueryData(ME_QUERY_KEY, null)
        }
      }
    }
    const sessionChanged = () => {
      void resolveSession()
    }
    const focus = () => {
      void resolveSession()
      active?.messenger.refresh()
      active?.notifications.refresh()
    }
    const visible = () => {
      if (document.visibilityState === "visible") focus()
    }
    void resolveSession()
    window.addEventListener("auth-changed", sessionChanged)
    window.addEventListener("storage", sessionChanged)
    window.addEventListener("focus", focus)
    document.addEventListener("visibilitychange", visible)
    return () => {
      stopped = true
      generation++
      disposeActive()
      window.removeEventListener("auth-changed", sessionChanged)
      window.removeEventListener("storage", sessionChanged)
      window.removeEventListener("focus", focus)
      document.removeEventListener("visibilitychange", visible)
    }
  }, [cache])
  return <MessengerContext.Provider value={messenger}>{children}</MessengerContext.Provider>
}
