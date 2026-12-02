import { useInfiniteQuery, useQuery, type InfiniteData } from "@tanstack/react-query"
import { isAxiosError } from "axios"
import { useEffect, useMemo } from "react"

import { queryClient } from "@/app/query-client"
import { getConversation, listConversations } from "@/services/conversation.service"
import { discardConversationContent, reconcileContentPolicy } from "@/features/messages/messages.queries"
import type { ConversationRequest } from "@/services/safety.service"
import { remainingTime, type Conversation, type ConversationPage } from "@/types/conversation.types"

const listKey = ["realtime", "conversations"] as const
const recentKey = ["realtime", "recent-conversations"] as const
const detailKey = (id: string) => ["realtime", "conversation", id] as const

export function useConversations(archived = false) {
  return useInfiniteQuery({
    queryKey: [...listKey, archived],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => listConversations(pageParam, signal, archived),
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  })
}

export function useConversation(id: string | null) {
  return useQuery({
    queryKey: detailKey(id ?? ""),
    queryFn: ({ signal }) => getConversation(id ?? "", signal),
    enabled: id !== null,
    retry: (attempt, error) => attempt < 2 && (!isAxiosError(error)
      || !error.response || error.response.status >= 500),
  })
}

export function cachedConversation(id: string) {
  return queryClient.getQueryData<Conversation>(detailKey(id))
}

export function sortConversations(pages: ConversationPage[], recent: Conversation[]) {
  const byId = new Map(pages.flatMap((page) => page.items).map((item) => [item.id, item]))
  for (const item of recent) {
    const loaded = byId.get(item.id)
    const newer = BigInt(item.last_message?.id ?? "0") > BigInt(loaded?.last_message?.id ?? "0")
      || BigInt(item.last_read_message_id ?? "0") > BigInt(loaded?.last_read_message_id ?? "0")
    if (!loaded || newer) byId.set(item.id, item)
  }
  const activity = (item: Conversation) => Date.parse(item.last_message?.created_at ?? item.created_at)
  return [...byId.values()].sort((a, b) => activity(b) - activity(a) || a.id.localeCompare(b.id))
}

export function useConversationDirectory(archived = false) {
  const list = useConversations(archived)
  const recent = useQuery<Conversation[]>({ queryKey: recentKey, enabled: false })
  const { hasNextPage, isFetching, isFetchNextPageError, fetchNextPage } = list
  useEffect(() => {
    if (hasNextPage && !isFetching && !isFetchNextPageError) void fetchNextPage()
  }, [fetchNextPage, hasNextPage, isFetching, isFetchNextPageError])
  return {
    items: useMemo(() => sortConversations(list.data?.pages ?? [], recent.data ?? [])
      .filter((item) => Boolean(item.archived) === archived), [archived, list.data, recent.data]),
    isPending: list.isPending,
    isError: list.isError,
    hasNextPage,
    retry: list.isError ? () => void (isFetchNextPageError ? fetchNextPage() : list.refetch()) : undefined,
  }
}

export function mergeConversation(conversation: Conversation) {
  conversation = reconcileContentPolicy({ ...conversation, sampled_at: conversation.sampled_at ?? Date.now() })
  void queryClient.cancelQueries({ queryKey: detailKey(conversation.id) })
  queryClient.setQueryData(detailKey(conversation.id), conversation)
  queryClient.setQueryData<Conversation[]>(recentKey, (previous) => [
    conversation,
    ...(previous ?? []).filter(({ id }) => id !== conversation.id).slice(0, 99),
  ])

  let known = false
  queryClient.setQueriesData<InfiniteData<ConversationPage>>({ queryKey: listKey }, (old) => old && ({
    ...old,
    pages: old.pages.map((page) => ({
      ...page,
      items: page.items.map((item) => {
        if (item.id !== conversation.id) return item
        known = true
        return conversation
      }),
    })),
  }))
  if (!known) void queryClient.invalidateQueries({ queryKey: listKey })
}

export function scrubConversation(id: string, expired: boolean, watermark?: string, authoritative = true) {
  discardConversationContent(id, expired, watermark, authoritative)
  if (expired) queryClient.setQueryData<ConversationRequest[]>(["safety", "requests"], (requests) =>
    requests?.map((request) => request.conversation_id === id ? { ...request, introduction: "" } : request))
  function scrub(chat: Conversation) {
    if (chat.id !== id) return chat
    const retained = !expired && watermark && chat.last_message && BigInt(chat.last_message.id) > BigInt(watermark)
    return {
      ...chat, last_message: retained ? chat.last_message : null, unread_count: retained ? chat.unread_count : 0,
      ...(expired ? { state: "expired" as const, can_message: false, last_read_message_id: null, peer_last_read_message_id: null }
        : { hidden_through: watermark ?? chat.hidden_through }),
    }
  }
  queryClient.setQueryData<Conversation>(detailKey(id), (chat) => chat && scrub(chat))
  queryClient.setQueryData<Conversation[]>(recentKey, (items) => items?.map(scrub))
  queryClient.setQueriesData<InfiniteData<ConversationPage>>({ queryKey: listKey }, (old) =>
    old && { ...old, pages: old.pages.map((page) => ({ ...page, items: page.items.map(scrub) })) })
}

export function sweepConversationCache() {
  const lists = queryClient.getQueriesData<InfiniteData<ConversationPage>>({ queryKey: listKey })
  const details = queryClient.getQueriesData<Conversation>({ queryKey: ["realtime", "conversation"] })
  const chats = [...lists.flatMap(([, data]) => data?.pages.flatMap((page) => page.items) ?? []),
    ...(queryClient.getQueryData<Conversation[]>(recentKey) ?? []),
    ...details.flatMap(([, chat]) => chat ? [chat] : [])]
  const now = Date.now()
  const expired = new Set(chats.filter((chat) => chat.retention_mode === "ephemeral"
    && chat.state !== "expired" && remainingTime(chat, now) === 0).map((chat) => chat.id))
  for (const id of expired) scrubConversation(id, true, undefined, false)
  if (expired.size) void refreshConversationQueries()
}

export async function refreshLifecycle(id: string) {
  const current = await queryClient.fetchQuery({
    queryKey: detailKey(id),
    queryFn: ({ signal }) => getConversation(id, signal),
  })
  mergeConversation(current)
  await queryClient.invalidateQueries({ queryKey: listKey })
}

export async function refreshConversationQueries(throwOnError = false) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: listKey }, { throwOnError }),
    queryClient.invalidateQueries({ queryKey: ["realtime", "conversation"] }, { throwOnError }),
  ])
}
