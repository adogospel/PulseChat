import { QueryClientProvider } from "@tanstack/react-query"
import { useEffect, type ReactNode } from "react"

import { queryClient } from "@/app/query-client"
import { Toaster } from "@/components/ui/sonner"
import { refreshSession } from "@/services/api"
import { useAuthStore } from "@/stores/auth.store"

export function Providers({ children }: { children: ReactNode }) {
  useEffect(() => {
    if (useAuthStore.getState().status === "loading") {
      void refreshSession().catch(() => {
        // The session client sets the anonymous state on failure.
      })
    }
  }, [])

  return (
    <QueryClientProvider client={queryClient}>
      {children}
      <Toaster theme="dark" position="top-center" />
    </QueryClientProvider>
  )
}
