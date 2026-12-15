import { QueryClient, QueryCache } from "@tanstack/react-query"
import { ME_QUERY_KEY } from "@/shared/config/auth.config"
import { clearAccessToken } from "@/shared/lib/auth/session"

type ApiError = Error & { status?: number; sessionIsCurrent?: boolean }

export const createQueryClient = () => {
  const cache = new QueryClient({
    defaultOptions: {
      queries: {
        refetchOnWindowFocus: false,
        refetchOnMount: false,
        //gcTime: 10000 // если нет подписчиков - удалить всё нафик...
        staleTime: 5 * 60 * 1000,
        retry: false, // в useMeQuery не отрабатывает
      },
    },
    queryCache: new QueryCache({
      onError: (error: ApiError) => {
        // A late response from a previous session must not erase a newer login.
        if (error.status === 401 && error.sessionIsCurrent !== false) {
          clearAccessToken()
          cache.setQueryData(ME_QUERY_KEY, null)
        }
      },
    }),
  })
  return cache
}

// Existing browser-side mutations share this instance. Never reuse it for SSR:
// initialData from one request could otherwise leak into another page render.
export const queryClient = createQueryClient()

export const getQueryClient = () => (typeof window === "undefined" ? createQueryClient() : queryClient)
