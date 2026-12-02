import { api } from "@/services/api"
import { reconcileContentPolicy } from "@/features/messages/messages.queries"
import type { Conversation, ConversationPage } from "@/types/conversation.types"

export async function listConversations(after: string | null, signal?: AbortSignal, archived = false) {
  const page = (await api.get<ConversationPage>("/conversations", { params: { after, archived }, signal })).data
  const sampled_at = Date.now()
  return { ...page, items: page.items.map((chat) => reconcileContentPolicy({ ...chat, sampled_at })) }
}

export async function getConversation(id: string, signal?: AbortSignal) {
  const conversation = (await api.get<Conversation>(`/conversations/${id}`, { signal })).data
  return reconcileContentPolicy({ ...conversation, sampled_at: Date.now() })
}

export async function openConversation(userId: string) {
  return (await api.post<Conversation>("/conversations", { user_id: userId })).data
}
