import { Reply, RotateCw } from "lucide-react"
import { memo, useRef, useState, type PointerEvent } from "react"

import { MessageStatus } from "@/components/chat/MessageStatus"
import { SafetyDialog } from "@/features/safety/SafetyDialog"
import { UserAvatar } from "@/components/common/UserAvatar"
import { messageTextParts } from "@/features/messages/presentation"
import { cn } from "@/lib/utils"
import { retryMessage } from "@/services/websocket.service"
import { useChatStore } from "@/stores/chat.store"
import type { DeliveryStatus, Message, OptimisticMessage } from "@/types/message.types"
import { messageTime } from "@/utils/date"

interface MessageBubbleProps {
  message: Message | OptimisticMessage
  own: boolean
  startsGroup: boolean
  status?: DeliveryStatus
  peerName: string
  peerId: string
  canRetry: boolean
  canReply?: boolean
}

export const MessageBubble = memo(function MessageBubble({
  message, own, startsGroup, status, peerName, peerId, canRetry, canReply = true,
}: MessageBubbleProps) {
  const saved = "id" in message
  const gesture = useRef<{ id: number; x: number; y: number }>(null)
  const [offset, setOffset] = useState(0)
  const [reporting, setReporting] = useState(false)

  function reply() {
    if (saved) useChatStore.getState().setReply(message.conversation_id, {
      id: message.id, sender_id: message.sender_id, content: Array.from(message.content).slice(0, 160).join(""),
    })
  }

  function start(event: PointerEvent<HTMLLIElement>) {
    if (!saved || !canReply || event.pointerType !== "touch" || !event.isPrimary
      || (event.target instanceof Element && event.target.closest("a, button"))) return
    gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
  }

  function move(event: PointerEvent<HTMLLIElement>) {
    const initial = gesture.current
    if (!initial || event.pointerId !== initial.id) return
    const distance = event.clientX - initial.x
    if (Math.abs(event.clientY - initial.y) > Math.max(12, distance)) {
      end()
      return
    }
    setOffset(Math.min(Math.max(distance, 0), 76))
  }

  function end(event?: PointerEvent<HTMLLIElement>) {
    const initial = gesture.current
    if (event && initial?.id === event.pointerId && event.type === "pointerup") {
      const distance = event.clientX - initial.x
      if (distance >= 64 && distance > Math.abs(event.clientY - initial.y) * 1.5) reply()
    }
    gesture.current = null
    setOffset(0)
  }

  return (
    <li data-message-id={saved ? message.id : undefined}
      onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
      className={cn(
      "group relative flex min-w-0 touch-pan-y items-end gap-2 sm:gap-2.5",
      own ? "justify-end pl-8" : "justify-start pr-7",
      startsGroup ? "mt-4" : "mt-1",
    )}>
      {offset > 16 && <Reply aria-hidden="true" className="pointer-events-none absolute left-0 top-1/2 size-4 -translate-y-1/2 text-indigo-200" />}
      {!own && <div className="w-7 shrink-0 sm:w-8">
        {startsGroup && <UserAvatar name={peerName} identity={peerId} className="size-7 text-[0.62rem] sm:size-8" />}
      </div>}
      <div style={offset ? { transform: `translateX(${offset}px)` } : undefined} className={cn(
        "min-w-0 max-w-full rounded-[1.12rem] border px-3 pt-2.5 pb-1.5 sm:max-w-[min(78%,42rem)] sm:px-3.5",
        own ? "rounded-br-md border-[#5145c2]/70 bg-[#30266e] text-white"
          : "rounded-bl-md border-white/[0.085] bg-[#18181b] text-zinc-50",
        status === "failed" && "border-rose-400/45",
      )}>
        {message.reply && (
          <div className="mb-2 min-w-0 rounded-lg border-l-2 border-indigo-300/70 bg-black/20 px-2.5 py-1.5">
            <p className="text-[0.7rem] font-semibold text-indigo-200">
              {message.reply.sender_id === peerId ? peerName : "You"}
            </p>
            <p className="truncate text-xs text-zinc-200">{message.reply.content}</p>
          </div>
        )}
        <p className="text-[0.91rem] leading-[1.46] whitespace-pre-wrap [overflow-wrap:anywhere]">
          {messageTextParts(message.content).map((part, index) => part.href
            ? <a key={index} href={part.href} target="_blank" rel="noopener noreferrer"
                className="rounded-sm text-indigo-200 underline decoration-indigo-300/45 underline-offset-3 hover:decoration-current focus-visible:outline-2 focus-visible:outline-indigo-300">{part.text}</a>
            : part.text)}
        </p>
        <div className={cn("mt-1 flex items-center justify-end gap-1.5 text-[0.65rem]", own ? "text-indigo-100/75" : "text-zinc-400")}>
          {saved && canReply && <button type="button" aria-label="Reply to message" title="Reply"
            className="-my-1 inline-grid size-8 place-items-center rounded-lg hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-indigo-300"
            onClick={reply}><Reply aria-hidden="true" className="size-3.5" /></button>}
          <time dateTime={message.created_at}>{messageTime(message.created_at)}</time>
          {saved && !own && <button type="button" className="min-h-8 rounded px-1 hover:bg-white/10"
            aria-label="Report message" onClick={() => setReporting(true)}>Report</button>}
          {status && <MessageStatus status={status} />}
        </div>
        {!saved && status === "failed" && (
          <div className="mt-1 flex flex-wrap items-center justify-end gap-x-2 text-xs text-rose-200">
            <span>{message.error ?? "Message not delivered."}</span>
            <button type="button" onClick={() => retryMessage(message.client_message_id)} disabled={!canRetry}
              className="inline-flex min-h-9 items-center gap-1 rounded-md px-1.5 font-semibold hover:bg-rose-400/15 focus-visible:outline-2 focus-visible:outline-rose-300 disabled:opacity-50">
              <RotateCw aria-hidden="true" className="size-3" /> Retry
            </button>
            <button type="button" onClick={() => useChatStore.getState().remove(message.client_message_id)}
              aria-label="Dismiss failed message" title="Clear from this screen"
              className="min-h-9 rounded-md px-1.5 font-semibold hover:bg-rose-400/15 focus-visible:outline-2 focus-visible:outline-rose-300">
              Dismiss
            </button>
          </div>
        )}
        {saved && !own && <span data-read-marker={message.id} aria-hidden="true" className="block h-px" />}
      </div>
      {saved && reporting && <SafetyDialog action={{ kind: "report", target: { type: "message", ref: message.id, label: "message" } }}
        onClose={() => setReporting(false)} />}
    </li>
  )
})
