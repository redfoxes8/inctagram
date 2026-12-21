import { QueryClient, type InfiniteData } from "@tanstack/react-query"
import { describe, expect, it, vi } from "vitest"
import { notificationHandlers } from "@/features/notifications/lib/notification-cache"
import { notificationsQueryKeys } from "@/features/notifications/api/notifications-api"
import type { GetNotificationsResponse, NotificationItem } from "@/features/notifications/model/types"
vi.mock("@/shared/api/client", () => ({ client: { GET: vi.fn() } }))
const item = (id: string) =>
  ({
    id,
    type: "SUBSCRIPTION_ACTIVATED",
    createdAt: "2026-12-21T00:00:00Z",
    effectiveAt: "2026-12-21T00:00:00Z",
    seenAt: null,
  }) as NotificationItem

describe("bell event cache", () => {
  it("deduplicates publication against every loaded history page while updating the count", () => {
    const cache = new QueryClient()
    cache.setQueryData<InfiniteData<GetNotificationsResponse>>(notificationsQueryKeys.history(), {
      pages: [{ items: [item("one")] }, { items: [item("two")] }],
      pageParams: [undefined, "next"],
    })
    const handlers = notificationHandlers(cache)
    handlers.onNotification({ notification: item("two"), unseenCount: 2 })
    handlers.onNotification({ notification: item("three"), unseenCount: 3 })
    handlers.onNotification({ notification: item("three"), unseenCount: 3 })
    expect(
      cache
        .getQueryData<InfiniteData<GetNotificationsResponse>>(notificationsQueryKeys.history())
        ?.pages.flatMap((p) => p.items)
        .map((n) => n.id),
    ).toEqual(["three", "one", "two"])
    expect(cache.getQueryData(notificationsQueryKeys.unseenCount())).toEqual({ unseenCount: 3 })
    handlers.onUnseenCount({ unseenCount: 0 })
    expect(cache.getQueryData(notificationsQueryKeys.unseenCount())).toEqual({ unseenCount: 0 })
    cache.clear()
  })
  it("invalidates REST state when a namespace reconnects, including when history has never been opened", () => {
    const cache = new QueryClient()
    const invalidate = vi.spyOn(cache, "invalidateQueries")
    const handlers = notificationHandlers(cache)
    handlers.onNotification({ notification: item("new"), unseenCount: 1 })
    expect(cache.getQueryData(notificationsQueryKeys.history())).toBeUndefined()
    handlers.onResyncRequired()
    expect(invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey: notificationsQueryKeys.all })
    cache.clear()
  })
})
