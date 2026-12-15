import { useMutation, useQueryClient } from "@tanstack/react-query"
import { client } from "@/shared/api/client"
import { LoginRequestPayload, LoginResponse } from "../types"
import { completeLogin } from "@/features/auth/api/login-session"

export const useLoginMutation = () => {
  const cache = useQueryClient()
  return useMutation<LoginResponse, Error, LoginRequestPayload>({
    mutationFn: async (payload: LoginRequestPayload) => {
      const { data, error, response } = await client.POST("/api/v1/auth/login", {
        body: payload,
        credentials: "include",
      })

      if (error) {
        throw new Error(response.status === 401 ? "Invalid email or password." : "Could not sign in. Please try again.")
      }

      if (!data) {
        throw new Error("Backend returned no data")
      }

      return data as LoginResponse
    },

    onSuccess: async (data) => {
      await completeLogin(cache, data)
    },
  })
}
