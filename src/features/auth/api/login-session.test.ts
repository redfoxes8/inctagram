import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest"
import { completeLogin } from "@/features/auth/api/login-session"
import { fetchCurrentUser, meQueryOptions } from "@/features/auth/api/use-me"
import { createQueryClient, queryClient } from "@/shared/api/query-client"
import { UserMeResponseDtoAccountType } from "@/shared/api/schema"
import type { LoginResponse } from "@/features/auth/types"

vi.mock("@/shared/api/client", () => ({ client: { GET: vi.fn() } }))
import { client } from "@/shared/api/client"
const get = client.GET as unknown as Mock<(path: string, options?: { signal?: AbortSignal }) => Promise<unknown>>
const user = {
  userId: "test-user-id",
  username: "test_user",
  email: "user@example.invalid",
  accountType: UserMeResponseDtoAccountType.PERSONAL,
}
const success = () => ({ data: user, response: new Response() })
let values: Map<string, string>
beforeEach(() => {
  values = new Map()
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  })
  vi.stubGlobal("window", { dispatchEvent: vi.fn() })
})
afterEach(() => {
  vi.resetAllMocks()
  vi.unstubAllGlobals()
  queryClient.clear()
})

describe("login -> verified current user", () => {
  it("updates the supplied provider cache rather than an imported singleton and never accepts a cached guest result", async () => {
    const cache = createQueryClient()
    cache.setQueryData(["me"], null)
    queryClient.setQueryData(["me"], null)
    get.mockResolvedValueOnce(success())
    expect(await completeLogin(cache, { accessToken: "test-session" })).toEqual(user)
    expect(get).toHaveBeenCalledOnce()
    expect(get.mock.calls[0]?.[0]).toBe("/api/v1/users/me")
    expect(cache.getQueryData(["me"])).toEqual(user)
    expect(queryClient.getQueryData(["me"])).toBeNull()
    expect(localStorage.getItem("accessToken")).toBe("test-session")
    expect(window.dispatchEvent).toHaveBeenCalledWith(expect.objectContaining({ type: "auth-changed" }))
    cache.clear()
  })

  it("cancels the pre-login request and ignores its late 401 after the new authenticated /me succeeds", async () => {
    const cache = createQueryClient()
    let finish!: (value: unknown) => void
    let oldSignal: AbortSignal | undefined
    get.mockImplementationOnce((_path, options) => {
      oldSignal = options?.signal
      return new Promise((resolve) => {
        finish = resolve
      })
    })
    const anonymous = cache.fetchQuery(meQueryOptions()).catch(() => undefined)
    await vi.waitFor(() => expect(get).toHaveBeenCalledOnce())
    get.mockResolvedValueOnce(success())
    await completeLogin(cache, { accessToken: "fresh-test-session" })
    expect(oldSignal?.aborted).toBe(true)
    finish({ error: {}, response: new Response(null, { status: 401 }) })
    await anonymous
    await Promise.resolve()
    expect(localStorage.getItem("accessToken")).toBe("fresh-test-session")
    expect(cache.getQueryData(["me"])).toEqual(user)
    cache.clear()
  })

  it("keeps the real 503 status and does not erase the new session or invent an authenticated user", async () => {
    const cache = createQueryClient()
    get.mockResolvedValueOnce({ error: {}, response: new Response(null, { status: 503 }) })
    await expect(completeLogin(cache, { accessToken: "valid-test-session" })).rejects.toMatchObject({
      status: 503,
      sessionIsCurrent: true,
    })
    expect(localStorage.getItem("accessToken")).toBe("valid-test-session")
    expect(cache.getQueryData(["me"])).toBeNull()
    cache.clear()
  })

  it("does not authenticate if the new session is rejected by /me", async () => {
    const cache = createQueryClient()
    get.mockResolvedValueOnce({ error: {}, response: new Response(null, { status: 401 }) })
    await expect(completeLogin(cache, { accessToken: "rejected-test-session" })).rejects.toMatchObject({ status: 401 })
    expect(localStorage.getItem("accessToken")).toBeNull()
    expect(cache.getQueryData(["me"])).toBeNull()
    cache.clear()
  })

  it("rejects malformed login 200 bodies before writing storage or requesting /me", async () => {
    const cache = createQueryClient()
    await expect(completeLogin(cache, {} as LoginResponse)).rejects.toThrow("session token is missing")
    await expect(completeLogin(cache, { accessToken: "  " })).rejects.toThrow("session token is missing")
    expect(localStorage.getItem("accessToken")).toBeNull()
    expect(get).not.toHaveBeenCalled()
    cache.clear()
  })

  it("marks an unauthorized response as stale if the session changed while it was in flight", async () => {
    let finish!: (value: unknown) => void
    get.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    const pending = fetchCurrentUser()
    localStorage.setItem("accessToken", "next-test-session")
    finish({ error: {}, response: new Response(null, { status: 401 }) })
    await expect(pending).rejects.toMatchObject({ status: 401, sessionIsCurrent: false })
  })
})
