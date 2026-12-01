import { useEffect } from "react"

import { useAuthStore } from "@/stores/auth.store"

export function useWebSocket() {
  useEffect(() => {
    let version: number | undefined
    let disposed = false
    let realtime: typeof import("@/services/websocket.service") | undefined

    function apply(state: ReturnType<typeof useAuthStore.getState>) {
      if (state.status !== "authenticated" || !state.user) {
        version = undefined
        realtime?.stopRealtime()
        return
      }
      if (version === state.version) return
      version = state.version
      const userId = state.user.id
      void import("@/services/websocket.service").then((service) => {
        if (disposed || version !== state.version) return
        realtime = service
        service.startRealtime(userId, state.version)
      })
    }

    const unsubscribe = useAuthStore.subscribe(apply)
    const reconnect = () => realtime?.reconnectRealtime()
    window.addEventListener("online", reconnect)
    apply(useAuthStore.getState())
    return () => {
      disposed = true
      unsubscribe()
      window.removeEventListener("online", reconnect)
      realtime?.stopRealtime()
    }
  }, [])
}
