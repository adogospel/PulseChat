import { useSyncExternalStore } from "react"

function listen(callback: () => void) {
  window.addEventListener("online", callback)
  window.addEventListener("offline", callback)
  return () => {
    window.removeEventListener("online", callback)
    window.removeEventListener("offline", callback)
  }
}

export function useOnlineStatus() {
  return useSyncExternalStore(listen, () => navigator.onLine, () => true)
}
