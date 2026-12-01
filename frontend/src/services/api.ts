import axios, { type InternalAxiosRequestConfig } from "axios"

import { clearPrivateCache } from "@/app/query-client"
import { useAuthStore } from "@/stores/auth.store"
import type { AuthSession } from "@/types/auth.types"

const options = { baseURL: "/api/v1", withCredentials: true, timeout: 15_000 }
export const authApi = axios.create(options)
export const api = axios.create(options)

type SessionRequest = InternalAxiosRequestConfig & {
  retried?: boolean
  sessionVersion?: number
}

let pendingRefresh: Promise<string> | undefined

export function withSessionCookie<T>(action: () => Promise<T>): Promise<T> {
  // A browser can share the cookie across tabs while each tab owns its access token.
  return navigator.locks ? navigator.locks.request("pulsechat-session", action) : action()
}

export function clearClientSession() {
  useAuthStore.getState().clearSession()
  clearPrivateCache()
}

export function refreshSession(): Promise<string> {
  if (pendingRefresh) return pendingRefresh

  const version = useAuthStore.getState().version
  pendingRefresh = withSessionCookie(async () => {
    if (useAuthStore.getState().version !== version) throw new Error("Session changed")
    const { data } = await authApi.post<AuthSession>("/auth/refresh")
    const state = useAuthStore.getState()
    if (state.version !== version) throw new Error("Session changed")
    if (state.user && state.user.id !== data.user.id) {
      clearClientSession()
      throw new Error("Session changed in another tab")
    }
    state.setSession(data)
    return data.access_token
  }).catch((error: unknown) => {
    const status = axios.isAxiosError(error) ? error.response?.status : undefined
    if (useAuthStore.getState().version === version && (status === 401 || status === 403)) {
      clearClientSession()
    }
    throw error
  }).finally(() => {
    pendingRefresh = undefined
  })
  return pendingRefresh
}

api.interceptors.request.use((config: SessionRequest) => {
  const state = useAuthStore.getState()
  if (config.sessionVersion !== undefined && config.sessionVersion !== state.version) {
    throw new Error("Session changed")
  }
  config.sessionVersion = state.version
  if (state.accessToken) config.headers.set("Authorization", `Bearer ${state.accessToken}`)
  return config
})

api.interceptors.response.use((response) => response, async (error: unknown) => {
  if (!axios.isAxiosError(error) || error.response?.status !== 401) throw error
  const config: SessionRequest | undefined = error.config
  const state = useAuthStore.getState()
  if (!config || config.retried || state.status !== "authenticated"
      || config.sessionVersion !== state.version) throw error

  config.retried = true
  if (config.headers.get("Authorization") === `Bearer ${state.accessToken}`) {
    await refreshSession()
  }
  return api.request(config)
})
