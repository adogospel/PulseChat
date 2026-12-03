import { ArrowDown, ChevronUp, MessageCircleMore } from "lucide-react"
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { useShallow } from "zustand/react/shallow"

import { MessageBubble } from "@/components/chat/MessageBubble"
import { EmptyState } from "@/components/common/EmptyState"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { persistedStatus, useTimeline } from "@/features/messages/messages.queries"
import { useMessageVisibility } from "@/hooks/useMessageVisibility"
import { useChatStore } from "@/stores/chat.store"
import type { Conversation } from "@/types/conversation.types"
import { messageDay } from "@/utils/date"

const BOTTOM_THRESHOLD = 72

export function MessageList({ conversation, userId }: { conversation: Conversation; userId: string }) {
  const timeline = useTimeline(conversation.id)
  const { items, hasOlder, initialized, loadOlder } = timeline
  const connected = useChatStore((state) => state.connection === "online")
  const cooldown = useChatStore((state) => state.cooldownUntil)
  const challengePending = useChatStore((state) => state.challengePending)
  const canMessage = conversation.can_message !== false
  const drafts = useChatStore(useShallow((state) => Object.values(state.optimistic)
    .filter((draft) => draft.conversation_id === conversation.id)))
  const viewport = useRef<HTMLDivElement>(null)
  const placed = useRef(false)
  const pinned = useRef(true)
  const oldDraft = useRef<string | undefined>(undefined)
  const anchor = useRef<{ id: string; offset: number }>(null)
  const loadingOlder = useRef(false)
  const [pagePending, setPagePending] = useState(false)
  const [pageError, setPageError] = useState(false)
  const [detachedAt, setDetachedAt] = useState<string | null>(null)
  const latest = items.at(-1)?.id ?? "0"
  const unread = useMemo(() => {
    const cursor = BigInt(conversation.last_read_message_id ?? "0")
    return items.filter((item) => item.sender_id !== userId && BigInt(item.id) > cursor)
      .map((item) => item.id)
  }, [conversation.last_read_message_id, items, userId])
  const missingEarlier = hasOlder && conversation.unread_count > unread.length
  const firstUnread = unread[0]
  const draftId = drafts.at(-1)?.client_message_id
  const newCount = detachedAt === null ? 0
    : items.filter((item) => item.sender_id !== userId && BigInt(item.id) > BigInt(detachedAt)).length

  useMessageVisibility({
    viewport, conversationId: conversation.id, unread, missingEarlier,
    connected: connected && initialized && canMessage, persistedCursor: conversation.last_read_message_id,
  })

  useEffect(() => {
    const root = viewport.current
    if (!root || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(() => {
      if (placed.current && pinned.current) root.scrollTop = root.scrollHeight
    })
    observer.observe(root)
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    const root = viewport.current
    if (!root || !initialized) return
    if (anchor.current) {
      const { id, offset } = anchor.current
      const marker = root.querySelector(`[data-message-id="${id}"]`)
      if (marker) root.scrollTop += marker.getBoundingClientRect().top - root.getBoundingClientRect().top - offset
      anchor.current = null
    } else if (!placed.current) {
      placed.current = true
      const first = firstUnread ? root.querySelector(`[data-message-id="${firstUnread}"]`) : null
      root.scrollTop = first ? first.getBoundingClientRect().top - root.getBoundingClientRect().top - 18 : root.scrollHeight
    } else if (pinned.current || (draftId && draftId !== oldDraft.current)) {
      root.scrollTop = root.scrollHeight
    }
    pinned.current = root.scrollHeight - root.scrollTop - root.clientHeight <= BOTTOM_THRESHOLD
    oldDraft.current = draftId
  }, [draftId, firstUnread, initialized, items])

  async function older() {
    if (!hasOlder || loadingOlder.current) return
    loadingOlder.current = true
    setPagePending(true)
    setPageError(false)
    try {
      await loadOlder(() => {
        const root = viewport.current
        if (!root) return
        const top = root.getBoundingClientRect().top
        for (const element of root.querySelectorAll<HTMLElement>("[data-message-id]")) {
          const rect = element.getBoundingClientRect()
          if (rect.bottom > top && element.dataset.messageId) {
            anchor.current = { id: element.dataset.messageId, offset: rect.top - top }
            break
          }
        }
      })
    } catch {
      setPageError(true)
    } finally {
      loadingOlder.current = false
      setPagePending(false)
    }
  }

  function trackScroll() {
    const root = viewport.current
    if (!root || !placed.current) return
    pinned.current = root.scrollHeight - root.scrollTop - root.clientHeight <= BOTTOM_THRESHOLD
    setDetachedAt((previous) => pinned.current ? null : previous ?? latest)
    if (root.scrollTop < 88 && root.scrollHeight > root.clientHeight && !pageError) void older()
  }

  function goToLatest() {
    const root = viewport.current
    if (root) root.scrollTop = root.scrollHeight
    pinned.current = true
    setDetachedAt(null)
  }

  const rows = [...items, ...drafts].map((message, index, messages) => {
    const previous = messages[index - 1]
    const sender = "sender_id" in message ? message.sender_id : userId
    const previousSender = previous && ("sender_id" in previous ? previous.sender_id : userId)
    const date = messageDay(message.created_at)
    const newDate = !previous || messageDay(previous.created_at) !== date
    const unreadBoundary = "id" in message && message.id === firstUnread
    const startsGroup = newDate || unreadBoundary || sender !== previousSender
      || Date.parse(message.created_at) - Date.parse(previous.created_at) > 300_000
    return { message, sender, date, newDate, unreadBoundary, startsGroup }
  })
  return (
    <div className="relative flex min-h-0 flex-1 bg-chat-canvas">
      <div ref={viewport} onScroll={trackScroll} tabIndex={0} role="region" aria-label="Message history"
        className="chat-scroll chat-conversation-scroll min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
        <div className="mx-auto flex min-h-full w-full max-w-[62rem] flex-col px-3.5 pt-4 pb-5 sm:px-6 sm:pt-5 sm:pb-6">
          {timeline.isLoading && (
            <div role="status" aria-label="Loading messages" className="mt-auto grid gap-3">
              <Skeleton className="h-12 w-2/3 max-w-64 rounded-xl" />
              <Skeleton className="ml-auto h-12 w-3/5 max-w-56 rounded-xl" />
            </div>
          )}
          {timeline.isError && <EmptyState icon={MessageCircleMore} title="Couldn't load messages"
            action={<Button variant="outline" onClick={() => void timeline.retry()}>Try again</Button>} />}
          {initialized && !rows.length && (
            <div className="grid flex-1 place-items-center">
              <EmptyState icon={MessageCircleMore} title="Start the conversation" description="Send the first message." />
            </div>
          )}
          {!!rows.length && <div className="mt-auto">
            {hasOlder && (
              <div className="flex flex-col items-center gap-1">
                <Button variant="ghost" disabled={pagePending} onClick={() => void older()} className="h-10 text-muted-foreground">
                  <ChevronUp aria-hidden="true" /> {pagePending ? "Loading history…" : pageError ? "Retry loading history" : "Load older messages"}
                </Button>
                {missingEarlier && <p className="text-xs text-muted-foreground">Earlier unread messages are above.</p>}
              </div>
            )}
            <ol aria-label="Messages">
              {rows.map(({ message, sender, date, newDate, unreadBoundary, startsGroup }, index) => {
                const own = sender === userId
                const endsGroup = rows[index + 1]?.startsGroup ?? true
                const status = "id" in message
                  ? own ? persistedStatus(message, conversation.peer_last_read_message_id) : undefined
                  : message.status
                return <Fragment key={`${sender}:${message.client_message_id}`}>
                  {newDate && <li className="my-5 flex items-center gap-3 text-center text-xs font-medium text-muted-foreground">
                    <span aria-hidden="true" className="h-px flex-1 bg-muted" />
                    <span>{date}</span>
                    <span aria-hidden="true" className="h-px flex-1 bg-muted" />
                  </li>}
                  {unreadBoundary && <li className="my-3 flex items-center gap-3 text-xs font-semibold text-brand">
                    <span aria-hidden="true" className="h-px flex-1 bg-bubble-line" />Unread messages
                    <span aria-hidden="true" className="h-px flex-1 bg-bubble-line" />
                  </li>}
                  <MessageBubble message={message} own={own} startsGroup={startsGroup} endsGroup={endsGroup} status={status}
                    canRetry={connected && canMessage && !cooldown && !challengePending} canReply={canMessage}
                    peerName={conversation.peer.display_name} peerId={conversation.peer.id} />
                </Fragment>
              })}
            </ol>
          </div>}
        </div>
      </div>
      {detachedAt !== null && <div className="pointer-events-none absolute right-4 bottom-4 sm:right-6">
        <button type="button" onClick={goToLatest}
          className="pointer-events-auto flex min-h-10 items-center gap-1.5 rounded-full border border-brand/30 bg-brand-soft px-3 text-sm font-semibold text-brand shadow-xl focus-visible:outline-2 focus-visible:outline-ring">
          <ArrowDown aria-hidden="true" className="size-4" />
          {newCount > 0 ? `${newCount} new ${newCount === 1 ? "message" : "messages"}` : "Latest messages"}
        </button>
      </div>}
    </div>
  )
}
