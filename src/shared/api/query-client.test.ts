import { createElement } from "react"
import { renderToString } from "react-dom/server"
import { QueryClientProvider, useQuery } from "@tanstack/react-query"
import { afterEach, describe, expect, it, vi } from "vitest"
import { getQueryClient, queryClient } from "@/shared/api/query-client"

afterEach(() => {
  vi.unstubAllGlobals()
  queryClient.clear()
})

function Count({ initialCount }: { initialCount: number }) {
  const { data } = useQuery({
    queryKey: ["profile", "actor"],
    queryFn: async () => ({ followingCount: initialCount }),
    initialData: { followingCount: initialCount },
  })
  return createElement("span", null, data.followingCount)
}

function renderRequest(initialCount: number) {
  const client = getQueryClient()
  try {
    return renderToString(createElement(QueryClientProvider, { client }, createElement(Count, { initialCount })))
  } finally {
    client.clear()
  }
}

describe("query cache lifetime", () => {
  it("renders fresh server counts after follow/unfollow rather than reusing another request's cache", () => {
    queryClient.setQueryData(["profile", "actor"], { followingCount: 1 })
    expect(renderRequest(0)).toBe("<span>0</span>")
    expect(renderRequest(1)).toBe("<span>1</span>")
    expect(renderRequest(0)).toBe("<span>0</span>")
  })

  it("isolates concurrent server requests", () => {
    const first = getQueryClient()
    const second = getQueryClient()
    first.setQueryData(["profile", "actor"], { followingCount: 1 })
    expect(second.getQueryData(["profile", "actor"])).toBeUndefined()
    first.clear()
    second.clear()
  })

  it("retains the browser singleton used by mutations and invalidation", () => {
    vi.stubGlobal("window", {})
    expect(getQueryClient()).toBe(queryClient)
    expect(getQueryClient()).toBe(getQueryClient())
  })
})
