import { client } from "@/shared/api/client"
import { clearAccessToken, getAccessToken, storeAccessToken } from "@/shared/lib/auth/session"

let inFlight: Promise<string | null> | undefined

/** Use the existing refresh cookie and token store; never revive a replaced session. */
export function refreshSession(beforeStore?: (token: string) => void): Promise<string | null> {
  if (inFlight) return inFlight
  const previous = getAccessToken()
  if (!previous) return Promise.resolve(null)
  inFlight = (async () => {
    const { data, response } = await client.POST("/api/v1/auth/refresh-token", {})
    if (getAccessToken() !== previous) return null
    if (response.status === 401) {
      clearAccessToken()
      return null
    }
    if (!data?.accessToken) throw new Error("Could not refresh session")
    beforeStore?.(data.accessToken)
    storeAccessToken(data.accessToken)
    return data.accessToken
  })().finally(() => {
    inFlight = undefined
  })
  return inFlight
}
