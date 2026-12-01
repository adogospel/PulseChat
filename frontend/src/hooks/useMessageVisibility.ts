import { useEffect, useRef, type RefObject } from "react"

import { nextReadCursor } from "@/features/messages/presentation"
import { sendRead } from "@/services/websocket.service"

interface ReadProgress {
  viewport: RefObject<HTMLDivElement | null>
  conversationId: string
  unread: string[]
  missingEarlier: boolean
  connected: boolean
  persistedCursor: string | null
}

export function useMessageVisibility({
  viewport, conversationId, unread, missingEarlier, connected, persistedCursor,
}: ReadProgress) {
  const seen = useRef(new Set<string>())
  const pending = useRef<{ id: string; time: number }>(undefined)

  useEffect(() => {
    const element = viewport.current
    if (!element || unread.length === 0 || typeof IntersectionObserver === "undefined") return
    const root = element
    const incoming = new Set(unread)
    const visible = new Set<HTMLElement>()
    let timer: ReturnType<typeof setTimeout> | undefined

    const observed = seen.current
    for (const id of observed) {
      if (!incoming.has(id)) observed.delete(id)
    }
    if (!connected || (persistedCursor && pending.current
      && BigInt(persistedCursor) >= BigInt(pending.current.id))) pending.current = undefined

    function check() {
      if (document.visibilityState !== "visible" || !document.hasFocus()) return
      const bounds = root.getBoundingClientRect()
      for (const marker of visible) {
        const position = marker.getBoundingClientRect()
        if (position.top < bounds.bottom && position.bottom > bounds.top && marker.dataset.readMarker) {
          observed.add(marker.dataset.readMarker)
        }
      }
      const next = nextReadCursor(unread, observed, missingEarlier)
      if (!connected || !next) return

      const request = pending.current
      if (request && BigInt(request.id) >= BigInt(next) && Date.now() - request.time < 3_000) {
        timer = setTimeout(check, 3_000 - (Date.now() - request.time))
        return
      }
      if (sendRead(conversationId, next)) {
        pending.current = { id: next, time: Date.now() }
        timer = setTimeout(check, 3_000)
      }
    }

    function schedule() {
      clearTimeout(timer)
      timer = setTimeout(check, 400)
    }

    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const marker = entry.target as HTMLElement
        if (entry.isIntersecting) visible.add(marker)
        else visible.delete(marker)
      }
      schedule()
    }, { root })
    for (const marker of root.querySelectorAll<HTMLElement>("[data-read-marker]")) {
      if (marker.dataset.readMarker && incoming.has(marker.dataset.readMarker)) observer.observe(marker)
    }
    window.addEventListener("focus", schedule)
    window.addEventListener("blur", schedule)
    document.addEventListener("visibilitychange", schedule)

    return () => {
      clearTimeout(timer)
      observer.disconnect()
      window.removeEventListener("focus", schedule)
      window.removeEventListener("blur", schedule)
      document.removeEventListener("visibilitychange", schedule)
    }
  }, [connected, conversationId, missingEarlier, persistedCursor, unread, viewport])
}
