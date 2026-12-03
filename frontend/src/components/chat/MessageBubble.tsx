import { Ellipsis, Flag, Reply, RotateCw } from "lucide-react"
import { memo, useRef, useState, type PointerEvent } from "react"

import { MessageStatus } from "@/components/chat/MessageStatus"
import { SafetyDialog } from "@/features/safety/SafetyDialog"
import { UserAvatar } from "@/components/common/UserAvatar"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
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
  endsGroup?: boolean
  status?: DeliveryStatus
  peerName: string
  peerId: string
  canRetry: boolean
  canReply?: boolean
}

export const MessageBubble = memo(function MessageBubble({
  message, own, startsGroup, endsGroup = true, status, peerName, peerId, canRetry, canReply = true,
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
      {offset > 16 && <Reply aria-hidden="true" className="pointer-events-none absolute left-0 top-1/2 size-4 -translate-y-1/2 text-brand" />}
      {!own && <div className="w-7 shrink-0 sm:w-8">
        {startsGroup && <UserAvatar name={peerName} identity={peerId} className="size-7 text-[0.62rem] sm:size-8" />}
      </div>}
      <div style={offset ? { transform: `translateX(${offset}px)` } : undefined} className={cn(
        "min-w-0 max-w-full rounded-[1.12rem] border px-3 pt-2.5 pb-1 sm:max-w-[min(78%,42rem)] sm:px-3.5",
        own ? "border-bubble-line bg-bubble-sent" : "border-border bg-card",
        own && !startsGroup && "rounded-tr-md",
        own && !endsGroup && "rounded-br-md",
        !own && !startsGroup && "rounded-tl-md",
        !own && !endsGroup && "rounded-bl-md",
        status === "failed" && "border-destructive/30",
      )}>
        {message.reply && (
          <div className="mb-2 min-w-0 rounded-lg border-l-2 border-brand/30 bg-muted px-2.5 py-1.5">
            <p className="text-[0.7rem] font-semibold text-brand">
              {message.reply.sender_id === peerId ? peerName : "You"}
            </p>
            <p className="truncate text-xs text-foreground">{message.reply.content}</p>
          </div>
        )}
        <p className="text-[0.95rem] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
          {messageTextParts(message.content).map((part, index) => part.href
            ? <a key={index} href={part.href} target="_blank" rel="noopener noreferrer"
                className="rounded-sm text-brand underline decoration-brand/55 underline-offset-3 hover:decoration-current focus-visible:outline-2 focus-visible:outline-ring">{part.text}</a>
            : part.text)}
        </p>
        <div className="flex min-h-6 items-center justify-end gap-1.5 text-xs text-muted-foreground">
          <time dateTime={message.created_at}>{messageTime(message.created_at)}</time>
          {status && <MessageStatus status={status} />}
          {saved && (canReply || !own) && <DropdownMenu>
            <DropdownMenuTrigger aria-label="Message actions" className="grid size-9 shrink-0 place-items-center rounded-lg hover:bg-muted sm:size-8">
              <Ellipsis aria-hidden="true" size={17} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {canReply && <DropdownMenuItem onClick={reply}><Reply aria-hidden="true" />Reply to message</DropdownMenuItem>}
              {!own && <DropdownMenuItem onClick={() => setReporting(true)}><Flag aria-hidden="true" />Report message</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>}
        </div>
        {!saved && status === "failed" && (
          <div className="mt-1 flex flex-wrap items-center justify-end gap-x-2 text-xs text-destructive">
            <span>{message.error ?? "Message not delivered."}</span>
            <button type="button" onClick={() => retryMessage(message.client_message_id)} disabled={!canRetry}
              className="inline-flex min-h-9 items-center gap-1 rounded-md px-1.5 font-semibold hover:bg-danger-soft focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50">
              <RotateCw aria-hidden="true" className="size-3" /> Retry
            </button>
            <button type="button" onClick={() => useChatStore.getState().remove(message.client_message_id)}
              aria-label="Dismiss failed message" title="Clear from this screen"
              className="min-h-9 rounded-md px-1.5 font-semibold hover:bg-danger-soft focus-visible:outline-2 focus-visible:outline-ring">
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
