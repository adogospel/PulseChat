import { api } from "@/services/api"
import type { MessagePage } from "@/types/message.types"

export async function fetchHistory(
  id: string, cursors: { before?: string; after?: string } = {},
  signal?: AbortSignal,
) {
  const endpoint = `/conversations/${id}/messages`
  return (await api.get<MessagePage>(endpoint, { params: cursors, signal })).data
}
