import { useEffect, useRef } from "react"

import { sendTyping } from "@/services/websocket.service"

export function useTyping(conversationId: string) {
  const lastStart = useRef(0)
  const timeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => {
    if (timeout.current !== undefined) clearTimeout(timeout.current)
    timeout.current = undefined
    if (lastStart.current !== 0) sendTyping(conversationId, false)
    lastStart.current = 0
  }, [conversationId])

  function stop() {
    if (timeout.current !== undefined) clearTimeout(timeout.current)
    timeout.current = undefined
    if (lastStart.current !== 0) sendTyping(conversationId, false)
    lastStart.current = 0
  }

  function activity() {
    const now = Date.now()
    if (now - lastStart.current >= 3_000 && sendTyping(conversationId, true)) {
      lastStart.current = now
    }
    if (timeout.current !== undefined) clearTimeout(timeout.current)
    timeout.current = setTimeout(stop, 3_500)
  }

  return { activity, stop }
}
