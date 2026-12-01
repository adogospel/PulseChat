import { useInfiniteQuery, useQuery, type InfiniteData } from "@tanstack/react-query"

import { queryClient } from "@/app/query-client"
import { getConversation, listConversations } from "@/services/conversation.service"
import type { Conversation, ConversationPage } from "@/types/conversation.types"

const listKey = ["realtime", "conversations"] as const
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
  })
}

export function mergeConversation(conversation: Conversation) {
  void queryClient.cancelQueries({ queryKey: detailKey(conversation.id) })
  queryClient.setQueryData(detailKey(conversation.id), conversation)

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

export async function refreshConversationQueries() {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: listKey }),
    queryClient.invalidateQueries({ queryKey: ["realtime", "conversation"] }),
  ])
}
