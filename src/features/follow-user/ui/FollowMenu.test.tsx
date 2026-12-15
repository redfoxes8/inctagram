import { createElement } from "react"
import { renderToString } from "react-dom/server"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { describe, expect, it, vi } from "vitest"
import { FollowMenu } from "./FollowMenu"

vi.mock("@/shared/api/client", () => ({ client: { GET: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() } }))

describe("follow menu subscription", () => {
  it("renders without creating a query lacking a queryFn", () => {
    const cache = new QueryClient()
    const errors = vi.spyOn(console, "error")
    const warnings = vi.spyOn(console, "warn")
    try {
      const html = renderToString(
        createElement(
          QueryClientProvider,
          { client: cache },
          createElement(FollowMenu, { authorId: "author", viewerId: "viewer", postId: "post", isFollowing: true }),
        ),
      )
      expect(html).toContain("Post options")
      expect(cache.getQueryCache().getAll()).toHaveLength(0)
      expect([...errors.mock.calls, ...warnings.mock.calls].flat().join(" ")).not.toMatch(/No queryFn|Missing queryFn/)
    } finally {
      errors.mockRestore()
      warnings.mockRestore()
      cache.clear()
    }
  })
})
