import { ChatHeader } from "@/components/chat/ChatHeader"
import { MessageInput } from "@/components/chat/MessageInput"
import { MessageList } from "@/components/chat/MessageList"
import type { Conversation } from "@/types/conversation.types"

export function ChatWindow({ conversation, userId }: { conversation: Conversation; userId: string }) {
  return (
    <section aria-label={`Conversation with ${conversation.peer.display_name}`} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ChatHeader peer={conversation.peer} />
      <MessageList conversation={conversation} userId={userId} />
      <MessageInput conversationId={conversation.id} peerName={conversation.peer.display_name} userId={userId} />
    </section>
  )
}
