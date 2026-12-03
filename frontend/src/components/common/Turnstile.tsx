import { useEffect, useRef, useState } from "react"
import { useColorMode } from "@/stores/appearance"

type Action = "identity" | "contact" | "report" | "message"

interface TurnstileAPI {
  render: (element: HTMLElement, options: {
    sitekey: string; action: Action; theme: "light" | "dark"; size: "flexible";
    callback: (token: string) => void; "expired-callback": () => void; "error-callback": () => void
  }) => string
  remove: (id: string) => void
}

function provider() {
  return (window as Window & { turnstile?: TurnstileAPI }).turnstile
}

let loading: Promise<TurnstileAPI> | undefined
function loadProvider() {
  const existing = provider()
  if (existing) return Promise.resolve(existing)
  loading ??= new Promise<TurnstileAPI>((resolve, reject) => {
    const script = document.createElement("script")
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
    script.async = true
    const timeout = window.setTimeout(() => fail(), 15000)
    function fail() {
      clearTimeout(timeout)
      script.remove()
      reject(new Error("Verification unavailable"))
    }
    script.onerror = fail
    script.onload = () => {
      const ready = provider()
      if (!ready) return fail()
      clearTimeout(timeout)
      resolve(ready)
    }
    document.head.append(script)
  }).catch((error: unknown) => {
    loading = undefined
    throw error
  })
  return loading
}

export function Turnstile({ siteKey, action, onToken }: {
  siteKey: string; action: Action; onToken: (token: string | undefined) => void
}) {
  const target = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)
  const theme = useColorMode()

  useEffect(() => {
    let alive = true
    let widget: string | undefined
    let api: TurnstileAPI | undefined
    void loadProvider().then((ready) => {
      if (!alive || !target.current) return
      api = ready
      widget = ready.render(target.current, {
        sitekey: siteKey, action, theme, size: "flexible",
        callback: (value) => { if (alive) { setFailed(false); onToken(value) } },
        "expired-callback": () => { if (alive) onToken(undefined) },
        "error-callback": () => { if (alive) { onToken(undefined); setFailed(true) } },
      })
    }).catch(() => { if (alive) setFailed(true) })
    return () => { alive = false; if (widget !== undefined) api?.remove(widget) }
  }, [action, onToken, siteKey, theme])

  return <div className="min-w-0">
    <div ref={target} />
    {failed && <p role="alert" className="text-sm text-destructive">Verification unavailable. Close and reopen this form to retry.</p>}
  </div>
}
