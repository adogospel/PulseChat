import axios from "axios"

import { api, authApi } from "@/services/api"
import type { Terms } from "@/types/lifecycle.types"

export interface Privacy {
  visibility: "public" | "private" | "invisible"
  allow_requests: boolean
  share_online: boolean
  share_last_seen: boolean
}

export interface Contact {
  id: string
  username: string
  display_name: string
  avatar_url: string | null
}

export interface ConversationRequest {
  id: string
  peer: Contact
  incoming: boolean
  seen: boolean
  introduction: string
  state: "pending" | "accepted" | "rejected" | "cancelled" | "expired"
  conversation_id: string | null
  expires_at: string
  terms?: Terms | null
}

export type ReportTarget = { type: "user" | "message" | "request"; ref: string; label: string }
export type ReportCategory = "spam" | "harassment" | "impersonation" | "threat" | "inappropriate" | "other"

export async function challengeConfig() {
  return (await authApi.get<{ required: boolean; site_key: string | null }>("/safety/challenge")).data
}

export async function loadPrivacy(signal?: AbortSignal) {
  return (await api.get<Privacy>("/safety/privacy", { signal })).data
}

export async function savePrivacy(value: Privacy) {
  return (await api.patch<Privacy>("/safety/privacy", value)).data
}

export async function listRequests(signal?: AbortSignal) {
  return (await api.get<ConversationRequest[]>("/safety/requests", { signal })).data
}

export async function requestContact(userId: string, introduction: string, challenge?: string, terms?: Terms) {
  return (await api.post<ConversationRequest>("/safety/requests", { user_id: userId, introduction, challenge, terms })).data
}

export async function decideRequest(id: string, action: "accept" | "reject" | "cancel") {
  return (await api.post<ConversationRequest>(`/safety/requests/${id}/${action}`)).data
}

export async function markRequestsSeen() {
  await api.post("/safety/requests/seen")
}

export async function listBlocks(signal?: AbortSignal) {
  return (await api.get<Contact[]>("/safety/blocks", { signal })).data
}

export async function changeBlock(id: string, blocked: boolean) {
  await api.post(`/safety/blocks/${id}${blocked ? "" : "/remove"}`)
}

export async function sendReport(target: ReportTarget, category: ReportCategory, description: string, challenge?: string) {
  await api.post("/safety/reports", {
    target_type: target.type, target_ref: target.ref, category, description, challenge,
  })
}

export async function solveMessageChallenge(challenge: string) {
  await api.post("/safety/message-challenge", { challenge })
}

export function safetyError(error: unknown) {
  if (axios.isAxiosError<{ detail?: unknown }>(error)) {
    const delay = Number(error.response?.headers?.["retry-after"])
    if (error.response?.status === 429 && delay > 0) return `Please wait ${Math.ceil(delay)} seconds before trying again.`
    const detail = error.response?.data?.detail
    if (typeof detail === "string") return detail
  }
  return "Couldn’t complete the action. Try again."
}
