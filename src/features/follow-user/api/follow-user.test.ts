import { describe, expect, it, vi, afterEach } from "vitest"
import { QueryClient } from "@tanstack/react-query"
import { applyFollowResult, setFollow } from "./follow-user"
import type { SchemaGetProfileResponseDto } from "@/shared/api/schema"

vi.mock("@/shared/api/client", () => ({ client: { PUT: vi.fn(), DELETE: vi.fn() } }))
import { client } from "@/shared/api/client"
afterEach(() => vi.resetAllMocks())
const profile = (id: string) =>
  ({
    id,
    username: id,
    followersCount: 2,
    followingCount: 3,
    isFollowing: false,
    postsCount: 4,
    accountType: "PERSONAL",
  }) as SchemaGetProfileResponseDto

describe("follow integration", () => {
  it.each([true, false])(
    "applies authoritative counts and state for following=%s and invalidates related cache",
    async (isFollowing) => {
      const cache = new QueryClient()
      cache.setQueryData(["profile", "actor"], profile("actor"))
      cache.setQueryData(["profile", "target"], profile("target"))
      for (const key of ["user-search", "me", "following", "followers", "posts", "following-feed"])
        cache.setQueryData([key], {})
      await applyFollowResult(cache, {
        isFollowing,
        actor: { userId: "actor", followersCount: 5, followingCount: 8 },
        target: { userId: "target", followersCount: 12, followingCount: 9 },
      })
      expect(cache.getQueryData(["profile", "actor"])).toMatchObject({
        followingCount: 8,
        followersCount: 5,
        postsCount: 4,
      })
      expect(cache.getQueryData(["profile", "target"])).toMatchObject({
        followersCount: 12,
        followingCount: 9,
        isFollowing,
      })
      for (const key of ["profile", "user-search", "me", "following", "followers", "posts", "following-feed"]) {
        expect(cache.getQueriesData({ queryKey: [key] }).length).toBeGreaterThan(0)
        for (const query of cache.getQueryCache().findAll({ queryKey: [key] }))
          expect(query.state.isInvalidated).toBe(true)
      }
      cache.clear()
    },
  )
  it("uses documented PUT and DELETE routes; an error never changes cached state", async () => {
    const cache = new QueryClient()
    cache.setQueryData(["profile", "target"], profile("target"))
    vi.mocked(client.PUT).mockResolvedValue({ error: {}, response: new Response(null, { status: 503 }) } as never)
    vi.mocked(client.DELETE).mockResolvedValue({ error: {}, response: new Response(null, { status: 503 }) } as never)
    await expect(setFollow("target", true)).rejects.toThrow("Could not update")
    await expect(setFollow("target", false)).rejects.toThrow("Could not update")
    expect(client.PUT).toHaveBeenCalledWith("/api/v1/users/{userId}/follow", { params: { path: { userId: "target" } } })
    expect(client.DELETE).toHaveBeenCalledWith("/api/v1/users/{userId}/follow", {
      params: { path: { userId: "target" } },
    })
    expect(cache.getQueryData(["profile", "target"])).toEqual(profile("target"))
    cache.clear()
  })
})
