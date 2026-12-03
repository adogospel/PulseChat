import { useState } from "react"
import { Clock3, Ellipsis, Flag, Settings2, ShieldOff } from "lucide-react"

import { ChatHeader } from "@/components/chat/ChatHeader"
import { MessageInput } from "@/components/chat/MessageInput"
import { MessageList } from "@/components/chat/MessageList"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { useQuery } from "@tanstack/react-query"
import { ConversationControls } from "@/features/conversations/ConversationControls"
import { SafetyDialog, type SafetyAction } from "@/features/safety/SafetyDialog"
import { useNow } from "@/hooks/useNow"
import { readOffer } from "@/services/lifecycle.service"
import { remainingTime, type Conversation } from "@/types/conversation.types"

export function ChatWindow({ conversation, userId }: { conversation: Conversation; userId: string }) {
  const [safety, setSafety] = useState<SafetyAction>()
  const [showControls, setShowControls] = useState(false)
  const now = useNow(1000)
  const remaining = remainingTime(conversation, now)
  const expired = conversation.state === "expired" || (conversation.retention_mode === "ephemeral" && remaining === 0)
  const closed = conversation.state === "closed" || remaining === 0
  const offer = useQuery({
    queryKey: ["realtime", "retention-offer", conversation.id],
    queryFn: ({ signal }) => readOffer(conversation.id, signal), enabled: !expired,
  }).data
  const peer = conversation.peer
  return (
    <section aria-label={`Conversation with ${conversation.peer.display_name}`} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ChatHeader peer={conversation.peer} actions={
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon" className="relative size-11 shrink-0" aria-label="Conversation actions"
            aria-description={offer && offer.proposer_id !== userId ? "New retention proposal" : undefined} />}>
            <Ellipsis aria-hidden="true" />
            {offer && offer.proposer_id !== userId && <span aria-hidden="true" className="absolute top-2 right-2 size-2 rounded-full bg-copper" />}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-52">
            <DropdownMenuItem onClick={() => setShowControls(true)}><Settings2 aria-hidden="true" />
              {offer && offer.proposer_id !== userId ? "Review retention proposal" : "Conversation settings"}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setSafety({ kind: "block", id: peer.id, label: peer.display_name })}><ShieldOff aria-hidden="true" />Block contact</DropdownMenuItem>
            <DropdownMenuItem onClick={() => setSafety({ kind: "report", target: { type: "user", ref: peer.id, label: peer.display_name } })}><Flag aria-hidden="true" />Report contact</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      } />
      {remaining !== null && !expired && !(closed && conversation.retention_mode === "closing") &&
        <p className="flex items-center gap-2 border-b border-border bg-brand-soft px-4 py-2 text-xs font-semibold text-brand sm:px-6">
          <Clock3 aria-hidden="true" size={15} className="shrink-0" />
          {conversation.retention_mode === "ephemeral" ? "History expires" : "Conversation closes"} in {remaining < 60_000 ? "less than a minute" : `about ${Math.ceil(remaining / 60_000)} min`}
        </p>}
      {expired ? <div className="m-auto max-w-sm p-5 text-center">
        <h2 className="text-xl font-semibold">Conversation expired</h2>
        <p className="mt-2 text-sm text-muted-foreground">Its messages are no longer available in PulseChat.</p>
      </div> : <MessageList conversation={closed ? { ...conversation, can_message: false } : conversation} userId={userId} />}
      {!expired && (conversation.can_message === false || closed
        ? <p role="status" className="border-t border-border p-3 text-center text-sm text-muted-foreground">{closed ? "This conversation is closed. You can still read its retained history." : "This conversation is read-only."}</p>
        : <MessageInput conversationId={conversation.id} peerName={conversation.peer.display_name} userId={userId} />
      )}
      {safety && <SafetyDialog action={safety} onClose={() => setSafety(undefined)} />}
      {showControls && <ConversationControls conversation={conversation} userId={userId} onClose={() => setShowControls(false)} />}
    </section>
  )
}
