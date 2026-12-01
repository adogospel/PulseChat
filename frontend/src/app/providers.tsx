import { QueryClientProvider } from "@tanstack/react-query"
import { useEffect, useState, type ReactNode } from "react"

import { queryClient } from "@/app/query-client"
import { OfflineScreen } from "@/components/pwa/OfflineBanner"
import { Toaster } from "@/components/ui/sonner"
import { useOnlineStatus } from "@/hooks/useOnlineStatus"
import { refreshSession } from "@/services/api"
import { useAuthStore } from "@/stores/auth.store"

export function Providers({ children }: { children: ReactNode }) {
  const online = useOnlineStatus()
  const status = useAuthStore((state) => state.status)
  const [unavailable, setUnavailable] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    if (status === "loading" && (online || attempt > 0)) {
      void refreshSession().catch(() => {
        if (active && useAuthStore.getState().status === "loading") setUnavailable(true)
      })
    }
    return () => { active = false }
  }, [attempt, online, status])

  return (
    <QueryClientProvider client={queryClient}>
      {status === "loading" && (!online || unavailable)
        ? <OfflineScreen online={online} onRetry={() => { setUnavailable(false); setAttempt((value) => value + 1) }} />
        : children}
      <Toaster theme="dark" position="top-center" />
    </QueryClientProvider>
  )
}
