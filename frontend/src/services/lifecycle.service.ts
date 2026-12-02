import type { LinkKind } from "@/features/contact-sharing/contact-link"
import { api, authApi } from "@/services/api"
import type { Conversation } from "@/types/conversation.types"
import type { Terms } from "@/types/lifecycle.types"

export type Offer = { id: string; proposer_id: string; terms: Terms; reopen: boolean; expires_at: string }
export type PulseLink = { id: string; terms: Terms; expires_at: string; created_at: string | null }
export type ContactLink = { id: string; code: string; created_at: string }
export type LinkPreview = {
  status: "active" | "expired" | "revoked" | "consumed" | "invalid"
  sender: { display_name: string; username: string } | null
  terms: Terms | null
}

export async function readOffer(id: string, signal: AbortSignal) {
  return (await api.get<Offer | null>(`/conversations/${id}/retention-offer`, { signal })).data
}

export async function conversationAction(id: string, action: string, body?: unknown) {
  await api.post(`/conversations/${id}/${action}`, body)
}

export async function createPulseLink(terms: Terms, expires_in_minutes: number, challenge?: string) {
  return (await api.post<PulseLink & { token: string }>("/pulse-links", { terms, expires_in_minutes, challenge })).data
}

export async function listPulseLinks(signal: AbortSignal) {
  return (await api.get<PulseLink[]>("/pulse-links", { signal })).data
}

export async function revokePulseLink(id: string) {
  await api.post(`/pulse-links/${id}/revoke`)
}

export async function previewPulseLink(kind: LinkKind, token: string, authenticated: boolean, signal: AbortSignal) {
  const client = authenticated ? api : authApi
  return (await client.post<LinkPreview>("/pulse-links/public-preview", { kind, token }, { signal })).data
}

export async function acceptPulseLink(token: string) {
  return (await api.post<Conversation>("/pulse-links/accept", { token })).data
}

export async function readContactLink(signal: AbortSignal) {
  return (await api.get<ContactLink | null>("/pulse-links/contact", { signal })).data
}

export async function createContactLink(challenge?: string) {
  return (await api.post<ContactLink>("/pulse-links/contact", { challenge })).data
}

export async function sendContactLinkRequest(token: string, introduction: string, challenge?: string) {
  await api.post("/pulse-links/contact/request", { token, introduction, challenge })
}
