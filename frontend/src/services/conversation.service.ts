import { api } from "@/services/api"
import type { Conversation, ConversationPage } from "@/types/conversation.types"

export async function listConversations(after: string | null, signal?: AbortSignal) {
  return (await api.get<ConversationPage>("/conversations", { params: { after }, signal })).data
}

export async function getConversation(id: string, signal?: AbortSignal) {
  return (await api.get<Conversation>(`/conversations/${id}`, { signal })).data
}

export async function openConversation(userId: string) {
  return (await api.post<Conversation>("/conversations", { user_id: userId })).data
}
