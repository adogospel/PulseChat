import { useState } from "react"

import { ChatHeader } from "@/components/chat/ChatHeader"
import { MessageInput } from "@/components/chat/MessageInput"
import { MessageList } from "@/components/chat/MessageList"
import { Button } from "@/components/ui/button"
import { SafetyDialog, type SafetyAction } from "@/features/safety/SafetyDialog"
import type { Conversation } from "@/types/conversation.types"

export function ChatWindow({ conversation, userId }: { conversation: Conversation; userId: string }) {
  const [safety, setSafety] = useState<SafetyAction>()
  const peer = conversation.peer
  return (
    <section aria-label={`Conversation with ${conversation.peer.display_name}`} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ChatHeader peer={conversation.peer} />
      <div className="flex justify-end gap-1 border-b border-white/10 px-3">
        <Button size="sm" variant="ghost" onClick={() => setSafety({ kind: "block", id: peer.id, label: peer.display_name })}>Block</Button>
        <Button size="sm" variant="ghost" onClick={() => setSafety({ kind: "report", target: { type: "user", ref: peer.id, label: peer.display_name } })}>Report</Button>
      </div>
      <MessageList conversation={conversation} userId={userId} />
      {conversation.can_message === false
        ? <p role="status" className="border-t border-white/10 p-3 text-center text-sm text-zinc-400">This conversation is read-only.</p>
        : <MessageInput conversationId={conversation.id} peerName={conversation.peer.display_name} userId={userId} />}
      {safety && <SafetyDialog action={safety} onClose={() => setSafety(undefined)} />}
    </section>
  )
}
