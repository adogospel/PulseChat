import { useInfiniteQuery, useQuery, type InfiniteData } from "@tanstack/react-query"
import { isAxiosError } from "axios"
import { useEffect, useMemo } from "react"

import { queryClient } from "@/app/query-client"
import { getConversation, listConversations } from "@/services/conversation.service"
import type { Conversation, ConversationPage } from "@/types/conversation.types"

const listKey = ["realtime", "conversations"] as const
const recentKey = ["realtime", "recent-conversations"] as const
const detailKey = (id: string) => ["realtime", "conversation", id] as const

export function useConversations() {
  return useInfiniteQuery({
    queryKey: listKey,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => listConversations(pageParam, signal),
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

export function useConversationDirectory() {
  const list = useConversations()
  const recent = useQuery<Conversation[]>({ queryKey: recentKey, enabled: false })
  const { hasNextPage, isFetching, isFetchNextPageError, fetchNextPage } = list
  useEffect(() => {
    if (hasNextPage && !isFetching && !isFetchNextPageError) void fetchNextPage()
  }, [fetchNextPage, hasNextPage, isFetching, isFetchNextPageError])
  return {
    items: useMemo(() => sortConversations(list.data?.pages ?? [], recent.data ?? []), [list.data, recent.data]),
    isPending: list.isPending,
    isError: list.isError,
    hasNextPage,
    retry: list.isError ? () => void (isFetchNextPageError ? fetchNextPage() : list.refetch()) : undefined,
  }
}

export function mergeConversation(conversation: Conversation) {
  void queryClient.cancelQueries({ queryKey: detailKey(conversation.id) })
  queryClient.setQueryData(detailKey(conversation.id), conversation)
  queryClient.setQueryData<Conversation[]>(recentKey, (previous) => [
    conversation,
    ...(previous ?? []).filter(({ id }) => id !== conversation.id).slice(0, 99),
  ])

  let known = false
  queryClient.setQueryData<InfiniteData<ConversationPage>>(listKey, (old) => old && ({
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

export async function refreshConversationQueries(throwOnError = false) {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: listKey }, { throwOnError }),
    queryClient.invalidateQueries({ queryKey: ["realtime", "conversation"] }, { throwOnError }),
  ])
}
