import { useState } from "react"

import { ChatHeader } from "@/components/chat/ChatHeader"
import { MessageInput } from "@/components/chat/MessageInput"
import { MessageList } from "@/components/chat/MessageList"
import { Button } from "@/components/ui/button"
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
      <ChatHeader peer={conversation.peer} />
      <div className="flex flex-wrap justify-end gap-1 border-b border-white/10 px-3">
        <Button size="sm" variant="ghost" onClick={() => setShowControls(true)}>
          {offer && offer.proposer_id !== userId ? "Review retention proposal" : "Conversation settings"}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setSafety({ kind: "block", id: peer.id, label: peer.display_name })}>Block</Button>
        <Button size="sm" variant="ghost" onClick={() => setSafety({ kind: "report", target: { type: "user", ref: peer.id, label: peer.display_name } })}>Report</Button>
      </div>
      {remaining !== null && !expired && !(closed && conversation.retention_mode === "closing") &&
        <p className="border-b border-white/10 px-3 py-2 text-sm text-indigo-200">
          {conversation.retention_mode === "ephemeral" ? "PulseTemp · history deletion" : "Automatic closing"} in about {Math.ceil(remaining / 60_000)} min
        </p>}
      {expired ? <div className="m-auto max-w-sm p-5 text-center">
        <h2 className="text-xl font-semibold">Conversation expired</h2>
        <p className="mt-2 text-sm text-zinc-400">Its messages are no longer available in PulseChat.</p>
      </div> : <MessageList conversation={closed ? { ...conversation, can_message: false } : conversation} userId={userId} />}
      {!expired && (conversation.can_message === false || closed
        ? <p role="status" className="border-t border-white/10 p-3 text-center text-sm text-zinc-400">{closed ? "This conversation is closed. You can still read its retained history." : "This conversation is read-only."}</p>
        : <MessageInput conversationId={conversation.id} peerName={conversation.peer.display_name} userId={userId} />
      )}
      {safety && <SafetyDialog action={safety} onClose={() => setSafety(undefined)} />}
      {showControls && <ConversationControls conversation={conversation} userId={userId} onClose={() => setShowControls(false)} />}
    </section>
  )
}
