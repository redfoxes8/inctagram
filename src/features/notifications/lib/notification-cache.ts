import type { InfiniteData, QueryClient } from "@tanstack/react-query"
import { notificationsQueryKeys } from "@/features/notifications/api/notifications-api"
import type { GetNotificationsResponse } from "@/features/notifications/model/types"
import type { NotificationHandlers } from "@/features/notifications/lib/notification-socket"

export function notificationHandlers(cache: QueryClient): NotificationHandlers {
  return {
    onNotification: ({ notification, unseenCount }) => {
      cache.setQueryData(notificationsQueryKeys.unseenCount(), { unseenCount })
      cache.setQueryData<InfiniteData<GetNotificationsResponse>>(notificationsQueryKeys.history(), (old) => {
        if (!old?.pages.length || old.pages.some((page) => page.items.some((item) => item.id === notification.id)))
          return old
        const [first, ...rest] = old.pages
        return { ...old, pages: [{ ...first!, items: [notification, ...first!.items] }, ...rest] }
      })
    },
    onUnseenCount: ({ unseenCount }) => {
      cache.setQueryData(notificationsQueryKeys.unseenCount(), { unseenCount })
    },
    onResyncRequired: () => {
      void cache.invalidateQueries({ queryKey: notificationsQueryKeys.all })
    },
  }
}
