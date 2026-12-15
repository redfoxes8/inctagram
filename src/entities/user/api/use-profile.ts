import { useQuery } from "@tanstack/react-query"
import { client } from "@/shared/api/client"
import { ProfileResponse } from "../model/profile.type"
import { getProfileQueryKey } from "@/entities/user/model/query-keys"

interface UseProfileQueryOptions {
  userId: string
  initialData?: ProfileResponse
}

export const useProfileQuery = ({ userId, initialData }: UseProfileQueryOptions) => {
  return useQuery<ProfileResponse>({
    queryKey: getProfileQueryKey(userId),
    queryFn: async ({ signal }) => {
      const { data, error } = await client.GET("/api/v1/profile/{userId}", {
        params: {
          path: { userId },
        },
        signal,
      })

      if (error || !data) {
        throw new Error("Profile not found")
      }

      return data
    },
    initialData,
    staleTime: 0,
    refetchOnMount: true,
  })
}
