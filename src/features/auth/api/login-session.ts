import type { QueryClient } from "@tanstack/react-query"
import type { LoginResponse } from "@/features/auth/types"
import { meQueryOptions } from "@/features/auth/api/use-me"
import { ME_QUERY_KEY } from "@/shared/config/auth.config"
import { storeAccessToken } from "@/shared/lib/auth/session"

export async function completeLogin(cache: QueryClient, response: LoginResponse) {
  if (typeof response.accessToken !== "string" || !response.accessToken.trim()) {
    throw new Error("Invalid sign-in response: session token is missing.")
  }
  // Cancel anonymous/expired requests before installing the new session. Merely
  // invalidating an already pending /me can reuse that old unauthorized request.
  await cache.cancelQueries()
  cache.removeQueries({ predicate: (query) => query.queryKey[0] !== ME_QUERY_KEY[0] })
  cache.setQueryData(ME_QUERY_KEY, null)
  storeAccessToken(response.accessToken)
  // Await a real authenticated response in the SAME cache used by the boundary.
  return cache.fetchQuery({ ...meQueryOptions(), staleTime: 0 })
}
