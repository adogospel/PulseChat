import { MessageCircleMore, Plus } from "lucide-react"
import { Link, useParams } from "react-router-dom"

import { ChatWindow } from "@/components/chat/ChatWindow"
import { EmptyState } from "@/components/common/EmptyState"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useConversation } from "@/features/conversations/conversations.queries"
import { useAuthStore } from "@/stores/auth.store"

function WelcomePanel() {
  return (
    <section className="chat-welcome relative grid flex-1 place-items-center overflow-hidden px-7 text-center">
      <div className="relative grid max-w-md justify-items-center gap-4">
        <div aria-hidden="true" className="chat-welcome-mark mb-4 grid size-[74px] place-items-center rounded-[1.6rem] border border-indigo-400/25 bg-[#221e3e] text-indigo-200">
          <MessageCircleMore className="size-9" />
        </div>
        <h2 className="text-[2.15rem] leading-[1.05] font-semibold tracking-[-0.055em] xl:text-[2.6rem]">
          Every conversation<br /> matters.
        </h2>
        <p className="max-w-[18rem] text-sm leading-relaxed text-zinc-400">Select a conversation or find someone to start a new one.</p>
        <Link to="/contacts" className="chat-primary mt-2">
          <Plus aria-hidden="true" className="size-4" /> New conversation
        </Link>
      </div>
    </section>
  )
}

export function ChatPage() {
  const { id } = useParams()
  const userId = useAuthStore((state) => state.user?.id)
  const conversation = useConversation(id ?? null)
  if (!id) return <WelcomePanel />
  if (conversation.isPending) {
    return (
      <div role="status" aria-label="Loading conversation" className="flex min-h-0 flex-1 flex-col gap-5 p-5">
        <Skeleton className="h-12 w-44 rounded-xl" />
        <Skeleton className="mt-auto h-14 w-2/3 max-w-72 rounded-2xl" />
        <Skeleton className="ml-auto h-14 w-3/5 max-w-60 rounded-2xl" />
        <Skeleton className="h-12 w-full rounded-xl" />
      </div>
    )
  }
  if (!conversation.data || !userId) {
    return (
      <div className="grid flex-1 place-items-center">
        <EmptyState icon={MessageCircleMore} title="Conversation unavailable"
          description="It may have moved, or you may not have access."
          action={<div className="flex flex-wrap justify-center gap-2">
            <Link to="/chat" className="chat-secondary">Back to messages</Link>
            <Button variant="outline" className="h-10" onClick={() => void conversation.refetch()}>Try again</Button>
          </div>} />
      </div>
    )
  }
  return <ChatWindow key={id} conversation={conversation.data} userId={userId} />
}
