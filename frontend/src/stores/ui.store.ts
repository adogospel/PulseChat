import { create } from "zustand"

interface Preferences {
  notifications: Record<string, boolean>
  setNotifications: (userId: string, enabled: boolean) => void
}

function preferenceKey(userId: string) {
  return `pulsechat:in-app-notifications:${userId}`
}

export const useUiStore = create<Preferences>()((set) => ({
  notifications: {},
  setNotifications: (userId, enabled) => {
    try {
      localStorage.setItem(preferenceKey(userId), String(enabled))
    } catch {
      // Some browsers disable storage. The preference still works for this tab.
    }
    set(({ notifications }) => ({ notifications: { ...notifications, [userId]: enabled } }))
  },
}))

export function notificationsEnabled(userId: string) {
  const local = useUiStore.getState().notifications[userId]
  if (local !== undefined) return local
  try {
    return localStorage.getItem(preferenceKey(userId)) !== "false"
  } catch {
    return true
  }
}
