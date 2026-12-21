import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { refreshSession } from "@/shared/lib/auth/refresh-session"
import { client } from "@/shared/api/client"
vi.mock("@/shared/api/client", () => ({ client: { POST: vi.fn() } }))
const post = vi.mocked(client.POST)
let values: Map<string, string>
beforeEach(() => {
  values = new Map([["accessToken", "previous"]])
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => values.set(k, v),
    removeItem: (k: string) => values.delete(k),
  })
  vi.stubGlobal("window", new EventTarget())
  post.mockReset()
})
afterEach(() => vi.unstubAllGlobals())
const response = (status: number, accessToken?: string) => ({
  response: new Response(null, { status }),
  data: accessToken ? { accessToken } : undefined,
})
describe("shared JWT refresh", () => {
  it("shares a pending request and updates the existing store only after notifying its owner", async () => {
    let finish!: (v: unknown) => void
    post.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve
      }) as never,
    )
    const before = vi.fn(() => expect(localStorage.getItem("accessToken")).toBe("previous"))
    const first = refreshSession(before)
    const second = refreshSession()
    expect(first).toBe(second)
    finish(response(200, "next"))
    expect(await first).toBe("next")
    expect(before).toHaveBeenCalledWith("next")
    expect(localStorage.getItem("accessToken")).toBe("next")
    expect(post).toHaveBeenCalledExactlyOnceWith("/api/v1/auth/refresh-token", {})
  })
  it.each(["logout", "account change"])("does not resurrect a session after %s", async (action) => {
    let finish!: (v: unknown) => void
    post.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve
      }) as never,
    )
    const pending = refreshSession()
    if (action === "logout") localStorage.removeItem("accessToken")
    else localStorage.setItem("accessToken", "different-account")
    finish(response(200, "old-rotation"))
    expect(await pending).toBeNull()
    expect(localStorage.getItem("accessToken")).toBe(action === "logout" ? null : "different-account")
  })
  it("ends a rejected session, but retains it on a temporary outage", async () => {
    post.mockResolvedValueOnce(response(503) as never)
    await expect(refreshSession()).rejects.toThrow()
    expect(localStorage.getItem("accessToken")).toBe("previous")
    post.mockResolvedValueOnce(response(401) as never)
    expect(await refreshSession()).toBeNull()
    expect(localStorage.getItem("accessToken")).toBeNull()
  })
  it("does not issue refresh without a session", async () => {
    localStorage.removeItem("accessToken")
    expect(await refreshSession()).toBeNull()
    expect(post).not.toHaveBeenCalled()
  })
})
