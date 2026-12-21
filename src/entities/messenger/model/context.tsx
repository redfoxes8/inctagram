"use client"

import { createContext, useContext, useSyncExternalStore } from "react"
import type { MessengerClient } from "@/entities/messenger/api/messenger-client"

export const MessengerContext = createContext<MessengerClient | null>(null)
export function useMessengerClient() {
  return useContext(MessengerContext)
}
export function useMessengerState(client: MessengerClient) {
  return useSyncExternalStore(client.subscribe, client.getSnapshot, client.getSnapshot)
}
