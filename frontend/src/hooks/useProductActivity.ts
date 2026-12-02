import { useQuery } from "@tanstack/react-query"
import { useEffect } from "react"

import { pushSettings, pushSettingsKey, recordProductActivity } from "@/services/push.service"

export function useProductActivity(userId: string | undefined) {
  const settings = useQuery({
    queryKey: pushSettingsKey, queryFn: ({ signal }) => pushSettings(signal),
    enabled: Boolean(userId), staleTime: 60_000,
  })
  const optedIn = settings.data?.preferences.analytics

  useEffect(() => {
    if (!userId || !optedIn) return
    let sentOn = ""
    function record() {
      const day = new Date().toISOString().slice(0, 10)
      if (document.visibilityState !== "visible" || !navigator.onLine || sentOn === day) return
      sentOn = day
      void recordProductActivity("active").catch(() => { sentOn = "" })
    }
    record()
    const timer = window.setInterval(record, 60_000)
    document.addEventListener("visibilitychange", record)
    window.addEventListener("online", record)
    return () => {
      clearInterval(timer)
      document.removeEventListener("visibilitychange", record)
      window.removeEventListener("online", record)
    }
  }, [optedIn, userId])
}
