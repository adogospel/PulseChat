import { api } from "@/services/api"
import type { Conversation, DirectoryUser } from "@/types/conversation.types"
import type { Terms } from "@/types/lifecycle.types"

export type Offer = { id: string; proposer_id: string; terms: Terms; reopen: boolean; expires_at: string }
export type PulseLink = { id: string; terms: Terms; expires_at: string }
export type LinkPreview = PulseLink & { sender: DirectoryUser }

export async function readOffer(id: string, signal: AbortSignal) {
  return (await api.get<Offer | null>(`/conversations/${id}/retention-offer`, { signal })).data
}

export async function conversationAction(id: string, action: string, body?: unknown) {
  await api.post(`/conversations/${id}/${action}`, body)
}

export async function createPulseLink(terms: Terms, challenge?: string) {
  return (await api.post<PulseLink & { token: string }>("/pulse-links", { terms, challenge })).data
}

export async function listPulseLinks(signal: AbortSignal) {
  return (await api.get<PulseLink[]>("/pulse-links", { signal })).data
}

export async function revokePulseLink(id: string) {
  await api.post(`/pulse-links/${id}/revoke`)
}

export async function previewPulseLink(token: string, signal: AbortSignal) {
  return (await api.post<LinkPreview>("/pulse-links/preview", { token }, { signal })).data
}

export async function acceptPulseLink(token: string) {
  return (await api.post<Conversation>("/pulse-links/accept", { token })).data
}
