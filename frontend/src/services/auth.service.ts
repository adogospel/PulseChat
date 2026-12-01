import axios from "axios"

import { clearPrivateCache } from "@/app/query-client"
import { authApi, clearClientSession, withSessionCookie } from "@/services/api"
import { useAuthStore } from "@/stores/auth.store"
import type { AuthSession, LoginInput, RegisterInput } from "@/types/auth.types"
import type { PublicUser } from "@/types/user.types"

async function startSession(endpoint: "/auth/login" | "/auth/guest", input: LoginInput | { username: string }) {
  await withSessionCookie(async () => {
    const { data } = await authApi.post<AuthSession>(endpoint, input)
    clearPrivateCache()
    useAuthStore.getState().setSession(data, true)
  })
}

export function login(input: LoginInput) {
  return startSession("/auth/login", input)
}

export function continueAsGuest(username: string) {
  return startSession("/auth/guest", { username })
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
