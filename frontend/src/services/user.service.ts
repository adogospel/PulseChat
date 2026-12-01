import { api } from "@/services/api"
import type { DirectoryUser } from "@/types/conversation.types"
import type { PublicUser } from "@/types/user.types"

export async function searchUsers(q: string, signal?: AbortSignal) {
  return (await api.get<DirectoryUser[]>("/users/search", { params: { q }, signal })).data
}

export async function updateProfile(input: { display_name: string; bio: string | null }) {
  return (await api.patch<PublicUser>("/users/me", input)).data
}
