import { useQuery } from "@tanstack/react-query"
import { toast } from "sonner"

import { queryClient } from "@/app/query-client"
import { fetchHistory } from "@/services/message.service"
import { useAuthStore } from "@/stores/auth.store"
import { useChatStore } from "@/stores/chat.store"
import type { DeliveryStatus, Message } from "@/types/message.types"
import { remainingTime, type Conversation } from "@/types/conversation.types"

export interface Timeline {
  items: Message[]
  older: string | null
  initialized: boolean
}

const timelines = ["realtime", "timeline"] as const
const timelineKey = (conversationId: string) => [...timelines, conversationId] as const
const emptyTimeline: Timeline = { items: [], older: null, initialized: false }
const gateKey = (id: string) => ["realtime", "content-policy", id]
type ContentPolicy = { expired: boolean; terminal: boolean; watermark: string }

function visibleMessages(id: string, messages: Message[]) {
  const policy = queryClient.getQueryData<ContentPolicy>(gateKey(id))
  const chat = queryClient.getQueryData<Conversation>(["realtime", "conversation", id])
  if (policy?.expired || chat?.state === "expired"
    || (chat?.retention_mode === "ephemeral" && remainingTime(chat, Date.now()) === 0)) return []
  const watermark = [policy?.watermark ?? "0", chat?.hidden_through ?? "0"]
    .reduce((largest, value) => BigInt(value) > largest ? BigInt(value) : largest, 0n)
  return messages.filter((message) => BigInt(message.id) > watermark).map((message) =>
    message.reply && BigInt(message.reply.id) <= watermark ? { ...message, reply: null } : message)
}

export function discardConversationContent(id: string, expired: boolean, watermark = "0", authoritative = true) {
  queryClient.setQueryData<ContentPolicy>(gateKey(id), (prior) => ({
    expired: expired || prior?.expired === true,
    terminal: (expired && authoritative) || prior?.terminal === true,
    watermark: prior && BigInt(prior.watermark) > BigInt(watermark) ? prior.watermark : watermark,
  }))
  for (const kind of ["initial-history", "older"]) {
    const key = { queryKey: ["realtime", kind, id] }
    void queryClient.cancelQueries(key)
    queryClient.removeQueries(key)
  }
  queryClient.setQueryData<Timeline>(timelineKey(id), {
    ...emptyTimeline, initialized: expired,
  })
  const store = useChatStore.getState()
  store.setComposer(id, "")
  store.setReply(id)
  for (const draft of Object.values(store.optimistic)) {
    if (draft.conversation_id === id) store.remove(draft.client_message_id)
  }
  toast.dismiss(`conversation:${id}`)
}

export function reconcileContentPolicy(chat: Conversation) {
  const key = gateKey(chat.id)
  const prior = queryClient.getQueryData<ContentPolicy>(key)
  if (chat.state === "expired") {
    if (!prior?.terminal) discardConversationContent(chat.id, true)
  } else if (chat.state && prior?.expired && !prior.terminal) {
    queryClient.setQueryData<ContentPolicy>(key, { ...prior, expired: false })
    queryClient.setQueryData<Timeline>(timelineKey(chat.id), emptyTimeline)
  }
  if (chat.hidden_through && BigInt(chat.hidden_through) > BigInt(prior?.watermark ?? "0")) {
    discardConversationContent(chat.id, chat.state === "expired", chat.hidden_through)
  }
  const policy = queryClient.getQueryData<ContentPolicy>(key)
  if (policy?.terminal) return {
    ...chat, state: "expired" as const, can_message: false, last_message: null, unread_count: 0,
    last_read_message_id: null, peer_last_read_message_id: null,
  }
  if (policy?.watermark && BigInt(policy.watermark) > BigInt(chat.hidden_through ?? "0")) {
    const hidden = chat.last_message && BigInt(chat.last_message.id) <= BigInt(policy.watermark)
    return {
      ...chat, hidden_through: policy.watermark, last_message: hidden ? null : chat.last_message,
      unread_count: hidden ? 0 : chat.unread_count,
    }
  }
  return chat
}

function reconcileHistory(messages: Message[]) {
  const userId = useAuthStore.getState().user?.id
  const state = useChatStore.getState()
  for (const message of messages) {
    if (message.sender_id === userId && state.optimistic[message.client_message_id]) {
      state.remove(message.client_message_id)
    }
  }
}

