"use client"

import { infiniteQueryOptions, useInfiniteQuery } from "@tanstack/react-query"
import { client } from "@/shared/api/client"
import { nextCursor } from "@/shared/lib/pagination/cursor"

export const searchUsersOptions = (username: string) =>
  infiniteQueryOptions({
    queryKey: ["user-search", username.trim()],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) => {
      const { data, error, response } = await client.GET("/api/v1/users/search", {
        params: { query: { username: username.trim(), pageSize: 20, cursor: pageParam } },
        signal,
      })
      if (error || !data)
        throw Object.assign(new Error("Could not load users. Please try again."), { status: response.status })
      return data
    },
    getNextPageParam: (last, _pages, _param, params) => nextCursor(last.nextCursor, params),
    enabled: Boolean(username.trim()),
    staleTime: 0,
    gcTime: 0,
    retry: false,
  })

export const useSearchUsers = (username: string) => useInfiniteQuery(searchUsersOptions(username))
