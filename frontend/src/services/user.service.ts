import { api } from "@/services/api"
import type { DirectoryUser } from "@/types/conversation.types"

export async function searchUsers(q: string, signal?: AbortSignal) {
  return (await api.get<DirectoryUser[]>("/users/search", { params: { q }, signal })).data
}
