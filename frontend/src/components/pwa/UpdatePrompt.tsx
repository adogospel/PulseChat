import { RefreshCw } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { hasUnsentContent, useChatStore } from "@/stores/chat.store"

type Update = "waiting" | "ready" | null

export function UpdatePrompt() {
  const [update, setUpdate] = useState<Update>(null)
  const [applying, setApplying] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const [failed, setFailed] = useState(false)
  const registration = useRef<ServiceWorkerRegistration>(null)
  const requested = useRef(false)
  const dirty = useChatStore(hasUnsentContent)

  useEffect(() => {
    if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return
    const workers = navigator.serviceWorker
    let hadController = workers.controller !== null
    let active = true
    let current: ServiceWorker | null = null
    let lastCheck = 0

    function showWaiting() {
      if (workers.controller && (registration.current?.waiting || current?.state === "installed")) {
        setUpdate("waiting")
        setDismissed(false)
      }
    }

    function updateFound() {
      current?.removeEventListener("statechange", showWaiting)
      current = registration.current?.installing ?? null
      current?.addEventListener("statechange", showWaiting)
    }

    function onControlChange() {
      if (requested.current && !hasUnsentContent(useChatStore.getState())) {
        window.location.reload()
      } else if (hadController) {
        requested.current = false
        setApplying(false)
        setUpdate("ready")
        setDismissed(false)
      }
      hadController = workers.controller !== null
    }

    function check() {
      if (!navigator.onLine || Date.now() - lastCheck < 60_000) return
      lastCheck = Date.now()
      void registration.current?.update().catch(() => {})
    }

    workers.addEventListener("controllerchange", onControlChange)
    window.addEventListener("focus", check)
    void workers.register("/sw.js", { scope: "/", updateViaCache: "none" }).then((worker) => {
      if (!active) return
      registration.current = worker
      worker.addEventListener("updatefound", updateFound)
      updateFound()
      showWaiting()
    }).catch(() => {
      if (active) setFailed(true)
    })

    return () => {
      active = false
      registration.current?.removeEventListener("updatefound", updateFound)
      current?.removeEventListener("statechange", showWaiting)
      workers.removeEventListener("controllerchange", onControlChange)
      window.removeEventListener("focus", check)
    }
  }, [])

  useEffect(() => {
    if (!applying) return
    const timeout = setTimeout(() => {
      requested.current = false
      setApplying(false)
      setFailed(true)
    }, 10_000)
    return () => clearTimeout(timeout)
  }, [applying])

  function applyUpdate() {
    if (hasUnsentContent(useChatStore.getState())) return
    const waiting = registration.current?.waiting
    if (update === "waiting" && waiting) {
      requested.current = true
      setApplying(true)
      setFailed(false)
      waiting.postMessage({ type: "SKIP_WAITING" })
    } else {
      window.location.reload()
    }
  }

  if (dismissed || (!update && !failed)) return null

  return (
    <aside aria-label="Application update" className="fixed top-[max(0.75rem,env(safe-area-inset-top))] right-[max(0.75rem,env(safe-area-inset-right))] z-40 w-[min(calc(100vw-1.5rem),22rem)] rounded-2xl border border-indigo-300/25 bg-[#18181b] p-4 shadow-xl">
      <p role="status" className="text-sm font-semibold">{update ? "PulseChat update available" : "Offline setup unavailable"}</p>
      <p className="mt-1 text-xs leading-relaxed text-zinc-400">
        {dirty ? "Finish your drafts and resolve pending sends before reloading."
          : failed ? "The application couldn’t finish the update. You can try again."
            : "Reload whenever you’re ready to apply the update."}
      </p>
      <div className="mt-3 flex gap-2">
        <Button className="chat-primary" disabled={dirty || applying} onClick={applyUpdate}>
          <RefreshCw aria-hidden="true" /> {applying ? "Updating…" : update ? "Update now" : "Try again"}
        </Button>
        <Button variant="outline" onClick={() => setDismissed(true)}>Later</Button>
      </div>
    </aside>
  )
}
