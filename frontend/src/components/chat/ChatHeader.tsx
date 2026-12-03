import { ArrowLeft } from "lucide-react"
import type { ReactNode } from "react"
import { Link } from "react-router-dom"

import { UserAvatar } from "@/components/common/UserAvatar"
import { useNow } from "@/hooks/useNow"
import { usePresenceStore } from "@/stores/presence.store"
import type { Conversation } from "@/types/conversation.types"
import { relativeTime } from "@/utils/date"

export function ChatHeader({ peer, actions }: { peer: Conversation["peer"]; actions?: ReactNode }) {
  const presence = usePresenceStore((state) => state.peers[peer.id])
  const connected = presence?.online ?? peer.online
  const lastSeen = presence?.last_seen_at ?? peer.last_seen_at
  const now = useNow()

  return (
    <header className="flex min-h-16 min-w-0 shrink-0 items-center gap-2 border-b border-border bg-card px-2 sm:gap-3 sm:px-6">
      <Link to="/chat" aria-label="Back to messages" className="grid size-11 shrink-0 place-items-center rounded-xl text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring lg:hidden">
        <ArrowLeft aria-hidden="true" className="size-5" />
      </Link>
      <UserAvatar name={peer.display_name} identity={peer.id} online={connected} className="size-9 sm:size-11" />
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-base font-bold tracking-tight">{peer.display_name}</h2>
        <p className={connected ? "truncate text-xs font-medium text-success" : "truncate text-xs text-muted-foreground"}>
          {connected ? "Online" : lastSeen ? `Last seen ${relativeTime(lastSeen, now)}` : "Offline"}
        </p>
      </div>
      {actions}
    </header>
  )
}
