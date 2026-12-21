"use client"

import type { ReactNode } from "react"
import { usePathname } from "next/navigation"
import { AuthProvider } from "@/features/auth/lib/auth-provider"
import { Header } from "@/widgets/header"
import { RealtimeProvider } from "@/app/providers/realtime-provider"

export function SiteShell({ children }: { children: ReactNode }) {
  const pathname = usePathname()

  if (pathname === "/superadmin" || pathname.startsWith("/superadmin/")) return children

  return (
    <AuthProvider>
      <RealtimeProvider>
        <Header />
        {children}
      </RealtimeProvider>
    </AuthProvider>
  )
}
