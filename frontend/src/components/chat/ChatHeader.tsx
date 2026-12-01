import { ArrowLeft } from "lucide-react"
import { Link } from "react-router-dom"

import { UserAvatar } from "@/components/common/UserAvatar"
import { useNow } from "@/hooks/useNow"
import { usePresenceStore } from "@/stores/presence.store"
import type { Conversation } from "@/types/conversation.types"
import { relativeTime } from "@/utils/date"

export function ChatHeader({ peer }: { peer: Conversation["peer"] }) {
  const presence = usePresenceStore((state) => state.peers[peer.id])
  const connected = presence?.online ?? peer.online
  const lastSeen = presence?.last_seen_at ?? peer.last_seen_at
  const now = useNow()

  return (
    <header className="flex min-h-[4.6rem] min-w-0 shrink-0 items-center gap-2 border-b border-white/[0.08] bg-[#0e0e11] px-3 sm:gap-3 sm:px-6">
      <Link to="/chat" aria-label="Back to messages" className="grid size-11 shrink-0 place-items-center rounded-xl text-zinc-300 hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-indigo-400 lg:hidden">
        <ArrowLeft aria-hidden="true" className="size-5" />
      </Link>
      <UserAvatar name={peer.display_name} identity={peer.id} online={connected} />
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-[0.96rem] font-semibold tracking-tight">{peer.display_name}</h2>
        <p className={connected ? "truncate text-xs font-medium text-[#4ade80]" : "truncate text-xs text-zinc-400"}>
          {connected ? "Online" : lastSeen ? `Last seen ${relativeTime(lastSeen, now)}` : "Offline"}
        </p>
      </div>
    </header>
  )
}