export function mergeMessages(previous: Message[], incoming: Message[]): Message[] {
  const byId = new Map(previous.map((message) => [message.id, message]))
  for (const message of incoming) byId.set(message.id, message)
  return [...byId.values()].sort((a, b) => BigInt(a.id) < BigInt(b.id) ? -1 : 1)
}

export function persistedStatus(message: Message, peerCursor: string | null): DeliveryStatus {
  return peerCursor !== null && BigInt(message.id) <= BigInt(peerCursor) ? "read" : "sent"
}

export function addMessages(conversationId: string, incoming: Message[]) {
  incoming = visibleMessages(conversationId, incoming)
  const key = timelineKey(conversationId)
  const previous = queryClient.getQueryData<Timeline>(key) ?? emptyTimeline
  const knownIds = new Set(previous.items.map(({ id }) => id))
  if (!incoming.some(({ id }) => !knownIds.has(id))) return false
  queryClient.setQueryData<Timeline>(key, { ...previous, items: mergeMessages(previous.items, incoming) })
  return true
}

export function timelineWatermarks() {
  const anchors = new Map<string, string>()
  for (const [key, value] of queryClient.getQueriesData<Timeline>({ queryKey: timelines })) {
    if (typeof key[2] === "string" && value?.initialized) {
      anchors.set(key[2], value.items.at(-1)?.id ?? "0")
    }
  }
  return anchors
}

export async function syncHistory(
  conversationId: string, after: string, signal: AbortSignal,
  onPage: (messages: Message[]) => void,
) {
  let cursor: string | null = after
  const policy = queryClient.getQueryData(gateKey(conversationId))
  while (cursor !== null && !signal.aborted) {
    const page = await fetchHistory(conversationId, { after: cursor }, signal)
    if (signal.aborted || policy !== queryClient.getQueryData(gateKey(conversationId))) return
    addMessages(conversationId, page.items)
    onPage(page.items)
    cursor = page.next_cursor
  }
}

export function useTimeline(conversationId: string | null) {
  const id = conversationId ?? ""
  const state = useQuery<Timeline>({ queryKey: timelineKey(id), enabled: false })
  const initial = useQuery({
    queryKey: ["realtime", "initial-history", id],
    enabled: conversationId !== null && !state.data?.initialized,
    queryFn: async ({ signal }) => {
      const policy = queryClient.getQueryData(gateKey(id))
      const page = await fetchHistory(id, {}, signal)
      if (signal.aborted || policy !== queryClient.getQueryData(gateKey(id))) return null
      const items = visibleMessages(id, page.items)
      queryClient.setQueryData<Timeline>(timelineKey(id), (old) => ({
        items: mergeMessages(visibleMessages(id, old?.items ?? []), items),
        older: page.next_cursor,
        initialized: true,
      }))
      reconcileHistory(items)
      await syncHistory(id, page.items[0]?.id ?? "0", signal, reconcileHistory)
      return page.items.length
    },
  })

  async function loadOlder(beforeMerge?: () => void) {
    const before = queryClient.getQueryData<Timeline>(timelineKey(id))?.older
    if (!conversationId || !before) return
    const version = useAuthStore.getState().version
    const policy = queryClient.getQueryData(gateKey(id))
    const page = await queryClient.fetchQuery({
      queryKey: ["realtime", "older", id, before],
      queryFn: ({ signal }) => fetchHistory(id, { before }, signal),
    })
    if (version !== useAuthStore.getState().version || policy !== queryClient.getQueryData(gateKey(id))) return
    reconcileHistory(page.items)
    beforeMerge?.()
    queryClient.setQueryData<Timeline>(timelineKey(id), (old) => ({
      items: mergeMessages(visibleMessages(id, old?.items ?? []), visibleMessages(id, page.items)),
      older: old?.older === before ? page.next_cursor : old?.older ?? null,
      initialized: true,
    }))
  }

  return {
    items: state.data?.items ?? emptyTimeline.items,
    initialized: state.data?.initialized ?? false,
    hasOlder: Boolean(state.data?.older),
    isLoading: initial.isLoading,
    isError: initial.isError,
    retry: initial.refetch,
    loadOlder,
  }
}
