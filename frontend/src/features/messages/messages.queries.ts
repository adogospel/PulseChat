import { useQuery } from "@tanstack/react-query"

import { queryClient } from "@/app/query-client"
import { fetchHistory } from "@/services/message.service"
import { useAuthStore } from "@/stores/auth.store"
import { useChatStore } from "@/stores/chat.store"
import type { DeliveryStatus, Message } from "@/types/message.types"

export interface Timeline {
  items: Message[]
  older: string | null
  initialized: boolean
}

const timelines = ["realtime", "timeline"] as const
const timelineKey = (conversationId: string) => [...timelines, conversationId] as const
const emptyTimeline: Timeline = { items: [], older: null, initialized: false }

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
  while (cursor !== null && !signal.aborted) {
    const page = await fetchHistory(conversationId, { after: cursor }, signal)
    if (signal.aborted) return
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
      const page = await fetchHistory(id, {}, signal)
      if (signal.aborted) return null
      queryClient.setQueryData<Timeline>(timelineKey(id), (old) => ({
        items: mergeMessages(old?.items ?? [], page.items),
        older: page.next_cursor,
        initialized: true,
      }))
      reconcileHistory(page.items)
      await syncHistory(id, page.items[0]?.id ?? "0", signal, reconcileHistory)
      return page.items.length
    },
  })

  async function loadOlder(beforeMerge?: () => void) {
    const before = queryClient.getQueryData<Timeline>(timelineKey(id))?.older
    if (!conversationId || !before) return
    const version = useAuthStore.getState().version
    const page = await queryClient.fetchQuery({
      queryKey: ["realtime", "older", id, before],
      queryFn: ({ signal }) => fetchHistory(id, { before }, signal),
    })
    if (version !== useAuthStore.getState().version) return
    reconcileHistory(page.items)
    beforeMerge?.()
    queryClient.setQueryData<Timeline>(timelineKey(id), (old) => ({
      items: mergeMessages(old?.items ?? [], page.items),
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
