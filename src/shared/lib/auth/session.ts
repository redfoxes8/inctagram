import { authStorageKeys } from "@/shared/config/auth.config"

export function getAccessToken(): string | null {
  return typeof window === "undefined" ? null : localStorage.getItem(authStorageKeys.accessToken)
}

export function storeAccessToken(token: string): void {
  try {
    localStorage.setItem(authStorageKeys.accessToken, token)
  } catch {
    throw new Error("Could not save your session in this browser.")
  }
  window.dispatchEvent(new Event("auth-changed"))
}

export function clearAccessToken(): void {
  if (typeof window === "undefined") return
  try {
    localStorage.removeItem(authStorageKeys.accessToken)
  } catch {
    // An unavailable browser store must not prevent clearing the in-memory user.
  }
  window.dispatchEvent(new Event("auth-changed"))
}
