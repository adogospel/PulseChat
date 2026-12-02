import { api } from "@/services/api"

export type PushPreferences = {
  messages: boolean
  requests: boolean
  expiry: boolean
  security: boolean
  analytics: boolean
}

export type PushSettings = {
  public_key: string | null
  subscribed: boolean
  preferences: PushPreferences
}

export const pushSettingsKey = ["pulse-push"] as const

export async function pushSettings(signal?: AbortSignal) {
  return (await api.get<PushSettings>("/push", { signal })).data
}

export async function setPushPreferences(preferences: PushPreferences) {
  return (await api.patch<PushPreferences>("/push/preferences", preferences)).data
}

export function pushSupported() {
  return window.isSecureContext && "serviceWorker" in navigator
    && "PushManager" in window && "Notification" in window
}

function serverKey(value: string) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/")
  return Uint8Array.from(atob(base64 + "=".repeat((4 - value.length % 4) % 4)), (char) => char.charCodeAt(0))
}

export async function enablePush(publicKey: string) {
  const registration = await navigator.serviceWorker.getRegistration()
  if (!registration?.active) throw Error("Reload PulseChat after its service worker starts.")
  let subscription = await registration.pushManager.getSubscription()
  const expected = serverKey(publicKey)
  const current = subscription?.options.applicationServerKey
  if (subscription && (!current || !expected.every((byte, index) => byte === new Uint8Array(current)[index]))) {
    await subscription.unsubscribe()
    subscription = null
  }
  const existing = subscription !== null
  subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: expected })
  try {
    const { keys } = subscription.toJSON()
    await api.post("/push/subscription", {
      endpoint: subscription.endpoint,
      keys,
      expires_at: subscription.expirationTime === null ? null : new Date(subscription.expirationTime).toISOString(),
    })
  } catch (error) {
    if (!existing) await subscription.unsubscribe().catch(() => false)
    throw error
  }
}

export async function disablePush() {
  await api.post("/push/unsubscribe")
  if (!pushSupported()) return
  const registration = await navigator.serviceWorker.getRegistration()
  const subscription = await registration?.pushManager.getSubscription()
  await subscription?.unsubscribe()
}

export async function recordProductActivity(kind: "active" | "share") {
  if ((navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl) return
  await api.post("/push/activity", { kind })
}
