import { Radio, WifiOff } from "lucide-react"

import { useOnlineStatus } from "@/hooks/useOnlineStatus"
import { useChatStore } from "@/stores/chat.store"

export function ConnectionBanner() {
  const connection = useChatStore((state) => state.connection)
  const online = useOnlineStatus()
  if (online && connection === "online") return null
  const offline = connection === "offline"
  const Icon = offline ? WifiOff : Radio
  return (
    <div role="status" className="flex shrink-0 items-center justify-center gap-2 border-b border-amber-400/15 bg-[#1c1813] px-3 py-2 text-center text-xs text-amber-200">
      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      {!online ? "You’re offline. Unsent messages stay in this tab."
        : offline ? "Connection lost. Retrying automatically." : "Connecting to PulseChat…"}
      {online && offline && <button type="button"
        className="min-h-8 shrink-0 rounded px-2 font-semibold underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-amber-300"
        onClick={() => void import("@/services/websocket.service").then((service) => service.reconnectRealtime())}>
        Retry
      </button>}
    </div>
  )
}
