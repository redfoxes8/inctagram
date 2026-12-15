import { useQuery } from "@tanstack/react-query"
import { client } from "@/shared/api/client"
import { MeResponse } from "@/features/auth/types"
import { ME_QUERY_KEY } from "@/shared/config/auth.config"
import { getAccessToken } from "@/shared/lib/auth/session"

export async function fetchCurrentUser(signal?: AbortSignal): Promise<MeResponse> {
  const tokenAtRequest = getAccessToken()
  const { data, error, response } = await client.GET("/api/v1/users/me", { signal })
  if (error || !data) {
    throw Object.assign(
      new Error(
        response.status === 401
          ? "Session was not confirmed. Please sign in again."
          : "Could not load the current user. Please try again.",
      ),
      {
        status: response.status,
        sessionIsCurrent: getAccessToken() === tokenAtRequest,
      },
    )
  }
  return data
}

export const meQueryOptions = () => ({
  queryKey: ME_QUERY_KEY,
  queryFn: ({ signal }: { signal: AbortSignal }) => fetchCurrentUser(signal),
  retry: false as const,
  staleTime: 1000 * 60 * 5,
  refetchOnWindowFocus: false as const,
  refetchOnReconnect: false as const,
})

export function useMeQuery() {
  return useQuery<MeResponse | null, Error>(meQueryOptions())
}
