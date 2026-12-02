import axios from "axios"

import { clearPrivateCache } from "@/app/query-client"
import { api, authApi, clearClientSession, withSessionCookie } from "@/services/api"
import { useAuthStore } from "@/stores/auth.store"
import type { AuthSession, LoginInput, RegisterInput } from "@/types/auth.types"
import type { PublicUser } from "@/types/user.types"

export interface IdentitySession extends AuthSession {
  recovery_key?: string
}

export interface DeviceSession {
  id: string
  device_name: string | null
  last_refreshed_at: string
  current: boolean
}

export function activateSession(data: AuthSession) {
  clearPrivateCache()
  useAuthStore.getState().setSession(data, true)
}

async function openSession(endpoint: string, input: LoginInput | { username: string; challenge?: string } | { key: string }) {
  return withSessionCookie(async () => (await authApi.post<IdentitySession>(endpoint, input)).data)
}

export async function login(input: LoginInput) {
  await withSessionCookie(async () => activateSession((await authApi.post<AuthSession>("/auth/login", input)).data))
}

export function continueAsGuest(username: string, challenge?: string) {
  return openSession("/auth/guest", { username, challenge })
}

export function recoverIdentity(key: string) {
  return openSession("/auth/recover", { key })
}

export async function regenerateRecoveryKey() {
  return (await api.post<{ key: string }>("/auth/recovery-key")).data.key
}

export async function rotatePulseId() {
  return (await api.post<PublicUser>("/auth/pulse-id/rotate")).data
}

export async function listDevices(signal?: AbortSignal) {
  return (await api.get<DeviceSession[]>("/auth/sessions", { signal })).data
}

export async function revokeDevices(id?: string) {
  await api.post(id ? `/auth/sessions/${id}/revoke` : "/auth/sessions/revoke-others")
}

export async function register(input: RegisterInput) {
  return (await authApi.post<PublicUser>("/auth/register", input)).data
}

export async function logout() {
  await withSessionCookie(async () => {
    await authApi.post("/auth/logout")
    clearClientSession()
  })
}

export function authErrorMessage(error: unknown) {
  if (axios.isAxiosError<{ detail?: unknown }>(error)) {
    const { status, data } = error.response ?? {}
    if (status === 422) return "Check your entries and try again."
    if (status === 429) return "Too many attempts. Try again in a minute."
    if ((status === 401 || status === 409) && typeof data?.detail === "string") {
      return data.detail
    }
  }
  return "We couldn't reach PulseChat. Please try again."
}
