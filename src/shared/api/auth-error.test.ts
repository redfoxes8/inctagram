import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createQueryClient } from "@/shared/api/query-client"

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
afterEach(() => vi.unstubAllGlobals())

describe("authentication query failures", () => {
  it("does not erase a newly installed session when an older anonymous request returns 401", async () => {
    const cache = createQueryClient()
    let reject!: (error: Error) => void
    const oldRequest = cache
      .fetchQuery({
        queryKey: ["me"],
        queryFn: () =>
          new Promise((_resolve, fail) => {
            reject = fail
          }),
      })
      .catch(() => undefined)
    localStorage.setItem("accessToken", "new-test-session")
    reject(Object.assign(new Error("Old unauthorized response"), { status: 401, sessionIsCurrent: false }))
    await oldRequest
    expect(localStorage.getItem("accessToken")).toBe("new-test-session")
    cache.clear()
  })

  it("removes a rejected current session from both storage and the current-user cache", async () => {
    const cache = createQueryClient()
    cache.setQueryData(["me"], { userId: "previous-user", username: "previous-user" })
    localStorage.setItem("accessToken", "rejected-test-session")
    await cache
      .fetchQuery({
        queryKey: ["me"],
        staleTime: 0,
        queryFn: async () => {
          throw Object.assign(new Error("Unauthorized"), { status: 401, sessionIsCurrent: true })
        },
      })
      .catch(() => {})
    expect(localStorage.getItem("accessToken")).toBeNull()
    expect(cache.getQueryData(["me"])).toBeNull()
    cache.clear()
  })
})
