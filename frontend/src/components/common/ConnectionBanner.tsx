import { Radio, WifiOff } from "lucide-react"

import { useChatStore } from "@/stores/chat.store"

export function ConnectionBanner() {
  const connection = useChatStore((state) => state.connection)
  if (connection === "online") return null
  const offline = connection === "offline"
  const Icon = offline ? WifiOff : Radio
  return (
    <div role="status" className="flex shrink-0 items-center justify-center gap-2 border-b border-amber-400/15 bg-[#1c1813] px-3 py-2 text-center text-xs text-amber-200">
      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      {offline ? "Connection lost. Retrying automatically." : "Connecting to PulseChat…"}
    </div>
  )
}
